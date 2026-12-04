import { useCallback, useEffect, useState } from "react";
import Documents from "./Documents.jsx";
import Commissions, { DisburseModal } from "./Commissions.jsx";
import "./kyc.css";
import "./adm-extra.css";

const STATUSES = ["New", "Applied", "Contacted", "Documents", "Login", "Credit Underwriting", "On Hold", "Sanctioned", "Disbursed", "Rejected"];
const KINDS = { loan: "Business loan", partner: "Partner (DSA)", other: "Something else" };
const SOURCES = { website: "Website", dsa: "Partner (DSA)", referral: "Referral", customer_portal: "Customer portal" };
const DSA_TABS = [["pending", "Pending"], ["active", "Approved"], ["rejected", "Rejected"], ["blocked", "Blocked"]];
const DSA_STATUS_LABEL = { pending: "Pending", active: "Approved", rejected: "Rejected", blocked: "Blocked" };
const dmyIso = (v) => (v ? v.slice(0, 10).split("-").reverse().join("/") : "-"); // 2026-12-03 -> 03/12/2026
// [key, label, optional formatter(value, whole profile)]
const KYC_FIELDS = [
  ["dob", "Date of birth", dmyIso], ["gender", "Gender"], ["category", "Category"],
  ["experience_years", "Experience", (v) => (v === null || v === undefined || v === "" ? "-" : `${v} year${Number(v) === 1 ? "" : "s"}`)],
  ["firm_name", "Firm / company"], ["city", "City"], ["state", "State"],
  ["address", "Address"], ["pincode", "Pincode"], ["address_proof_type", "Address proof type"],
  ["pan", "PAN number"], ["aadhaar_last4", "Aadhaar (last 4 digits)"], ["gst", "GST number"],
  ["bank_holder", "Account holder"], ["bank_account", "Bank account number"], ["ifsc", "IFSC code"],
  ["agreement_accepted", "Partner agreement", (v, p) => (v ? `Accepted on ${new Date(p.agreement_accepted_at).toLocaleDateString("en-IN")} (${p.agreement_version || "-"})` : "Not accepted (older signup)")],
];
const APP_STATUSES = ["Submitted", "Under Review", "Documents Needed", "Approved", "Rejected", "Disbursed"];
const APPT_STATUSES = ["Booked", "Confirmed", "Completed", "Cancelled"];
const time12 = (s) => { const [h, m] = s.split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
const tenureText = (m) => (m % 12 === 0 ? `${m / 12} yr` : `${m} mo`);
const waLink = (phone, text) => `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`;

const MAX = { "Turnover": 20, "Existing debt": 15, "Banking": 15, "Profitability": 15, "Credit behaviour": 15, "Business vintage": 10, "Collateral": 10 };
const lakh = (v) => `Rs ${v} lakh`;
const COLLATERAL = { property: "Property", machinery: "Machinery", none: "None" };
const PURPOSE = { working_capital: "Working capital", machinery: "Machinery", new_project: "New project", expansion: "Expansion" };
const ANSWERS = [
  ["vintage_years", "Business running for", (v) => `${v} years`],
  ["turnover", "Annual turnover", lakh],
  ["existing_emi", "Monthly loan EMIs", lakh],
  ["avg_balance", "Average bank balance", lakh],
  ["net_profit", "Yearly net profit", lakh],
  ["cibil", "CIBIL score", (v) => v],
  ["gst_filed", "Files GST regularly", (v) => (v ? "Yes" : "No")],
  ["collateral", "Collateral", (v) => COLLATERAL[v] || v],
  ["purpose", "Funds needed for", (v) => PURPOSE[v] || v],
  ["funding_required", "Funding required", lakh],
];

// what a partner (DSA) typed in the lead form, shown in the lead drawer
const DSA_LEAD_FIELDS = [
  ["applicant_type", "Applicant type"], ["business_name", "Firm / company"], ["loan_product", "Loan product"],
  ["amount_lakh", "Loan amount", (v) => `Rs ${v} lakh`], ["turnover_lakh", "Annual turnover", (v) => `Rs ${v} lakh`],
  ["cibil", "CIBIL score"], ["existing_bank", "Existing bank"], ["city", "City"], ["state", "State"],
  ["documents", "Documents available", (v) => v.join(", ")], ["remarks", "Remarks"],
];
const hasVal = (v) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length);

async function api(path, token, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(typeof json.detail === "string" ? json.detail : "Something went wrong"); e.status = res.status; throw e; }
  return json;
}

function Login({ onLogin }) {
  const [f, setF] = useState({ email: "", password: "" });
  const [err, setErr] = useState("");
  const [show, setShow] = useState(false);
  async function submit(e) {
    e.preventDefault(); setErr("");
    try { const r = await api("/api/auth/login", null, { method: "POST", body: JSON.stringify(f) }); onLogin(r.token); }
    catch (x) { setErr(x.message); }
  }
  return (
    <div className="adm adm-loginpage">
      <form className="card adm-login" onSubmit={submit}>
        <div className="adm-brand dark"><span className="mark">PB</span>Paisa Business</div>
        <h2>Staff login</h2>
        <label>Email<input type="email" required autoFocus value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
        <label>Password
          <div className="pw">
            <input type={show ? "text" : "password"} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            <button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show}>
              {show ? (
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" /></svg>
              ) : (
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
              )}
            </button>
          </div>
        </label>
        <button className="btn" type="submit">Log in</button>
        {err && <p role="alert" className="err">{err}</p>}
        <a className="adm-site" href="/">Back to website</a>
      </form>
    </div>
  );
}

const dmy = (ymd) => ymd.split("-").reverse().join("/"); // 2026-12-03 -> 03/12/2026
const todayStr = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD in the browser's own timezone
const KIND_LABEL = { status: "Status", note: "Note", followup: "Follow-up", assign: "Assigned", disburse: "Disbursed", created: "Received" };

// History, follow-up reminder, note and assignment of one lead (inside the lead drawer)
function LeadWork({ lead, token, staff, onChanged }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [fuDate, setFuDate] = useState("");
  const [fuNote, setFuNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData(await api(`/api/leads/${lead.id}/timeline`, token)); setErr(""); }
    catch (e) { setErr(e.message); }
  }, [lead.id, token]);

  // loads again when the status changes, so the new history line shows up
  useEffect(() => { setData(null); load(); }, [load, lead.status]);

  async function act(fn) {
    setBusy(true); setErr("");
    try { await fn(); await load(); onChanged(); }
    catch (e) { setErr(e.message); }
    finally { setBusy(false); }
  }

  const post = (path, body) => api(path, token, { method: "POST", body: body ? JSON.stringify(body) : undefined });
  const addNote = () => { if (note.trim()) act(async () => { await post(`/api/leads/${lead.id}/note`, { text: note.trim() }); setNote(""); }); };
  const addFollowup = () => {
    if (!fuDate) { setErr("Choose the follow-up date"); return; }
    act(async () => { await post(`/api/leads/${lead.id}/followup`, { due_date: fuDate, note: fuNote.trim() }); setFuDate(""); setFuNote(""); });
  };
  const doneFollowup = (f) => act(() => post(`/api/leads/followups/${f.id}/done`));
  const assign = (v) => act(() => api(`/api/leads/${lead.id}/assign`, token, { method: "PUT", body: JSON.stringify({ staff_id: v ? Number(v) : null }) }));

  return (
    <div className="lw">
      {err && <p role="alert" className="err">{err}</p>}

      <h4>Assigned to</h4>
      <div className="lw-row">
        <select aria-label="Assigned to" disabled={busy || !data} value={data && data.assigned_to ? String(data.assigned_to.id) : ""} onChange={(e) => assign(e.target.value)}>
          <option value="">Not assigned</option>
          {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      <h4>Follow-up</h4>
      {data && data.followups.map((f) => (
        <div key={f.id} className={`lw-fu${f.overdue ? " over" : ""}`}>
          <div><b>{dmy(f.due_date)}{f.overdue ? " (overdue)" : ""}</b>{f.note && <small>{f.note}</small>}</div>
          <button type="button" className="btn sm ghost" disabled={busy} onClick={() => doneFollowup(f)}>Done</button>
        </div>
      ))}
      {data && !data.followups.length && <p className="adm-empty">No follow-up is set.</p>}
      <div className="lw-row">
        <input type="date" aria-label="Follow-up date" min={todayStr()} value={fuDate} onChange={(e) => setFuDate(e.target.value)} />
        <input placeholder="Note (optional)" aria-label="Follow-up note" maxLength={200} value={fuNote} onChange={(e) => setFuNote(e.target.value)} />
        <button type="button" className="btn sm" disabled={busy} onClick={addFollowup}>Set follow-up</button>
      </div>

      <h4>History and notes</h4>
      <textarea aria-label="New note" placeholder="Write a note about this lead" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="button" className="btn sm" disabled={busy || !note.trim()} onClick={addNote}>Add note</button>
      <ul className="lw-tl">
        {!data && <li>Loading...</li>}
        {data && data.events.map((e) => (
          <li key={`${e.kind}-${e.id}`} className={`k-${e.kind}`}>
            <b>{e.text}</b>
            <small>{KIND_LABEL[e.kind] || e.kind} &middot; {new Date(e.at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}{e.by ? ` · ${e.by}` : ""}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Detail({ lead, onClose, onStatus, token, staff, onChanged }) {
  const d = lead.details || {};
  const inp = d.inputs;
  const pd = d.dsa || {};
  const res = d.result;
  const score = res?.score ?? lead.score;
  const band = res?.band;
  const C = 2 * Math.PI * 52;
  const when = new Date(lead.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <>
      <div className="adm-ov" onClick={onClose} />
      <aside className="adm-drawer" role="dialog" aria-modal="true" aria-label={`Details for ${lead.name}`}>
        <div className="adm-dh">
          <div>
            <h3>{lead.name}</h3>
            <p>{lead.phone} &middot; {when}</p>
          </div>
          <button className="adm-x" onClick={onClose} aria-label="Close">&times;</button>
        </div>

        <div className="adm-actions">
          <a className="btn sm" href={`tel:${lead.phone}`}>Call</a>
          <a className="btn sm ghost" href={`https://wa.me/91${lead.phone}`} target="_blank" rel="noreferrer">WhatsApp</a>
          <label className="adm-stat">Status
            <select value={lead.status} onChange={(e) => onStatus(lead.id, e.target.value)}>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
        </div>

        <LeadWork lead={lead} token={token} staff={staff} onChanged={onChanged} />

        {lead.source !== "dsa" && (<div className="adm-score">
          <svg viewBox="0 0 120 120" className="adm-ring" role="img" aria-label={`Score ${score} out of 100`}>
            <circle cx="60" cy="60" r="52" className="ring-bg" />
            <circle cx="60" cy="60" r="52" className={`ring-fg ${band || "Low"}`} strokeDasharray={C} strokeDashoffset={C * (1 - score / 100)} transform="rotate(-90 60 60)" />
            <text x="60" y="62" textAnchor="middle" className="ring-num">{score}</text>
            <text x="60" y="80" textAnchor="middle" className="ring-sub">out of 100</text>
          </svg>
          <div>
            <span className={`pill ${lead.temperature}`}>{lead.temperature} lead</span>
            {band && <p className="adm-line">{band} profile</p>}
            {res?.approx_amount_lakh != null && <p className="adm-amt">Rs {res.approx_amount_lakh} lakh <small>approx. eligible</small></p>}
          </div>
        </div>)}

        {lead.source === "dsa" && (
          <>
            <h4>Submitted by partner</h4>
            <dl className="adm-dl">
              <div><dt>Partner</dt><dd>{lead.dsa_name || "-"}</dd></div>
            </dl>
            <h4>Lead details</h4>
            <dl className="adm-dl">
              {DSA_LEAD_FIELDS.map(([k, label, fmt]) => (
                hasVal(pd[k]) ? <div key={k}><dt>{label}</dt><dd>{fmt ? fmt(pd[k]) : pd[k]}</dd></div> : null
              ))}
            </dl>
          </>
        )}

        {lead.source !== "dsa" && !inp && !res && <p className="adm-empty">No saved answers were found for this lead.</p>}

        {inp && (
          <>
            <h4>Customer answers</h4>
            <dl className="adm-dl">
              {ANSWERS.map(([k, label, fmt]) => (
                inp[k] !== undefined && inp[k] !== null
                  ? <div key={k}><dt>{label}</dt><dd>{fmt(inp[k])}</dd></div>
                  : null
              ))}
            </dl>
          </>
        )}

        {res && (
          <>
            <h4>Matched products</h4>
            {res.products?.length
              ? <div className="chips">{res.products.map((p) => <span className="chip" key={p}>{p}</span>)}</div>
              : <p className="adm-empty">No product matched.</p>}

            <h4>Lenders that fit</h4>
            {res.banks?.length
              ? <div className="adm-banks">{res.banks.map((b) => <div className="bank" key={b.bank}><strong>{b.bank}</strong><span>{b.products.join(", ")}</span></div>)}</div>
              : <p className="adm-empty">No lender matched.</p>}

            {res.breakdown && (
              <>
                <h4>Score breakdown</h4>
                <div className="adm-bars">
                  {Object.entries(res.breakdown).map(([k, v]) => {
                    const max = MAX[k] || 20;
                    return (
                      <div className="adm-bar" key={k}>
                        <span>{k}</span>
                        <div className="track"><i style={{ width: `${Math.min(100, (v / max) * 100)}%` }} /></div>
                        <b>{v}/{max}</b>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </>
        )}
      </aside>
    </>
  );
}

// Partner KYC review: details, documents and the approve / reject buttons in one place.
function KycDrawer({ dsa, token, onClose, onAct }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true;
    api(`/api/dsa/${dsa.id}/kyc`, token)
      .then((r) => { if (live) setData(r); })
      .catch((e) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [dsa.id, token]);

  // The file needs the login token, so it is fetched here and opened as a blob in a new tab.
  const openDoc = (doc) => openUrl(`/api/dsa/documents/${doc.id}/file`);
  async function openUrl(url) {
    const w = window.open("", "_blank");
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error("Could not open this file");
      const url = URL.createObjectURL(await res.blob());
      if (w) w.location.href = url; else window.open(url, "_blank");
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    } catch (e) {
      if (w) w.close();
      setErr(e.message);
    }
  }

  const status = dsa.status;
  const p = data?.profile;

  return (
    <>
      <div className="adm-ov" onClick={onClose} />
      <aside className="adm-drawer" role="dialog" aria-modal="true" aria-label={`KYC of ${dsa.name}`}>
        <div className="adm-dh">
          <div>
            <h3>{dsa.name || "Partner"}</h3>
            <p>{dsa.email} &middot; {dsa.phone}</p>
          </div>
          <button className="adm-x" onClick={onClose} aria-label="Close">&times;</button>
        </div>

        <p className="adm-line">Status: {DSA_STATUS_LABEL[status] || status}</p>
        {status === "rejected" && data?.reject_reason && <p className="kyc-note">Rejected: {data.reject_reason}</p>}
        {err && <p role="alert" className="err">{err}</p>}
        {!data && !err && <p className="adm-empty">Loading...</p>}

        {data && !p && <p className="adm-empty">This partner did not submit KYC details (older signup).</p>}

        {p && (
          <>
            <h4>KYC details</h4>
            <dl className="adm-dl">
              {KYC_FIELDS.map(([k, label, fmt]) => <div key={k}><dt>{label}</dt><dd>{fmt ? fmt(p[k], p) : (p[k] || "-")}</dd></div>)}
            </dl>
          </>
        )}

        {data && data.agreement && (
          <>
            <h4>Signed agreement</h4>
            <dl className="adm-dl">
              <div><dt>Signed by</dt><dd>{data.agreement.signed_name}</dd></div>
              <div><dt>Signed on</dt><dd>{new Date(data.agreement.signed_at).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" })}</dd></div>
              <div><dt>Version</dt><dd>{data.agreement.version}</dd></div>
              <div><dt>Verified with code sent to</dt><dd>{data.agreement.email}</dd></div>
              <div><dt>IP address</dt><dd>{data.agreement.ip || "-"}</dd></div>
            </dl>
            <div className="kyc-docs">
              <div className="kyc-doc">
                <div><b>Signed copy</b><small>Opens as a page. Use Print, Save as PDF if you need a PDF.</small></div>
                <button type="button" className="btn sm ghost" onClick={() => openUrl(`/api/dsa/agreements/${data.agreement.id}/copy`)}>View</button>
              </div>
            </div>
          </>
        )}

        {data && data.documents.length > 0 && (
          <>
            <h4>Documents</h4>
            <div className="kyc-docs">
              {data.documents.map((d) => (
                <div className="kyc-doc" key={d.id}>
                  <div>
                    <b>{d.label}</b>
                    <small>{d.filename} &middot; {Math.max(1, Math.round(d.size / 1024))} KB</small>
                  </div>
                  <button type="button" className="btn sm ghost" onClick={() => openDoc(d)}>View</button>
                </div>
              ))}
            </div>
          </>
        )}
        {data && p && data.documents.length === 0 && <p className="adm-empty">No documents were uploaded.</p>}

        {(status === "pending" || status === "rejected") && (
          <div className="kyc-actions">
            <button type="button" className="btn" onClick={() => onAct("active")}>Approve</button>
            {status === "pending" && <button type="button" className="btn danger" onClick={() => onAct("rejected")}>Reject</button>}
          </div>
        )}
      </aside>
    </>
  );
}

export default function Admin() {
  const [token, setToken] = useState(() => sessionStorage.getItem("pb_token") || "");
  const [leads, setLeads] = useState([]);
  const [stats, setStats] = useState(null);
  const [filters, setFilters] = useState({ q: "", temperature: "", status: "" });
  const [err, setErr] = useState("");
  const [selId, setSelId] = useState(null);
  const [tab, setTab] = useState("leads");
  const [enqs, setEnqs] = useState([]);
  const [apps, setApps] = useState([]);
  const [appts, setAppts] = useState([]);
  const [docApp, setDocApp] = useState(null);
  const [dsas, setDsas] = useState(null); // null = not loaded yet
  const [dsaTab, setDsaTab] = useState("pending");
  const [dsaErr, setDsaErr] = useState("");
  const [kycFor, setKycFor] = useState(null); 
  // the partner whose KYC drawer is open
    const [staff, setStaff] = useState([]); // staff and admins, for the Assigned to list
  const [fu, setFu] = useState(""); // "" = all leads, "due" = only leads with a follow-up due today or earlier
  const [disburseFor, setDisburseFor] = useState(null); // partner lead being marked Disbursed (needs the amount)

  const logout = () => { sessionStorage.removeItem("pb_token"); setToken(""); setSelId(null); setKycFor(null); };
  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams(filters).toString();
      setLeads(await api(`/api/leads?${qs}`, token));
      setStats(await api("/api/stats", token));
      setEnqs(await api("/api/enquiries", token));
      setApps(await api("/api/applications", token));
      setAppts(await api("/api/appointments", token));
      setErr("");
    } catch (e) { if (e.status === 401) logout(); else setErr(e.message); }
  }, [token, filters]);

  useEffect(() => { if (token) load(); }, [token, load]);

  // new applications and appointments show up by themselves, every 20 seconds
  useEffect(() => {
    if (!token) return;
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [token, load]);

  const loadDsas = useCallback(async () => {
    try { setDsas(await api("/api/dsa", token)); setDsaErr(""); }
    catch (e) {
      if (e.status === 401) logout();
      else { setDsas([]); setDsaErr(e.status === 403 ? "Only an admin can manage partners." : e.message); }
    }
  }, [token]);

  useEffect(() => { if (token) loadDsas(); }, [token, loadDsas]);

  useEffect(() => {
    if (token) api("/api/leads/staff", token).then(setStaff).catch(() => setStaff([]));
  }, [token]);

  useEffect(() => {
    if (selId === null && !kycFor) return;
    const onKey = (e) => { if (e.key === "Escape") { setSelId(null); setKycFor(null); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selId, kycFor]);

  async function changeAppStatus(id, status) {
    const note = window.prompt("Note for the customer (optional). Press Cancel to keep the old status.", "");
    if (note === null) return;
    try { await api(`/api/applications/${id}`, token, { method: "PATCH", body: JSON.stringify({ status, note }) }); load(); }
    catch (e) { setErr(e.message); }
  }

  async function changeApptStatus(id, status) {
    try { await api(`/api/appointments/${id}`, token, { method: "PATCH", body: JSON.stringify({ status }) }); load(); }
    catch (e) { setErr(e.message); }
  }

  async function toggleEnq(id, done) {
    try { await api(`/api/enquiries/${id}`, token, { method: "PATCH", body: JSON.stringify({ done }) }); load(); }
    catch (e) { setErr(e.message); }
  }

  async function changeStatus(id, status) {
    const lead = leads.find((l) => l.id === id);
    // a partner lead needs the disbursed amount, so the commission can be created
    if (status === "Disbursed" && lead && lead.dsa_id && lead.status !== "Disbursed") { setDisburseFor(lead); return; }
    try { await api(`/api/leads/${id}`, token, { method: "PATCH", body: JSON.stringify({ status }) }); load(); }
    catch (e) { setErr(e.message); }
  }
  // Returns true when the status was changed. Rejecting asks for a reason, which is emailed to the partner.
  async function setDsaStatus(d, status, ask) {
    let reason = "";
    if (status === "rejected") {
      const r = window.prompt(`Why are you rejecting ${d.name}? This reason is emailed to the partner.`, "");
      if (r === null) return false;
      reason = r.trim();
      if (reason.length < 3) { setDsaErr("Please write a reason to reject a partner."); return false; }
    } else if (ask && !window.confirm(ask)) {
      return false;
    }
    try {
      await api(`/api/dsa/${d.id}`, token, { method: "PATCH", body: JSON.stringify({ status, reason }) });
      loadDsas();
      return true;
    } catch (e) { setDsaErr(e.message); return false; }
  }

  if (!token) return <Login onLogin={(t) => { sessionStorage.setItem("pb_token", t); setToken(t); }} />;

  const sel = leads.find((l) => l.id === selId);
  const newEnq = enqs.filter((e) => !e.done).length;
  const newApps = apps.filter((a) => a.status === "Submitted").length;
  const newAppts = appts.filter((a) => a.status === "Booked").length;
  const dsaList = dsas || [];
  const dsaCount = (s) => dsaList.filter((d) => d.status === s).length;
  const pendingDsas = dsaCount("pending");
  const shownDsas = dsaList.filter((d) => d.status === dsaTab);
  const dsaLabel = DSA_TABS.find((t) => t[0] === dsaTab)[1].toLowerCase();
  const today = todayStr();
  const isDue = (l) => !!l.next_followup && l.next_followup <= today;
  const dueCount = leads.filter(isDue).length;
  const shownLeads = leads.filter((l) => fu !== "due" || isDue(l));

  return (
    <div className="adm">
      <header className="adm-top">
        <div className="adm-in">
          <div className="adm-brand"><span className="mark">PB</span>Paisa Business <small>Admin</small></div>
          <button className="adm-out" onClick={logout}>Log out</button>
        </div>
      </header>

      <main className="adm-main">
        {stats && (
          <div className="adm-stats">
            <div className="tile"><h3>{stats.total}</h3><p>Total leads</p></div>
            {["Hot", "Warm", "Cold"].map((t) => <div className="tile" key={t}><h3>{stats.by_temperature[t] || 0}</h3><p>{t} leads</p></div>)}
            <div className="tile"><h3>{stats.by_status.Applied || 0}</h3><p>Applied</p></div>
            <div className="tile"><h3>{stats.by_status.Disbursed || 0}</h3><p>Disbursed</p></div>
            <div className="tile"><h3>{newApps}</h3><p>New applications</p></div>
            <div className="tile"><h3>{newAppts}</h3><p>New appointments</p></div>
            <div className="tile"><h3>{newEnq}</h3><p>New enquiries</p></div>
            <div className="tile"><h3>{dueCount}</h3><p>Follow-ups due</p></div>
            {dsas !== null && !dsaErr && <div className="tile"><h3>{pendingDsas}</h3><p>Pending partners</p></div>}
          </div>
        )}

        <div className="adm-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "leads"} className={tab === "leads" ? "on" : ""} onClick={() => setTab("leads")}>Leads</button>
          <button type="button" role="tab" aria-selected={tab === "apps"} className={tab === "apps" ? "on" : ""} onClick={() => setTab("apps")}>
            Applications{newApps > 0 && <span className="adm-dot">{newApps}</span>}
          </button>
          <button type="button" role="tab" aria-selected={tab === "appts"} className={tab === "appts" ? "on" : ""} onClick={() => setTab("appts")}>
            Appointments{newAppts > 0 && <span className="adm-dot">{newAppts}</span>}
          </button>
          <button type="button" role="tab" aria-selected={tab === "dsa"} className={tab === "dsa" ? "on" : ""} onClick={() => setTab("dsa")}>
            Partners (DSA){pendingDsas > 0 && <span className="adm-dot">{pendingDsas}</span>}
          </button>
                    <button type="button" role="tab" aria-selected={tab === "commission"} className={tab === "commission" ? "on" : ""} onClick={() => setTab("commission")}>Commissions</button>
          <button type="button" role="tab" aria-selected={tab === "enq"} className={tab === "enq" ? "on" : ""} onClick={() => setTab("enq")}>
            Enquiries{newEnq > 0 && <span className="adm-dot">{newEnq}</span>}
          </button>
        </div>

        {tab === "leads" && (<>
        <div className="filters">
          <input placeholder="Search name or phone" aria-label="Search" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
          <select aria-label="Temperature" value={filters.temperature} onChange={(e) => setFilters({ ...filters, temperature: e.target.value })}>
            <option value="">All scores</option><option>Hot</option><option>Warm</option><option>Cold</option>
          </select>
          <select aria-label="Status" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">All status</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select aria-label="Follow-up" value={fu} onChange={(e) => setFu(e.target.value)}>
            <option value="">All follow-ups</option><option value="due">Follow-up due or overdue</option>
          </select>
        </div>

        {err && <p role="alert" className="err">{err}</p>}

        <div className="adm-table">
          <table>
            <thead><tr><th>Date</th><th>Name</th><th>Phone</th><th>Source</th><th>Score</th><th>Lead</th><th>Assigned</th><th>Status</th></tr></thead>
            <tbody>
              {shownLeads.map((l) => (
                <tr key={l.id} className={`adm-row${l.id === selId ? " on" : ""}`} onClick={() => setSelId(l.id)}>
                  <td>{new Date(l.created_at).toLocaleDateString("en-IN")}</td>
                  <td><button className="adm-name" onClick={(e) => { e.stopPropagation(); setSelId(l.id); }}>{l.name}</button>{l.next_followup && <><br /><span className={`adm-fu${isDue(l) ? " over" : ""}`}>Follow-up {dmy(l.next_followup)}</span></>}</td>
                  <td>{l.phone}</td>
                  <td>{SOURCES[l.source] || "Website"}{l.source === "dsa" && l.dsa_name && <><br /><small>{l.dsa_name}</small></>}</td>
                  <td><b>{l.source === "dsa" ? "-" : l.score}</b></td>
                  <td><span className={`pill ${l.temperature}`}>{l.temperature === "Partner" ? "Partner lead" : l.temperature}</span></td>
                  <td>{l.assignee || "-"}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <select aria-label={`Status for ${l.name}`} value={l.status} onChange={(e) => changeStatus(l.id, e.target.value)}>
                      {STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
              {!shownLeads.length && <tr><td colSpan="8" className="adm-none">{leads.length ? "No lead has a follow-up due." : "No leads yet."}</td></tr>}
            </tbody>
          </table>
        </div>
        {leads.length > 0 && <p className="fine">Click any lead to see all of their answers.</p>}
        </>)}

        {tab === "apps" && (
          <>
            {err && <p role="alert" className="err">{err}</p>}
            <div className="adm-table" style={{ marginTop: 16 }}>
              <table>
                <thead><tr><th>Date</th><th>#</th><th>Customer</th><th>Phone</th><th>Email</th><th>Loan</th><th>Amount</th><th>Business</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {apps.map((a) => (
                    <tr key={a.id} className={a.status === "Submitted" ? "" : "adm-done"}>
                      <td>{new Date(a.created_at).toLocaleDateString("en-IN")}</td>
                      <td>{a.id}</td>
                      <td><b>{a.name}</b></td>
                      <td><a href={`tel:${a.phone}`}>{a.phone}</a></td>
                      <td>{a.email}</td>
                      <td>{a.loan_type}<br /><small>{tenureText(a.tenure_months)}</small></td>
                      <td>Rs {a.amount} lakh</td>
                      <td>
                        {a.business_name}{a.business_type ? ` (${a.business_type})` : ""}{a.city ? `, ${a.city}` : ""}
                        {a.purpose && <><br /><small>{a.purpose}</small></>}
                      </td>
                      <td>
                        <select aria-label={`Status for application ${a.id}`} value={a.status} onChange={(e) => changeAppStatus(a.id, e.target.value)}>
                          {APP_STATUSES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </td>
                      <td>
                        <div className="adm-acts">
                          <button type="button" className="btn sm ghost" onClick={() => setDocApp(a)}>View documents</button>
                          <a className="btn sm ghost" href={waLink(a.phone, `Hello ${a.name}, this is Paisa Business about your application #${a.id} (${a.loan_type}). Current status: ${a.status}.`)} target="_blank" rel="noreferrer">WhatsApp</a>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!apps.length && <tr><td colSpan="10" className="adm-none">No applications yet.</td></tr>}
                </tbody>
              </table>
            </div>
            {apps.length > 0 && <p className="fine">When you change a status, the customer sees it in "My applications" along with your note.</p>}
          </>
        )}

        {tab === "appts" && (
          <>
            {err && <p role="alert" className="err">{err}</p>}
            <div className="adm-table" style={{ marginTop: 16 }}>
              <table>
                <thead><tr><th>Date</th><th>Time</th><th>Customer</th><th>Phone</th><th>Email</th><th>Purpose</th><th>Status</th><th>Contact</th></tr></thead>
                <tbody>
                  {appts.map((a) => (
                    <tr key={a.id} className={a.status === "Booked" ? "" : "adm-done"}>
                      <td>{new Date(`${a.appt_date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}</td>
                      <td><b>{time12(a.slot)}</b></td>
                      <td><b>{a.name}</b></td>
                      <td><a href={`tel:${a.phone}`}>{a.phone}</a></td>
                      <td>{a.email}</td>
                      <td>{a.purpose}{a.note && <><br /><small>{a.note}</small></>}</td>
                      <td>
                        <select aria-label={`Status for appointment ${a.id}`} value={a.status} onChange={(e) => changeApptStatus(a.id, e.target.value)}>
                          {APPT_STATUSES.map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </td>
                      <td>
                        <a className="btn sm ghost" href={waLink(a.phone, `Hello ${a.name}, this is Paisa Business. Your call is scheduled for ${a.appt_date} at ${time12(a.slot)}.`)} target="_blank" rel="noreferrer">WhatsApp</a>
                      </td>
                    </tr>
                  ))}
                  {!appts.length && <tr><td colSpan="8" className="adm-none">No appointments yet.</td></tr>}
                </tbody>
              </table>
            </div>
            {appts.length > 0 && <p className="fine">After you call the customer, set the status to "Completed". A cancelled appointment frees up its slot.</p>}
          </>
        )}

        {tab === "dsa" && (
          <>
            <div className="adm-sub" role="group" aria-label="Partner status">
              {DSA_TABS.map(([k, label]) => (
                <button key={k} type="button" aria-pressed={dsaTab === k} className={dsaTab === k ? "on" : ""} onClick={() => setDsaTab(k)}>{label}<b>{dsaCount(k)}</b></button>
              ))}
            </div>
            {dsaErr && <p role="alert" className="err">{dsaErr}</p>}
            <div className="adm-table">
              <table>
                <thead><tr><th>Applied</th><th>Name</th><th>Firm</th><th>Email</th><th>Phone</th><th>Leads</th><th>Action</th></tr></thead>
                <tbody>
                  {shownDsas.map((d) => (
                    <tr key={d.id}>
                      <td>{new Date(d.created_at).toLocaleDateString("en-IN")}</td>
                      <td><b>{d.name || "-"}</b></td>
                      <td>{d.firm_name || "-"}{(d.city || d.category) && <><br /><small>{[d.city, d.category].filter(Boolean).join(" · ")}</small></>}</td>
                      <td>{d.email}</td>
                      <td><a href={`tel:${d.phone}`}>{d.phone}</a></td>
                      <td>{d.leads}</td>
                      <td>
                        <div className="adm-acts">
                          <button type="button" className="btn sm ghost" onClick={() => setKycFor(d)}>View KYC</button>
                          {d.status === "pending" && (<>
                            <button type="button" className="btn sm" onClick={() => setDsaStatus(d, "active")}>Approve</button>
                            <button type="button" className="btn sm danger" onClick={() => setDsaStatus(d, "rejected")}>Reject</button>
                          </>)}
                          {d.status === "active" && <button type="button" className="btn sm danger" onClick={() => setDsaStatus(d, "blocked", `Block ${d.name}? They will be logged out.`)}>Block</button>}
                          {d.status === "rejected" && <button type="button" className="btn sm" onClick={() => setDsaStatus(d, "active")}>Approve</button>}
                          {d.status === "blocked" && <button type="button" className="btn sm ghost" onClick={() => setDsaStatus(d, "active")}>Unblock</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!shownDsas.length && <tr><td colSpan="7" className="adm-none">{dsas === null ? "Loading..." : `No ${dsaLabel} partners.`}</td></tr>}
                </tbody>
              </table>
            </div>
            {pendingDsas > 0 && dsaTab === "pending" && <p className="fine">Open "View KYC" to check the documents. When you approve a partner, they get an email and their portal opens.</p>}
          </>
        )}
        {tab === "commission" && <Commissions token={token} />}
        {tab === "enq" && (
          <>
            {err && <p role="alert" className="err">{err}</p>}
            <div className="adm-table" style={{ marginTop: 16 }}>
              <table>
                <thead><tr><th>Date</th><th>Name</th><th>Phone</th><th>Interested in</th><th>Message</th><th>Done</th></tr></thead>
                <tbody>
                  {enqs.map((e) => (
                    <tr key={e.id} className={e.done ? "adm-done" : ""}>
                      <td>{new Date(e.created_at).toLocaleDateString("en-IN")}</td>
                      <td><b>{e.name}</b></td>
                      <td><a href={`tel:${e.phone}`}>{e.phone}</a></td>
                      <td>{KINDS[e.kind] || e.kind}</td>
                      <td className="adm-msg">{e.message || "-"}</td>
                      <td><input type="checkbox" className="adm-chk" checked={e.done} onChange={() => toggleEnq(e.id, !e.done)} aria-label={`Mark enquiry from ${e.name} as done`} /></td>
                    </tr>
                  ))}
                  {!enqs.length && <tr><td colSpan="6" className="adm-none">No enquiries yet.</td></tr>}
                </tbody>
              </table>
            </div>
            {enqs.length > 0 && <p className="fine">After you call the person, tick "Done".</p>}
          </>
        )}
      </main>

      {docApp && (
        <>
          <div className="adm-ov" onClick={() => setDocApp(null)} />
          <aside className="adm-drawer" role="dialog" aria-modal="true" aria-label="Application documents">
            <div className="adm-dh">
              <div>
                <h3>Documents</h3>
                <p>#{docApp.id} &middot; {docApp.name} &middot; {docApp.loan_type}</p>
              </div>
              <button className="adm-x" onClick={() => setDocApp(null)} aria-label="Close">&times;</button>
            </div>
            <Documents appId={docApp.id} token={token} mode="admin" />
          </aside>
        </>
      )}

      {kycFor && (
        <KycDrawer
          dsa={kycFor}
          token={token}
          onClose={() => setKycFor(null)}
          onAct={async (status) => { if (await setDsaStatus(kycFor, status)) setKycFor(null); }}
        />
      )}

          {sel && <Detail lead={sel} onClose={() => setSelId(null)} onStatus={changeStatus} token={token} staff={staff} onChanged={load} />}

      {disburseFor && (
        <DisburseModal lead={disburseFor} token={token} onClose={() => setDisburseFor(null)} onDone={() => { setDisburseFor(null); load(); }} />
      )}
    </div>
  );
}