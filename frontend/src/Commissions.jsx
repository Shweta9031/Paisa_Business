import { useCallback, useEffect, useState } from "react";
import { api, apiDownload } from "./api.js";
import "./kyc.css";

const PRODUCTS = ["Business Loan", "CC / OD", "LAP / LRD", "Machinery Finance", "Project Funding"];
const LAKH = 100000;

const inr = (v) => `Rs ${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dec = (v) => v.replace(/[^\d.]/g, "").replace(/^(\d*\.?\d{0,2}).*$/, "$1");
const dateOf = (iso) => new Date(iso).toLocaleDateString("en-IN");
const dmy = (ymd) => ymd.split("-").reverse().join("/"); // 2026-12-02 -> 02/12/2026
const todayStr = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in the browser's own timezone

function Drawer({ title, sub, onClose, children }) {
  return (
    <>
      <div className="adm-ov" onClick={onClose} />
      <aside className="adm-drawer" role="dialog" aria-modal="true" aria-label={title}>
        <div className="adm-dh">
          <div><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
          <button className="adm-x" onClick={onClose} aria-label="Close">&times;</button>
        </div>
        {children}
      </aside>
    </>
  );
}

function F({ id, label, hint, children }) {
  return (
    <div className="kx-f full" style={{ marginBottom: 14 }}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <p className="kx-hint">{hint}</p>}
    </div>
  );
}

/* ------------------------------------------------ mark a partner lead as Disbursed */

export function DisburseModal({ lead, token, onClose, onDone }) {
  const guess = lead.details?.dsa?.loan_product || "";
  const [banks, setBanks] = useState([]);
  const [product, setProduct] = useState(PRODUCTS.includes(guess) ? guess : "");
  const asked = Number(lead.details?.dsa?.amount_lakh) || 0; // what the partner asked for, only shown as a hint
  const [amount, setAmount] = useState(""); // the admin types the amount that was really disbursed
  const [bank, setBank] = useState("");
  const [rate, setRate] = useState(null); // answer of the rate lookup: { set, ... } or null while loading
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/api/commission/rates", { token }).then((d) => setBanks(d.banks || [])).catch((e) => setErr(e.message));
  }, [token]);

  // find the rate that applies to this product and bank (a short wait, so it does not call on every key press)
  useEffect(() => {
    if (!product) { setRate(null); return undefined; }
    let stale = false;
    setRate(null);
    const t = setTimeout(() => {
      api(`/api/commission/rates/lookup?product=${encodeURIComponent(product)}&bank=${encodeURIComponent(bank.trim())}`, { token })
        .then((r) => { if (!stale) setRate(r); })
        .catch((e) => { if (!stale) setErr(e.message); });
    }, 300);
    return () => { stale = true; clearTimeout(t); };
  }, [product, bank, token]);

  const amt = Number(amount);
  const ready = rate && rate.set;
  const gross = ready && amt > 0 ? (amt * LAKH * rate.bank_pct) / 100 : null;
  const share = gross !== null ? (gross * rate.dsa_share_pct) / 100 : null;
  const noRate = product && rate && !rate.set;

  async function submit(e) {
    e.preventDefault();
    if (!product) { setErr("Choose the loan product"); return; }
    if (!(amt > 0)) { setErr("Enter the disbursed amount in lakh"); return; }
    setErr(""); setBusy(true);
    try {
      await api("/api/commission/disburse", { method: "POST", token, body: { lead_id: lead.id, product, disbursed_lakh: amt, bank: bank.trim() } });
      onDone();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }

  return (
    <Drawer title="Mark as Disbursed" sub={`#${lead.id} · ${lead.name}${lead.dsa_name ? ` · Partner: ${lead.dsa_name}` : ""}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <F id="dz-product" label="Loan product">
          <select id="dz-product" value={product} onChange={(e) => setProduct(e.target.value)}>
            <option value="">Choose a product</option>
            {PRODUCTS.map((p) => <option key={p}>{p}</option>)}
          </select>
        </F>
        <F id="dz-amount" label="Disbursed amount (Rs lakh)" hint={asked ? `The partner asked for Rs ${asked} lakh. Enter the amount that was actually disbursed.` : "Enter the amount that was actually disbursed."}>
          <input id="dz-amount" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(dec(e.target.value))} />
        </F>
        <F id="dz-bank" label="Bank or lender (optional)" hint="Pick a bank from the list to use its own rate. Any other name uses the product's default rate.">
          <input id="dz-bank" list="dz-banks" maxLength={100} autoComplete="off" value={bank} onChange={(e) => setBank(e.target.value)} />
          <datalist id="dz-banks">{banks.map((b) => <option key={b} value={b} />)}</datalist>
        </F>

        {asked > 0 && amt > asked && <p role="alert" className="err">This is more than the Rs {asked} lakh the partner asked for. Please check the amount.</p>}
        {noRate && <p role="alert" className="err">No approved commission rate is in force for {product}. Add and approve one in the Commissions tab, Rates, first.</p>}
        {ready && (
          <p className="fine">
            Rate used: <b>{rate.bank_match ? `${rate.rate_bank} rate` : "Default rate (all banks)"}</b>, effective from {dmy(rate.effective_from)}<br />
            {gross !== null && (
              <>
                Company commission ({rate.bank_pct}%): <b>{inr(gross)}</b><br />
                Partner share ({rate.dsa_share_pct}%): <b>{inr(share)}</b>, before TDS
              </>
            )}
          </p>
        )}

        <div className="adm-acts" style={{ marginTop: 16 }}>
          <button type="submit" className="btn" disabled={busy || !ready}>{busy ? "Saving..." : "Mark Disbursed"}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
        {err && <p role="alert" className="err">{err}</p>}
        <p className="fine">The lead status becomes Disbursed and a pending commission is created for the partner.</p>
      </form>
    </Drawer>
  );
}

/* ------------------------------------------------------------------ mark as paid */

function PayDrawer({ c, token, onClose, onDone }) {
  const [tds, setTds] = useState("0");
  const [utr, setUtr] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const t = Number(tds) || 0;
  const tdsAmount = (c.dsa_amount * t) / 100;

  async function submit(e) {
    e.preventDefault();
    if (utr.trim().length < 6) { setErr("Enter the payment UTR number (at least 6 characters)"); return; }
    if (t < 0 || t > 30) { setErr("TDS must be between 0 and 30 %"); return; }
    setErr(""); setBusy(true);
    try {
      await api(`/api/commission/${c.id}/pay`, { method: "POST", token, body: { tds_pct: t, utr: utr.trim() } });
      onDone();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }

  return (
    <Drawer title="Mark commission as paid" sub={`${c.dsa_name} · lead #${c.lead_id} · ${c.product}`} onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <p className="fine">Partner share: <b>{inr(c.dsa_amount)}</b></p>
        <F id="pay-tds" label="TDS (%)" hint="Enter the TDS % that applies to this partner. Use 0 if none is deducted.">
          <input id="pay-tds" inputMode="decimal" autoComplete="off" value={tds} onChange={(e) => setTds(dec(e.target.value))} />
        </F>
        <F id="pay-utr" label="Payment UTR number">
          <input id="pay-utr" maxLength={30} autoComplete="off" value={utr} onChange={(e) => setUtr(e.target.value.toUpperCase())} />
        </F>
        <p className="fine">TDS: <b>{inr(tdsAmount)}</b> &middot; Net payout: <b>{inr(c.dsa_amount - tdsAmount)}</b></p>
        <div className="adm-acts" style={{ marginTop: 16 }}>
          <button type="submit" className="btn" disabled={busy}>{busy ? "Saving..." : "Mark paid"}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
        {err && <p role="alert" className="err">{err}</p>}
        <p className="fine">The partner gets an email with the amount and the UTR.</p>
      </form>
    </Drawer>
  );
}

/* ---------------------------------------------------------------- add a new rate */

function RateDrawer({ token, banks, today, onClose, onDone }) {
  const [product, setProduct] = useState("");
  const [bank, setBank] = useState("");
  const [bankPct, setBankPct] = useState("");
  const [share, setShare] = useState("60");
  const [from, setFrom] = useState(today);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const b = Number(bankPct);
    const s = Number(share);
    if (!product) { setErr("Choose the loan product"); return; }
    if (!(b > 0 && b <= 10)) { setErr("Bank commission must be more than 0 and up to 10 %"); return; }
    if (!(s > 0 && s <= 100)) { setErr("Partner share must be more than 0 and up to 100 %"); return; }
    if (!from || from < today) { setErr("Choose today or a later date as the effective date"); return; }
    setErr(""); setBusy(true);
    try {
      await api("/api/commission/rates", { method: "POST", token, body: { product, bank: bank.trim(), bank_pct: b, dsa_share_pct: s, effective_from: from } });
      onDone();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }

  return (
    <Drawer title="Add or revise a rate" sub="The old rate is kept in the history." onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <F id="rt-product" label="Loan product">
          <select id="rt-product" value={product} onChange={(e) => setProduct(e.target.value)}>
            <option value="">Choose a product</option>
            {PRODUCTS.map((p) => <option key={p}>{p}</option>)}
          </select>
        </F>
        <F id="rt-bank" label="Bank (optional)" hint="Leave empty for the default rate of this product (all banks). Type a bank name for a bank-wise rate.">
          <input id="rt-bank" list="rt-banks" maxLength={100} autoComplete="off" value={bank} onChange={(e) => setBank(e.target.value)} />
          <datalist id="rt-banks">{banks.map((b) => <option key={b} value={b} />)}</datalist>
        </F>
        <F id="rt-pct" label="Bank commission (% of disbursed amount)">
          <input id="rt-pct" inputMode="decimal" autoComplete="off" value={bankPct} onChange={(e) => setBankPct(dec(e.target.value))} />
        </F>
        <F id="rt-share" label="Partner share (% of that commission)">
          <input id="rt-share" inputMode="decimal" autoComplete="off" value={share} onChange={(e) => setShare(dec(e.target.value))} />
        </F>
        <F id="rt-from" label="Effective from" hint="The rate is used for leads disbursed on or after this date, once it is approved.">
          <input id="rt-from" type="date" min={today} value={from} onChange={(e) => setFrom(e.target.value)} />
        </F>
        <div className="adm-acts" style={{ marginTop: 16 }}>
          <button type="submit" className="btn" disabled={busy}>{busy ? "Saving..." : "Save as pending"}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
        {err && <p role="alert" className="err">{err}</p>}
        <p className="fine">The rate stays Pending until you approve it in the list.</p>
      </form>
    </Drawer>
  );
}

/* --------------------------------------------------------------------- reports */

function Reports({ token }) {
  const [month, setMonth] = useState(() => new Date().toLocaleDateString("en-CA").slice(0, 7)); // YYYY-MM
  const [data, setData] = useState(null);
  const [targets, setTargets] = useState({}); // partner id -> text typed in the target box
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [dl, setDl] = useState(false);
  const [savingId, setSavingId] = useState(0);

  const load = useCallback(async () => {
    if (!month) return;
    try {
      const d = await api(`/api/commission/reports?month=${month}`, { token });
      setData(d);
      setTargets(Object.fromEntries(d.ranking.map((p) => [p.dsa_id, p.target_lakh ? String(p.target_lakh) : ""])));
      setErr("");
    } catch (e) { setErr(e.message); }
  }, [token, month]);

  useEffect(() => { setData(null); load(); }, [load]);

  async function saveTarget(p) {
    const v = Number(targets[p.dsa_id] || 0);
    if (!(v >= 0)) { setErr("Enter the target in Rs lakh (0 removes it)"); return; }
    setSavingId(p.dsa_id); setErr(""); setMsg("");
    try {
      await api(`/api/commission/targets/${p.dsa_id}`, { method: "PUT", token, body: { target_lakh: v } });
      setMsg(v ? `Monthly target of ${p.name} saved: Rs ${v} lakh.` : `Target of ${p.name} removed.`);
      await load();
    } catch (e) { setErr(e.message); } finally { setSavingId(0); }
  }

  async function download() {
    setDl(true); setErr("");
    try { await apiDownload(`/api/commission/reports/export?month=${month}`, { token, filename: `business-report-${month}.xlsx` }); }
    catch (e) { setErr(e.message); } finally { setDl(false); }
  }

  const t = data ? data.totals : null;

  return (
    <>
      <div className="adm-acts" style={{ marginTop: 14, alignItems: "center", flexWrap: "wrap" }}>
        <input type="month" aria-label="Report month" style={{ width: "auto" }} value={month} onChange={(e) => setMonth(e.target.value)} />
        <button type="button" className="btn" disabled={dl || !month || !data} onClick={download}>{dl ? "Preparing..." : "Download Excel"}</button>
      </div>
      {err && <p role="alert" className="err">{err}</p>}
      {msg && <p role="status" className="fine">{msg}</p>}
      {!month && <p className="fine">Choose a month.</p>}

      {t && (
        <div className="adm-stats" style={{ marginTop: 14 }}>
          <div className="tile"><h3>{t.cases}</h3><p>Cases disbursed</p></div>
          <div className="tile"><h3 style={{ fontSize: 22 }}>Rs {t.disbursed_lakh} lakh</h3><p>Loan disbursed</p></div>
          <div className="tile"><h3 style={{ fontSize: 22 }}>{inr(t.gross)}</h3><p>Company commission</p></div>
          <div className="tile"><h3 style={{ fontSize: 22 }}>{inr(t.margin)}</h3><p>Company margin</p></div>
        </div>
      )}

      <h3 style={{ margin: "22px 0 8px" }}>Bank-wise business</h3>
      <div className="adm-table">
        <table>
          <thead><tr><th>Bank</th><th>Cases</th><th>Loan disbursed</th><th>Company commission</th><th>Partner share</th><th>Company margin</th></tr></thead>
          <tbody>
            {data && data.banks.map((b) => (
              <tr key={b.bank}>
                <td><b>{b.bank}</b></td><td>{b.cases}</td><td>Rs {b.disbursed_lakh} lakh</td>
                <td>{inr(b.gross)}</td><td>{inr(b.dsa_amount)}</td><td>{inr(b.margin)}</td>
              </tr>
            ))}
            {data && !data.banks.length && <tr><td colSpan="6" className="adm-none">No disbursement in this month.</td></tr>}
            {!data && <tr><td colSpan="6" className="adm-none">Loading...</td></tr>}
          </tbody>
        </table>
      </div>

      <h3 style={{ margin: "22px 0 8px" }}>Partner ranking and monthly target</h3>
      <div className="adm-table">
        <table>
          <thead><tr><th>Rank</th><th>Partner</th><th>Cases</th><th>Loan disbursed</th><th>Company commission</th><th>Monthly target (Rs lakh)</th><th>Achievement</th></tr></thead>
          <tbody>
            {data && data.ranking.map((p) => (
              <tr key={p.dsa_id}>
                <td>{p.disbursed_lakh > 0 ? p.rank : "-"}</td>
                <td><b>{p.name}</b><br /><small>PB-DSA-{String(p.dsa_id).padStart(4, "0")}</small></td>
                <td>{p.cases}</td>
                <td>Rs {p.disbursed_lakh} lakh</td>
                <td>{inr(p.gross)}</td>
                <td>
                  <div className="adm-acts" style={{ flexWrap: "nowrap" }}>
                    <input inputMode="decimal" aria-label={`Monthly target of ${p.name} in lakh`} style={{ width: 90 }} value={targets[p.dsa_id] ?? ""}
                      onChange={(e) => setTargets((x) => ({ ...x, [p.dsa_id]: dec(e.target.value) }))} />
                    <button type="button" className="btn sm" disabled={savingId === p.dsa_id} onClick={() => saveTarget(p)}>Save</button>
                  </div>
                </td>
                <td>{p.achievement_pct != null ? `${p.achievement_pct}%` : "No target"}</td>
              </tr>
            ))}
            {data && !data.ranking.length && <tr><td colSpan="7" className="adm-none">No approved partners yet.</td></tr>}
            {!data && <tr><td colSpan="7" className="adm-none">Loading...</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="fine">Ranking is by loan amount disbursed in the month (Indian time). The target is one monthly figure per partner and applies to every month; enter 0 to remove it. Partners see only their own target and rank.</p>
    </>
  );
}

/* --------------------------------------------------------------------- the tab */

export default function Commissions({ token }) {
  const [data, setData] = useState(null);
  const [rates, setRates] = useState(null); // { rows, banks, today }
  const [sub, setSub] = useState("list");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [payFor, setPayFor] = useState(null);
  const [addRate, setAddRate] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const [productFilter, setProductFilter] = useState("");
  const [busyId, setBusyId] = useState(0);
  const [month, setMonth] = useState(""); // YYYY-MM, only for the Excel download
  const [dl, setDl] = useState(false);

  const load = useCallback(async () => {
    try {
      const [d, r] = await Promise.all([api("/api/commission", { token }), api("/api/commission/rates", { token })]);
      setData(d);
      setRates(r);
      setErr("");
    } catch (e) { setErr(e.status === 403 ? "Only an admin can see commissions." : e.message); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  async function decide(r, action) {
    const label = action === "approve" ? "Approve" : "Reject";
    const where = r.bank ? r.bank : "all banks";
    if (!window.confirm(`${label} the ${r.product} rate for ${where}: bank ${r.bank_pct}%, partner share ${r.dsa_share_pct}%, from ${dmy(r.effective_from)}?`)) return;
    setBusyId(r.id); setErr(""); setMsg("");
    try {
      const out = await api(`/api/commission/rates/${r.id}/${action}`, { method: "POST", token });
      setRates(out);
      setMsg(action === "approve" ? "Rate approved. It applies to new commissions from its effective date." : "Rate rejected.");
    } catch (e) { setErr(e.message); } finally { setBusyId(0); }
  }

  async function download() {
    setDl(true); setErr(""); setMsg("");
    try {
      await apiDownload(`/api/commission/export${month ? `?month=${month}` : ""}`, { token, filename: `commission-report-${month || "all"}.xlsx` });
    } catch (e) { setErr(e.message); } finally { setDl(false); }
  }

  async function cancel(c) {
    if (!window.confirm(`Cancel the pending commission of ${c.dsa_name} for lead #${c.lead_id}?`)) return;
    try { await api(`/api/commission/${c.id}`, { method: "DELETE", token }); load(); }
    catch (e) { setErr(e.message); }
  }

  const rows = data ? data.rows : [];
  const s = data ? data.summary : null;
  const allRates = rates ? rates.rows : [];
  const pendingCount = allRates.filter((r) => r.state === "Pending").length;
  const shownRates = allRates.filter((r) => (!productFilter || r.product === productFilter) && (showOld || !["Old", "Rejected"].includes(r.state)));

  return (
    <>
      {s && (
        <div className="adm-stats" style={{ marginTop: 16 }}>
          <div className="tile"><h3 style={{ fontSize: 22 }}>{inr(s.pending)}</h3><p>Pending partner payout</p></div>
          <div className="tile"><h3 style={{ fontSize: 22 }}>{inr(s.paid)}</h3><p>Paid (after TDS)</p></div>
          <div className="tile"><h3>{s.count}</h3><p>Commission entries</p></div>
        </div>
      )}

      <div className="adm-sub" role="group" aria-label="Commission views" style={{ marginTop: 16 }}>
        <button type="button" aria-pressed={sub === "list"} className={sub === "list" ? "on" : ""} onClick={() => setSub("list")}>Commissions</button>
        <button type="button" aria-pressed={sub === "rates"} className={sub === "rates" ? "on" : ""} onClick={() => setSub("rates")}>
          Rates{pendingCount > 0 ? ` (${pendingCount} pending)` : ""}
        </button>
        <button type="button" aria-pressed={sub === "reports"} className={sub === "reports" ? "on" : ""} onClick={() => setSub("reports")}>Reports</button>
      </div>

      {err && <p role="alert" className="err">{err}</p>}
      {msg && <p role="status" className="fine">{msg}</p>}

      {sub === "list" && (
        <>
          <div className="adm-acts" style={{ marginBottom: 14, alignItems: "center", flexWrap: "wrap" }}>
            <input type="month" aria-label="Report month" style={{ width: "auto" }} value={month} onChange={(e) => setMonth(e.target.value)} />
            <button type="button" className="btn" disabled={dl} onClick={download}>{dl ? "Preparing..." : "Download Excel"}</button>
            {month && <button type="button" className="btn ghost" onClick={() => setMonth("")}>All time</button>}
          </div>
          <div className="adm-table">
            <table>
              <thead>
                <tr><th>Date</th><th>Lead</th><th>Partner</th><th>Product</th><th>Disbursed</th><th>Company commission</th><th>Partner share</th><th>TDS</th><th>Net payout</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className={c.status === "Paid" ? "adm-done" : ""}>
                    <td>{dateOf(c.created_at)}</td>
                    <td>#{c.lead_id}<br /><small>{c.lead_name}</small></td>
                    <td><b>{c.dsa_name}</b></td>
                    <td>{c.product}{c.bank && <><br /><small>{c.bank}</small></>}</td>
                    <td>Rs {c.disbursed_lakh} lakh</td>
                    <td>{inr(c.gross)}<br /><small>{c.bank_pct}%</small></td>
                    <td>{inr(c.dsa_amount)}<br /><small>{c.dsa_share_pct}%</small></td>
                    <td>{c.status === "Paid" ? <>{inr(c.tds_amount)}<br /><small>{c.tds_pct}%</small></> : "-"}</td>
                    <td>{c.status === "Paid" ? <b>{inr(c.net_amount)}</b> : "-"}</td>
                    <td>{c.status}{c.status === "Paid" && <><br /><small>UTR {c.utr}</small><br /><small>{dateOf(c.paid_at)}</small></>}</td>
                    <td>
                      {c.status === "Pending" && (
                        <div className="adm-acts">
                          <button type="button" className="btn sm" onClick={() => setPayFor(c)}>Mark paid</button>
                          <button type="button" className="btn sm danger" onClick={() => cancel(c)}>Cancel</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!rows.length && <tr><td colSpan="11" className="adm-none">{data ? "No commissions yet." : "Loading..."}</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="fine">The Excel report has all partners, with company commission and company margin (for accounts). Choose a month, or leave it empty for everything.</p>
          <p className="fine">A commission is created when a partner lead is marked Disbursed in the Leads tab. A pending commission with a wrong amount can be cancelled, then the lead can be marked Disbursed again.</p>
        </>
      )}

      {sub === "reports" && <Reports token={token} />}

      {sub === "rates" && (
        <>
          <div className="adm-acts" style={{ marginTop: 14, alignItems: "center", flexWrap: "wrap" }}>
            <button type="button" className="btn" onClick={() => { setMsg(""); setAddRate(true); }} disabled={!rates}>Add or revise a rate</button>
            <select aria-label="Filter by product" value={productFilter} onChange={(e) => setProductFilter(e.target.value)}>
              <option value="">All products</option>
              {PRODUCTS.map((p) => <option key={p}>{p}</option>)}
            </select>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={showOld} onChange={(e) => setShowOld(e.target.checked)} /> Show history (old and rejected)
            </label>
          </div>

          <div className="adm-table" style={{ marginTop: 14 }}>
            <table>
              <thead><tr><th>Loan product</th><th>Bank</th><th>Bank commission</th><th>Partner share</th><th>Effective from</th><th>Status</th><th>Added by</th><th>Approved by</th><th>Action</th></tr></thead>
              <tbody>
                {shownRates.map((r) => (
                  <tr key={r.id} className={["Old", "Rejected"].includes(r.state) ? "adm-done" : ""}>
                    <td><b>{r.product}</b></td>
                    <td>{r.bank || "All banks (default)"}</td>
                    <td>{r.bank_pct}%</td>
                    <td>{r.dsa_share_pct}%</td>
                    <td>{dmy(r.effective_from)}</td>
                    <td>{r.state}<br /><small>added {dateOf(r.created_at)}</small></td>
                    <td>{r.created_by}</td>
                    <td>{r.approved_by || "-"}{r.decided_at && <><br /><small>{dateOf(r.decided_at)}</small></>}</td>
                    <td>
                      {r.state === "Pending" && (
                        <div className="adm-acts">
                          <button type="button" className="btn sm" disabled={busyId === r.id} onClick={() => decide(r, "approve")}>Approve</button>
                          <button type="button" className="btn sm danger" disabled={busyId === r.id} onClick={() => decide(r, "reject")}>Reject</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {!shownRates.length && <tr><td colSpan="9" className="adm-none">{rates ? "No rates yet. Use Add or revise a rate." : "Loading..."}</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="fine">
            Current = in force today. Scheduled = approved, starts on its date. Pending = waiting for approval. A bank-wise rate is used before the default (all banks) rate.
            A rate is never edited: a change is added as a new rate, and the old one stays in the history. Old commissions never change.
            Example: bank 1.5% and partner share 60% on Rs 3 lakh gives Rs 4,500 company commission and Rs 2,700 for the partner.
          </p>
        </>
      )}

      {payFor && <PayDrawer c={payFor} token={token} onClose={() => setPayFor(null)} onDone={() => { setPayFor(null); load(); }} />}
      {addRate && rates && (
        <RateDrawer token={token} banks={rates.banks} today={todayStr()} onClose={() => setAddRate(false)}
          onDone={() => { setAddRate(false); setMsg("Rate saved as Pending. Approve it in the list to make it active."); load(); }} />
      )}
    </>
  );
}