import { useCallback, useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api, apiDownload, clearSession, getSession, portalFor } from "./api.js";
import "./kyc.css";
import "./dsa.css";

const PRODUCTS = ["Business Loan", "CC / OD", "LAP / LRD", "Machinery Finance", "Project Funding"];
const DOCS = ["GST", "ITR", "Bank statement"];
// what the partner sees for each status the admin can set
const STATUS_LABEL = {
  New: "New lead", Applied: "Under review", Contacted: "Contacted", Documents: "Documents pending",
  Login: "Login done", "Credit Underwriting": "Credit underwriting", "On Hold": "On hold",
  Sanctioned: "Sanctioned", Disbursed: "Disbursed", Rejected: "Rejected",
};
const stCls = (s) => String(s).replace(/\s/g, ""); // a CSS class cannot contain a space
const FINISHED = ["Sanctioned", "Disbursed", "Rejected"];

const EMPTY = {
  applicant_type: "Business", name: "", phone: "", business_name: "", city: "", state: "",
  loan_product: "", amount_lakh: "", turnover_lakh: "", cibil: "", existing_bank: "", documents: [], remarks: "",
};

const money = (v) => v.replace(/[^\d.]/g, "").replace(/^(\d*\.?\d{0,2}).*$/, "$1");
const digits = (v) => v.replace(/\D/g, "");

function validate(f) {
  const e = {};
  if (f.name.trim().length < 2) e.name = "Enter the customer name";
  if (!/^[6-9]\d{9}$/.test(f.phone)) e.phone = "Enter a valid 10-digit mobile number";
  if (f.applicant_type === "Business" && f.business_name.trim().length < 2) e.business_name = "Enter the firm or company name";
  if (f.city.trim().length < 2) e.city = "Enter the city";
  if (!f.loan_product) e.loan_product = "Choose a loan product";
  const amt = Number(f.amount_lakh);
  if (!f.amount_lakh || !(amt > 0) || amt > 500) e.amount_lakh = "Enter the amount in lakh, up to 500";
  if (f.turnover_lakh !== "" && !(Number(f.turnover_lakh) >= 0)) e.turnover_lakh = "Enter a valid turnover in lakh";
  if (f.cibil !== "" && !(Number(f.cibil) >= 300 && Number(f.cibil) <= 900)) e.cibil = "CIBIL score is between 300 and 900";
  return e;
}

function goTo(k) {
  const el = document.getElementById(`kx-${k}`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  const target = el.matches("input,select,textarea,button") ? el : el.querySelector("button,input");
  if (target) target.focus({ preventScroll: true });
}

function Field({ id, label, optional, hint, error, full, children }) {
  return (
    <div className={`kx-f${full ? " full" : ""}${error ? " bad" : ""}`}>
      <label htmlFor={id}>{label}{optional && <span className="kx-opt"> (optional)</span>}</label>
      {children}
      {error ? <p className="kx-err" role="alert">{error}</p> : hint ? <p className="kx-hint">{hint}</p> : null}
    </div>
  );
}

function Section({ n, title, sub, children }) {
  return (
    <section className="kx-sec">
      <header>
        <span className="kx-n" aria-hidden="true">{n}</span>
        <div><h4>{title}</h4>{sub && <p>{sub}</p>}</div>
      </header>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------- create lead */

function LeadForm({ token, onCreated, onViewLeads }) {
  const [f, setF] = useState(EMPTY);
  const [tried, setTried] = useState(false);
  const [touched, setTouched] = useState({});
  const [dup, setDup] = useState(""); // message from the server when the number already exists
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(null);

  const errors = validate(f);
  const errKeys = Object.keys(errors);
  const show = (k) => ((tried || touched[k]) ? errors[k] : undefined);
  const set = (k, v) => { setF((x) => ({ ...x, [k]: v })); if (k === "phone") setDup(""); };
  const bind = (k, fmt = (v) => v) => ({
    id: `kx-${k}`,
    value: f[k],
    onChange: (e) => set(k, fmt(e.target.value)),
    onBlur: () => setTouched((t) => ({ ...t, [k]: true })),
    "aria-invalid": !!show(k),
  });
  const toggleDoc = (d) => set("documents", f.documents.includes(d) ? f.documents.filter((x) => x !== d) : [...f.documents, d]);

  async function submit(e) {
    e.preventDefault();
    setTried(true);
    if (errKeys.length) { setErr(""); setTimeout(() => goTo(errKeys[0]), 50); return; }
    setErr(""); setDup(""); setBusy(true);
    try {
      const body = {
        applicant_type: f.applicant_type, name: f.name.trim(), phone: f.phone,
        business_name: f.applicant_type === "Business" ? f.business_name.trim() : "",
        loan_product: f.loan_product, amount_lakh: Number(f.amount_lakh),
        turnover_lakh: f.turnover_lakh === "" ? null : Number(f.turnover_lakh),
        cibil: f.cibil === "" ? null : Number(f.cibil), existing_bank: f.existing_bank.trim(),
        city: f.city.trim(), state: f.state.trim(), documents: f.documents, remarks: f.remarks.trim(),
      };
      const r = await api("/api/partner/leads", { method: "POST", body, token });
      setCreated(r);
      onCreated(r);
      window.scrollTo(0, 0);
    } catch (x) {
      if (x.status === 409) { setDup(x.message); setTimeout(() => goTo("phone"), 50); }
      else setErr(x.message);
    } finally { setBusy(false); }
  }

  if (created) {
    return (
      <div className="card cdone" role="status">
        <span className="cdone-tick" aria-hidden="true">✓</span>
        <h3>Lead submitted</h3>
        <p>{created.name} ({created.phone}) is added as lead #{created.id}. Our team will contact the customer. You can follow the status in My leads.</p>
        <div className="dp-row">
          <button type="button" className="btn" onClick={() => { setF(EMPTY); setTried(false); setTouched({}); setCreated(null); }}>Add another lead</button>
          <button type="button" className="btn ghost" onClick={onViewLeads}>View my leads</button>
        </div>
      </div>
    );
  }

  return (
    <form className="card kx-card" onSubmit={submit} noValidate>
      <div className="kx-head">
        <h3>Create new lead</h3>
        <p>Add your customer's details. Our team follows up and you can track the status here.</p>
      </div>

      <div className="kx-body">
        <Section n="1" title="Customer details">
          <div className="kx-grid">
            <div className="kx-f full">
              <label id="kx-type-label">Applicant type</label>
              <div className="choices dp-two" role="group" aria-labelledby="kx-type-label">
                {["Business", "Individual"].map((t) => (
                  <button key={t} type="button" className={`opt${f.applicant_type === t ? " on" : ""}`} aria-pressed={f.applicant_type === t} onClick={() => set("applicant_type", t)}>{t}</button>
                ))}
              </div>
            </div>
            <Field id="kx-name" label="Customer name" error={show("name")}>
              <input maxLength={200} autoComplete="off" {...bind("name")} />
            </Field>
            <Field id="kx-phone" label="Customer mobile number" error={dup || show("phone")}>
              <input type="tel" inputMode="numeric" maxLength={10} autoComplete="off" {...bind("phone", digits)} />
            </Field>
            {f.applicant_type === "Business" && (
              <Field id="kx-business_name" label="Firm or company name" full error={show("business_name")}>
                <input maxLength={200} autoComplete="off" {...bind("business_name")} />
              </Field>
            )}
            <Field id="kx-city" label="City" error={show("city")}>
              <input maxLength={100} autoComplete="off" {...bind("city")} />
            </Field>
            <Field id="kx-state" label="State" optional>
              <input maxLength={100} autoComplete="off" {...bind("state")} />
            </Field>
          </div>
        </Section>

        <Section n="2" title="Loan requirement">
          <div className="kx-grid">
            <div id="kx-loan_product" className={`kx-f full${show("loan_product") ? " bad" : ""}`}>
              <label id="kx-product-label">Loan product</label>
              <div className="choices" role="group" aria-labelledby="kx-product-label">
                {PRODUCTS.map((p) => (
                  <button key={p} type="button" className={`opt${f.loan_product === p ? " on" : ""}`} aria-pressed={f.loan_product === p} onClick={() => set("loan_product", p)}>{p}</button>
                ))}
              </div>
              {show("loan_product") && <p className="kx-err" role="alert">{errors.loan_product}</p>}
            </div>
            <Field id="kx-amount_lakh" label="Loan amount required (Rs lakh)" error={show("amount_lakh")}>
              <input inputMode="decimal" autoComplete="off" {...bind("amount_lakh", money)} />
            </Field>
            <Field id="kx-turnover_lakh" label="Annual turnover (Rs lakh)" optional error={show("turnover_lakh")}>
              <input inputMode="decimal" autoComplete="off" {...bind("turnover_lakh", money)} />
            </Field>
            <Field id="kx-cibil" label="CIBIL score" optional hint="Approximate score is fine" error={show("cibil")}>
              <input inputMode="numeric" maxLength={3} autoComplete="off" {...bind("cibil", digits)} />
            </Field>
            <Field id="kx-existing_bank" label="Existing bank or lender" optional full hint="Where the customer already has a loan or a current account">
              <input maxLength={100} autoComplete="off" {...bind("existing_bank")} />
            </Field>
          </div>
        </Section>

        <Section n="3" title="Documents and notes" sub="Tick the documents the customer already has.">
          <div className="dp-chips" role="group" aria-label="Documents available">
            {DOCS.map((d) => (
              <button key={d} type="button" className="dp-chip" aria-pressed={f.documents.includes(d)} onClick={() => toggleDoc(d)}>{d}</button>
            ))}
          </div>
          <div className="kx-f full" style={{ marginTop: 16 }}>
            <label htmlFor="kx-remarks">Remarks <span className="kx-opt">(optional)</span></label>
            <textarea id="kx-remarks" maxLength={500} value={f.remarks} onChange={(e) => set("remarks", e.target.value)} />
          </div>
        </Section>

        <div className="kx-submit">
          <button className="btn" type="submit" disabled={busy}>{busy ? "Submitting..." : "Submit lead"}</button>
        </div>
        {tried && errKeys.length > 0 && <p className="kx-err" role="alert" style={{ marginTop: 12 }}>Please fix the {errKeys.length === 1 ? "field" : `${errKeys.length} fields`} marked in red.</p>}
        {err && <p role="alert" className="err">{err}</p>}
      </div>
    </form>
  );
}

/* ---------------------------------------------------------------- referral */

function Referral({ token, code, leads }) {
  const [copied, setCopied] = useState(false);
  const [people, setPeople] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api("/api/partner/referrals", { token }).then(setPeople).catch((e) => setErr(e.message));
  }, [token]);

  if (!code) {
    return (
      <div className="card dp-state">
        <h3>Referral link not ready</h3>
        <p>Your partner code is not available yet. Please refresh the page or contact our team.</p>
      </div>
    );
  }

  const link = `${window.location.origin}/login?ref=${encodeURIComponent(code)}`;
  const via = leads.filter((l) => l.source === "referral");
  const viaDisbursed = via.filter((l) => l.status === "Disbursed").length;
  const share = `https://wa.me/?text=${encodeURIComponent(`Apply for a business loan with Paisa Business: ${link}`)}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy your referral link:", link);
    }
  }

  return (
    <>
      <div className="card dp-state" style={{ textAlign: "left" }}>
        <h3>Your referral link</h3>
        <p>Share this link with business owners who need a loan. When they sign up through it, their leads are added under your partner code.</p>
        <p style={{ wordBreak: "break-all" }}><b>{link}</b></p>
        <p>Partner code: <b>{code}</b></p>
        <div className="dp-row">
          <button type="button" className="btn" onClick={copy}>{copied ? "Copied!" : "Copy link"}</button>
          <a className="btn ghost" href={share} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
        </div>
      </div>

      <div className="dp-tiles" style={{ marginTop: 18 }}>
        <div className="tile"><h3>{people ? people.length : "-"}</h3><p>People joined via your link</p></div>
        <div className="tile"><h3>{via.length}</h3><p>Leads via your link</p></div>
        <div className="tile"><h3>{viaDisbursed}</h3><p>Disbursed via your link</p></div>
      </div>

      {err && <p role="alert" className="err">{err}</p>}
      {people && !people.length && (
        <div className="card dp-state">
          <h3>No signups yet</h3>
          <p>People who sign up through your link will appear here.</p>
        </div>
      )}
      {people && people.length > 0 && (
        <div className="adm-table" style={{ marginTop: 18 }}>
          <table>
            <thead><tr><th>Joined</th><th>Name</th><th>Type</th><th>Leads</th></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td>{new Date(p.joined).toLocaleDateString("en-IN")}</td>
                  <td><b>{p.name || "-"}</b></td>
                  <td>{p.type}</td>
                  <td>{p.leads}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="fine">Commission is created only when a loan is actually disbursed, as per your partner agreement. Contact details of referred people are never shown here.</p>
    </>
  );
}

/* ---------------------------------------------------------------- earnings */

const inr = (v) => `Rs ${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function Earnings({ token }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [month, setMonth] = useState(""); // YYYY-MM, only used for the Excel download
  const [dl, setDl] = useState(false);
  const [dlErr, setDlErr] = useState("");

  useEffect(() => {
    api("/api/partner/earnings", { token }).then(setData).catch((e) => setErr(e.message));
  }, [token]);

  async function downloadPdf() {
    setDl(true); setDlErr("");
    try {
      await apiDownload(`/api/partner/earnings/export-pdf${month ? `?month=${month}` : ""}`, { token, filename: `payout-statement-${month || "all"}.pdf` });
    } catch (e) { setDlErr(e.message); } finally { setDl(false); }
  }

  async function downloadAdvice(r) {
    setDlErr("");
    try { await apiDownload(`/api/partner/earnings/${r.id}/advice`, { token, filename: `payout-advice-${r.id}.pdf` }); }
    catch (e) { setDlErr(e.message); }
  }

  async function download() {
    setDl(true); setDlErr("");
    try {
      await apiDownload(`/api/partner/earnings/export${month ? `?month=${month}` : ""}`, {
        token, filename: `payout-statement-${month || "all"}.xlsx`,
      });
    } catch (e) { setDlErr(e.message); } finally { setDl(false); }
  }

  if (err) return <p role="alert" className="err">{err}</p>;
  if (!data) return <p className="dp-loading">Loading...</p>;
  const s = data.summary;

  return (
    <>
      <div className="dp-tiles" style={{ marginTop: 0 }}>
        <div className="tile"><h3 style={{ fontSize: 22 }}>{inr(s.pending)}</h3><p>Pending commission</p></div>
        <div className="tile"><h3 style={{ fontSize: 22 }}>{inr(s.paid)}</h3><p>Paid (after TDS)</p></div>
        <div className="tile"><h3 style={{ fontSize: 22 }}>{inr(s.tds)}</h3><p>TDS deducted</p></div>
        <div className="tile"><h3>{s.cases}</h3><p>Disbursed cases</p></div>
      </div>

      <div className="dp-filters" style={{ marginTop: 18 }}>
        <input type="month" aria-label="Statement month" value={month} onChange={(e) => setMonth(e.target.value)} />
        <button type="button" className="btn" disabled={dl} onClick={download}>{dl ? "Preparing..." : "Download Excel"}</button>
        <button type="button" className="btn ghost" disabled={dl} onClick={downloadPdf}>Download PDF</button>
        {month && <button type="button" className="btn ghost" onClick={() => setMonth("")}>All time</button>}
      </div>
      <p className="fine" style={{ marginTop: 6 }}>Choose a month for a monthly statement, or leave it empty to download everything.</p>
      {dlErr && <p role="alert" className="err">{dlErr}</p>}

      {!data.rows.length ? (
        <div className="card dp-state">
          <h3>No earnings yet</h3>
          <p>Your commission appears here when one of your leads is disbursed.</p>
        </div>
      ) : (
        <div className="adm-table" style={{ marginTop: 18 }}>
          <table>
            <thead><tr><th>Date</th><th>Lead</th><th>Customer</th><th>Product</th><th>Loan disbursed</th><th>Your commission</th><th>TDS</th><th>Net payout</th><th>Status</th><th>Advice</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.created_at).toLocaleDateString("en-IN")}</td>
                  <td>#{r.lead_id}</td>
                  <td><b>{r.customer}</b></td>
                  <td>{r.product}</td>
                  <td>Rs {r.disbursed_lakh} lakh</td>
                  <td>{inr(r.dsa_amount)}</td>
                  <td>{r.status === "Paid" ? inr(r.tds_amount) : "-"}</td>
                  <td>{r.status === "Paid" ? <b>{inr(r.net_amount)}</b> : "-"}</td>
                  <td>
                    <span className={`dp-st ${r.status === "Paid" ? "st-Disbursed" : "st-Applied"}`}>{r.status}</span>
                    {r.status === "Paid" && <><br /><small>UTR {r.utr}</small><br /><small>{new Date(r.paid_at).toLocaleDateString("en-IN")}</small></>}
                  </td>
                  <td>{r.status === "Paid" ? <button type="button" className="btn ghost sm" onClick={() => downloadAdvice(r)}>PDF</button> : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="fine">Commission is created only when a loan is actually disbursed. TDS is deducted as applicable when the commission is paid.</p>
    </>
  );
}

/* ------------------------------------------------------------- performance */

const monthKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

function lastMonths(n) {
  const out = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: d.toLocaleDateString("en-IN", { month: "short", year: "numeric" }),
    });
  }
  return out;
}

const lakh = (v) => Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 });

function Performance({ token, leads }) {
  const [data, setData] = useState(null);
  const [stand, setStand] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    api("/api/partner/earnings", { token }).then(setData).catch((e) => setErr(e.message));
    api("/api/partner/standing", { token }).then(setStand).catch(() => setStand(null)); // target and rank are extras, so a failure here is not shown
  }, [token]);

  if (err) return <p role="alert" className="err">{err}</p>;
  if (!data) return <p className="dp-loading">Loading...</p>;

  const rows = data.rows;
  const total = leads.length;
  const disbursedLeads = leads.filter((l) => l.status === "Disbursed").length;
  const inProcess = leads.filter((l) => !FINISHED.includes(l.status)).length;
  const conversion = total ? ((disbursedLeads / total) * 100).toFixed(1) : "0.0";
  const disbursedLakh = rows.reduce((a, r) => a + (r.disbursed_lakh || 0), 0);
  const earned = rows.reduce((a, r) => a + (r.dsa_amount || 0), 0);

  // product-wise: leads come from the lead list, money from the commissions
  const byProduct = {};
  const slot = (p) => (byProduct[p] = byProduct[p] || { leads: 0, cases: 0, lakh: 0, commission: 0 });
  leads.forEach((l) => { slot(l.loan_product || "Not specified").leads += 1; });
  rows.forEach((r) => { const s = slot(r.product); s.cases += 1; s.lakh += r.disbursed_lakh || 0; s.commission += r.dsa_amount || 0; });
  const productRows = Object.entries(byProduct).sort((a, b) => b[1].lakh - a[1].lakh || b[1].leads - a[1].leads);

  // last 6 months
  const months = lastMonths(6).map((m) => ({
    ...m,
    leads: leads.filter((l) => monthKey(l.created_at) === m.key).length,
    lakh: rows.filter((r) => monthKey(r.created_at) === m.key).reduce((a, r) => a + (r.disbursed_lakh || 0), 0),
    commission: rows.filter((r) => monthKey(r.created_at) === m.key).reduce((a, r) => a + (r.dsa_amount || 0), 0),
  }));
  const maxLakh = Math.max(...months.map((m) => m.lakh), 0);

  return (
    <>
      <div className="dp-tiles" style={{ marginTop: 0 }}>
        <div className="tile"><h3>{total}</h3><p>Total leads</p></div>
        <div className="tile"><h3>{inProcess}</h3><p>Cases in process</p></div>
        <div className="tile"><h3>{disbursedLeads}</h3><p>Disbursed cases</p></div>
        <div className="tile"><h3>{conversion}%</h3><p>Lead conversion</p></div>
        <div className="tile"><h3 style={{ fontSize: 22 }}>Rs {lakh(disbursedLakh)} lakh</h3><p>Total disbursement</p></div>
        <div className="tile"><h3 style={{ fontSize: 22 }}>{inr(earned)}</h3><p>Total commission earned</p></div>
      </div>

      {stand && (
        <>
          <h3 style={{ margin: "24px 0 8px" }}>This month ({stand.month})</h3>
          <div className="card dpx-month">
            {stand.target_lakh > 0 ? (
              <>
                <p><b>Rs {lakh(stand.achieved_lakh)} lakh</b> disbursed of your target <b>Rs {lakh(stand.target_lakh)} lakh</b> ({stand.achievement_pct}%)</p>
                <div className="dpx-prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(stand.achievement_pct || 0, 100)} aria-label="Monthly target achieved">
                  <div style={{ width: `${Math.min(stand.achievement_pct || 0, 100)}%` }} />
                </div>
              </>
            ) : (
              <p><b>Rs {lakh(stand.achieved_lakh)} lakh</b> disbursed this month. No monthly target is set for you yet.</p>
            )}
            <p className="fine" style={{ marginBottom: 0 }}>
              {stand.rank ? `Your rank this month: ${stand.rank} of ${stand.partners} partners.` : "You get a rank once you have a disbursement this month."}
            </p>
          </div>
          {stand.top.length > 0 && (
            <div className="adm-table" style={{ marginTop: 12 }}>
              <table>
                <thead><tr><th>Rank</th><th>Partner</th><th>Cases</th><th>Disbursed</th></tr></thead>
                <tbody>
                  {stand.top.map((t) => (
                    <tr key={t.rank} style={t.me ? { fontWeight: 700 } : undefined}>
                      <td>{t.rank}</td><td>{t.name}</td><td>{t.cases}</td><td>Rs {lakh(t.disbursed_lakh)} lakh</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="fine">Top 5 of this month. Other partners' names are hidden.</p>
        </>
      )}

      <h3 style={{ margin: "24px 0 8px" }}>Product-wise business</h3>
      {!productRows.length ? (
        <div className="card dp-state"><p>Your product-wise numbers appear here once you submit leads.</p></div>
      ) : (
        <div className="adm-table">
          <table>
            <thead><tr><th>Product</th><th>Leads</th><th>Disbursed cases</th><th>Disbursed amount</th><th>Your commission</th></tr></thead>
            <tbody>
              {productRows.map(([p, s]) => (
                <tr key={p}>
                  <td><b>{p}</b></td>
                  <td>{s.leads}</td>
                  <td>{s.cases}</td>
                  <td>Rs {lakh(s.lakh)} lakh</td>
                  <td>{inr(s.commission)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h3 style={{ margin: "24px 0 8px" }}>Last 6 months</h3>
      <div className="adm-table">
        <table>
          <thead><tr><th>Month</th><th>Leads submitted</th><th>Disbursed amount</th><th style={{ minWidth: 160 }}>&nbsp;</th><th>Commission</th></tr></thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.key}>
                <td><b>{m.label}</b></td>
                <td>{m.leads}</td>
                <td>Rs {lakh(m.lakh)} lakh</td>
                <td>
                  <div style={{ background: "#e8efe6", borderRadius: 6, height: 10, width: 150 }} aria-hidden="true">
                    <div style={{ background: "#7dc400", borderRadius: 6, height: 10, width: maxLakh ? `${Math.max((m.lakh / maxLakh) * 100, m.lakh ? 4 : 0)}%` : 0 }} />
                  </div>
                </td>
                <td>{inr(m.commission)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="fine">Numbers come from your submitted leads and your commissions. Conversion means disbursed leads out of all your leads. Target and rank are for the current month.</p>
    </>
  );
}

/* ---------------------------------------------------------------- my leads */

function Leads({ leads, onNew, startStatus = "" }) {
  const [q, setQ] = useState("");
  const [st, setSt] = useState(startStatus);
  const term = q.trim().toLowerCase();
  const shown = leads.filter((l) => (!st || l.status === st) && (!term || l.name.toLowerCase().includes(term) || l.phone.includes(term)));

  if (!leads.length) {
    return (
      <div className="card dp-state">
        <h3>No leads yet</h3>
        <p>Submit your first customer lead and follow it here till disbursement.</p>
        <button type="button" className="btn" onClick={onNew}>Create new lead</button>
      </div>
    );
  }

  return (
    <>
      <div className="dp-filters">
        <input placeholder="Search name or mobile" aria-label="Search leads" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Filter by status" value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="">All status</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="adm-table">
        <table>
          <thead><tr><th>Date</th><th>Lead</th><th>Customer</th><th>Mobile</th><th>Product</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.id}>
                <td>{new Date(l.created_at).toLocaleDateString("en-IN")}</td>
                <td>#{l.id}</td>
                <td><b>{l.name}</b>{l.business_name && <><br /><small>{l.business_name}</small></>}{l.source === "referral" && <><br /><small>Via your link</small></>}</td>
                <td>{l.phone}</td>
                <td>{l.loan_product || "-"}</td>
                <td>{l.amount_lakh != null ? `Rs ${l.amount_lakh} lakh` : "-"}</td>
                <td><span className={`dp-st st-${stCls(l.status)}`}>{STATUS_LABEL[l.status] || l.status}</span></td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan="7" className="adm-none">No lead matches your search.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="fine">The status changes when our team works on the lead. This page refreshes by itself.</p>
    </>
  );
}

/* --------------------------------------------------------------- navigation */

const ICONS = {
  dashboard: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  new: <><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></>,
  leads: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  performance: <path d="M3 20h18M6 16v-5M11 16V6M16 16v-8" />,
  earnings: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18M16 15h2" /></>,
  referral: <><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="6" r="2.5" /><circle cx="18" cy="18" r="2.5" /><path d="M8.2 11l7.6-4M8.2 13l7.6 4" /></>,
  profile: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 4-6 8-6s8 2 8 6" /></>,
};

function Icon({ name }) {
  return (
    <svg className="dpx-ic" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

// key, menu label, page title, page sub-line
const PAGES = [
  ["dashboard", "Dashboard", "Dashboard", "Here is a quick summary of your business with us."],
  ["new", "Create new lead", "Create new lead", "Add your customer's details. Our team follows up."],
  ["leads", "My leads", "My leads", "Follow every lead till disbursement."],
  ["performance", "Performance", "Performance", "Your conversion, product-wise business and last 6 months."],
  ["earnings", "Earnings", "Earnings", "Your commission, TDS and payout statements."],
  ["referral", "Referral", "Referral", "Share your link and track who joined."],
  ["profile", "Profile", "Profile", "Your partner account details."],
];

/* --------------------------------------------------------------- dashboard */

function Dashboard({ token, leads, go }) {
  const [earn, setEarn] = useState(null); // null = loading, false = could not load

  useEffect(() => {
    api("/api/partner/earnings", { token }).then(setEarn).catch(() => setEarn(false));
  }, [token]);

  const count = (s) => leads.filter((l) => l.status === s).length;
  const inProcess = leads.filter((l) => !FINISHED.includes(l.status)).length;
  const recent = leads.slice(0, 5);
  const s = earn ? earn.summary : null;

  return (
    <>
      <div className="dp-tiles dpx-tiles">
        <button type="button" className="tile dpx-tile" onClick={() => go("leads")}><h3>{leads.length}</h3><p>Total leads</p></button>
        <button type="button" className="tile dpx-tile" onClick={() => go("leads")}><h3>{inProcess}</h3><p>In process</p></button>
        <button type="button" className="tile dpx-tile" onClick={() => go("leads", "Sanctioned")}><h3>{count("Sanctioned")}</h3><p>Sanctioned</p></button>
        <button type="button" className="tile dpx-tile" onClick={() => go("leads", "Disbursed")}><h3>{count("Disbursed")}</h3><p>Disbursed</p></button>
        <button type="button" className="tile dpx-tile" onClick={() => go("leads", "Rejected")}><h3>{count("Rejected")}</h3><p>Rejected</p></button>
      </div>

      <div className="dp-tiles dpx-tiles">
        <button type="button" className="tile dpx-tile" onClick={() => go("earnings")}><h3 style={{ fontSize: 22 }}>{s ? inr(s.pending) : "-"}</h3><p>Pending commission</p></button>
        <button type="button" className="tile dpx-tile" onClick={() => go("earnings")}><h3 style={{ fontSize: 22 }}>{s ? inr(s.paid) : "-"}</h3><p>Paid (after TDS)</p></button>
        <button type="button" className="tile dpx-tile" onClick={() => go("performance")}><h3>{leads.length ? ((count("Disbursed") / leads.length) * 100).toFixed(1) : "0.0"}%</h3><p>Lead conversion</p></button>
      </div>
      {earn === false && <p className="fine">Your earnings could not be loaded right now.</p>}

      <h3 className="dp-h" style={{ marginTop: 26 }}>Quick actions</h3>
      <div className="dpx-quick">
        <button type="button" className="dpx-q" onClick={() => go("new")}><Icon name="new" /><b>Create new lead</b><span>Submit a customer</span></button>
        <button type="button" className="dpx-q" onClick={() => go("referral")}><Icon name="referral" /><b>Share referral link</b><span>Copy or WhatsApp</span></button>
        <button type="button" className="dpx-q" onClick={() => go("earnings")}><Icon name="earnings" /><b>Payout statement</b><span>Download Excel</span></button>
        <button type="button" className="dpx-q" onClick={() => go("performance")}><Icon name="performance" /><b>Performance</b><span>Product-wise business</span></button>
      </div>

      <div className="dpx-rh">
        <h3 className="dp-h" style={{ margin: 0 }}>Recent leads</h3>
        {leads.length > 0 && <button type="button" className="btn ghost sm" onClick={() => go("leads")}>View all</button>}
      </div>
      {!recent.length ? (
        <div className="card dp-state" style={{ margin: "12px 0" }}>
          <h3>No leads yet</h3>
          <p>Submit your first customer lead and follow it here till disbursement.</p>
          <button type="button" className="btn" onClick={() => go("new")}>Create new lead</button>
        </div>
      ) : (
        <div className="adm-table" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Date</th><th>Lead</th><th>Customer</th><th>Product</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>
              {recent.map((l) => (
                <tr key={l.id}>
                  <td>{new Date(l.created_at).toLocaleDateString("en-IN")}</td>
                  <td>#{l.id}</td>
                  <td><b>{l.name}</b></td>
                  <td>{l.loan_product || "-"}</td>
                  <td>{l.amount_lakh != null ? `Rs ${l.amount_lakh} lakh` : "-"}</td>
                  <td><span className={`dp-st st-${stCls(l.status)}`}>{STATUS_LABEL[l.status] || l.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/* ----------------------------------------------------------------- profile */

function Profile({ me }) {
  const rows = [
    ["Name", me.name || "-"],
    ["Firm", me.firm_name || "-"],
    ["Email", me.email || "-"],
    ["Mobile", me.phone || "-"],
    ["DSA ID", me.code || "-"],
    ["Partner code", me.referral_code || "-"],
    ["Account status", "Approved"],
  ];
  return (
    <div className="card dpx-prof">
      <dl>
        {rows.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
      </dl>
      <p className="fine">To change your KYC or bank details, please contact our team.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ portal */

export default function Dsa() {
  const nav = useNavigate();
  const session = getSession();
  const token = session ? session.token : "";
  const [me, setMe] = useState(null);
  const [leads, setLeads] = useState([]);
  const [tab, setTab] = useState("dashboard");
  const [leadFilter, setLeadFilter] = useState(""); // status chosen by clicking a dashboard tile
  const [menu, setMenu] = useState(false); // sidebar open on a phone
  const [loadErr, setLoadErr] = useState("");

  const logout = useCallback(() => { clearSession(); nav("/", { replace: true }); }, [nav]);

  const load = useCallback(async () => {
    try {
      const m = await api("/api/partner/me", { token });
      setMe(m);
      if (m.status === "active") setLeads(await api("/api/partner/leads", { token }));
      setLoadErr("");
    } catch (e) {
      if (e.status === 401) logout(); else setLoadErr(e.message);
    }
  }, [token, logout]);

  // the page refreshes by itself, so an approval or a status change shows up without logging in again
  useEffect(() => {
    if (!token) return undefined;
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [token, load]);

  if (!session) return <Navigate to="/login" replace />;
  if (session.user.role !== "dsa") return <Navigate to={portalFor(session.user.role)} replace />;

  const name = (me && me.name) || session.user.name || "Partner";
  const applyAgain = () => { clearSession(); nav("/login?role=dsa", { replace: true }); };
  const go = (t, status = "") => { setLeadFilter(status); setTab(t); setMenu(false); window.scrollTo(0, 0); };

  // not approved yet (or still loading): the simple page without the menu
  if (!me || me.status !== "active") {
    let body;
    if (!me) {
      body = loadErr
        ? <div className="card dp-state"><h3>Could not load your account</h3><p className="err">{loadErr}</p><button type="button" className="btn" onClick={load}>Try again</button></div>
        : <p className="dp-loading">Loading...</p>;
    } else if (me.status === "pending") {
      body = (
        <div className="card dp-state">
          <span className="cdone-tick" aria-hidden="true">⏳</span>
          <h3>Your account is under review</h3>
          <p>Our team is checking your KYC details and documents. We will email you at {me.email} once your partner account is approved. This page updates by itself.</p>
        </div>
      );
    } else {
      body = (
        <div className="card dp-state">
          <h3>Your application was not approved</h3>
          {me.reject_reason && <p className="kyc-note">Reason from our team: {me.reject_reason}</p>}
          <p>You can fix the details and send your KYC again with the same email.</p>
          <button type="button" className="btn" onClick={applyAgain}>Apply again</button>
        </div>
      );
    }
    return (
      <div className="dp">
        <header className="dp-top">
          <div className="dp-in">
            <div className="dp-brand"><span className="mark">PB</span>Paisa Business <small>Partner</small></div>
            <div className="dp-user">
              <span className="dp-who"><b>{name}</b></span>
              <button type="button" className="dp-out" onClick={logout}>Log out</button>
            </div>
          </div>
        </header>
        <main className="dp-main">{body}</main>
      </div>
    );
  }

  // approved partner: sidebar layout
  const partnerCode = me.referral_code || me.code || "";
  const page = PAGES.find((p) => p[0] === tab) || PAGES[0];

  return (
    <div className="dpx">
      <aside className={`dpx-side${menu ? " open" : ""}`}>
        <div className="dpx-brand">
          <span className="mark">PB</span>
          <div><b>Paisa Business</b><small>PARTNER AREA</small></div>
        </div>
        <p className="dpx-cap">MAIN MENU</p>
        <nav aria-label="Partner menu">
          {PAGES.map(([k, label]) => (
            <button key={k} type="button" className={`dpx-item${tab === k ? " on" : ""}`} aria-current={tab === k ? "page" : undefined} onClick={() => go(k)}>
              <Icon name={k} /><span>{label}</span>
            </button>
          ))}
        </nav>
        <div className="dpx-foot">
          <b>{name}</b>
          <small>{me.email}</small>
          <button type="button" className="dpx-out" onClick={logout}>Log out</button>
        </div>
      </aside>
      {menu && <div className="dpx-ov" onClick={() => setMenu(false)} aria-hidden="true" />}

      <div className="dpx-main">
        <header className="dpx-bar">
          <button type="button" className="dpx-burger" aria-label="Open menu" onClick={() => setMenu(true)}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
          <div className="dpx-title">
            <h1>{tab === "dashboard" ? `Welcome, ${name}` : page[2]}</h1>
            <p>{tab === "dashboard" ? `${me.firm_name ? `${me.firm_name} · ` : ""}Partner code ${partnerCode}` : page[3]}</p>
          </div>
          {tab !== "new" && <button type="button" className="btn" onClick={() => go("new")}>+ New lead</button>}
        </header>

        <main className="dpx-body">
          {loadErr && <p role="alert" className="err">{loadErr}</p>}
          {tab === "dashboard" && <Dashboard token={token} leads={leads} go={go} />}
          {tab === "new" && <LeadForm token={token} onCreated={(l) => setLeads((x) => [l, ...x])} onViewLeads={() => go("leads")} />}
          {tab === "leads" && <Leads key={leadFilter} leads={leads} onNew={() => go("new")} startStatus={leadFilter} />}
          {tab === "performance" && <Performance token={token} leads={leads} />}
          {tab === "earnings" && <Earnings token={token} />}
          {tab === "referral" && <Referral token={token} code={partnerCode} leads={leads} />}
          {tab === "profile" && <Profile me={me} />}
        </main>
      </div>
    </div>
  );
}