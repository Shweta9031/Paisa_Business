import { useCallback, useEffect, useState } from "react";

const STATUSES = ["New", "Applied", "Contacted", "Documents", "Login", "Sanctioned", "Disbursed", "Rejected"];
const KINDS = { loan: "Business loan", partner: "Partner (DSA)", other: "Something else" };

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

function Detail({ lead, onClose, onStatus }) {
  const d = lead.details || {};
  const inp = d.inputs;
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

        <div className="adm-score">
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
        </div>

        {!inp && !res && <p className="adm-empty">Is lead ke saath saved jawab nahi mile.</p>}

        {inp && (
          <>
            <h4>Customer ke jawab</h4>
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
              : <p className="adm-empty">Koi product match nahi hua.</p>}

            <h4>Lenders that fit</h4>
            {res.banks?.length
              ? <div className="adm-banks">{res.banks.map((b) => <div className="bank" key={b.bank}><strong>{b.bank}</strong><span>{b.products.join(", ")}</span></div>)}</div>
              : <p className="adm-empty">Koi lender match nahi hua.</p>}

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

export default function Admin() {
  const [token, setToken] = useState(() => sessionStorage.getItem("pb_token") || "");
  const [leads, setLeads] = useState([]);
  const [stats, setStats] = useState(null);
  const [filters, setFilters] = useState({ q: "", temperature: "", status: "" });
  const [err, setErr] = useState("");
  const [selId, setSelId] = useState(null);
  const [tab, setTab] = useState("leads");
  const [enqs, setEnqs] = useState([]);

  const logout = () => { sessionStorage.removeItem("pb_token"); setToken(""); setSelId(null); };
  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams(filters).toString();
      setLeads(await api(`/api/leads?${qs}`, token));
      setStats(await api("/api/stats", token));
      setEnqs(await api("/api/enquiries", token));
      setErr("");
    } catch (e) { if (e.status === 401) logout(); else setErr(e.message); }
  }, [token, filters]);

  useEffect(() => { if (token) load(); }, [token, load]);

  useEffect(() => {
    if (selId === null) return;
    const onKey = (e) => { if (e.key === "Escape") setSelId(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selId]);

  async function toggleEnq(id, done) {
    try { await api(`/api/enquiries/${id}`, token, { method: "PATCH", body: JSON.stringify({ done }) }); load(); }
    catch (e) { setErr(e.message); }
  }

  async function changeStatus(id, status) {
    try { await api(`/api/leads/${id}`, token, { method: "PATCH", body: JSON.stringify({ status }) }); load(); }
    catch (e) { setErr(e.message); }
  }

  if (!token) return <Login onLogin={(t) => { sessionStorage.setItem("pb_token", t); setToken(t); }} />;

  const sel = leads.find((l) => l.id === selId);
  const newEnq = enqs.filter((e) => !e.done).length;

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
            <div className="tile"><h3>{newEnq}</h3><p>New enquiries</p></div>
          </div>
        )}

        <div className="adm-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "leads"} className={tab === "leads" ? "on" : ""} onClick={() => setTab("leads")}>Leads</button>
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
        </div>

        {err && <p role="alert" className="err">{err}</p>}

        <div className="adm-table">
          <table>
            <thead><tr><th>Date</th><th>Name</th><th>Phone</th><th>Score</th><th>Lead</th><th>Status</th></tr></thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id} className={`adm-row${l.id === selId ? " on" : ""}`} onClick={() => setSelId(l.id)}>
                  <td>{new Date(l.created_at).toLocaleDateString("en-IN")}</td>
                  <td><button className="adm-name" onClick={(e) => { e.stopPropagation(); setSelId(l.id); }}>{l.name}</button></td>
                  <td>{l.phone}</td>
                  <td><b>{l.score}</b></td>
                  <td><span className={`pill ${l.temperature}`}>{l.temperature}</span></td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <select aria-label={`Status for ${l.name}`} value={l.status} onChange={(e) => changeStatus(l.id, e.target.value)}>
                      {STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
              {!leads.length && <tr><td colSpan="6" className="adm-none">No leads yet.</td></tr>}
            </tbody>
          </table>
        </div>
        {leads.length > 0 && <p className="fine">Kisi bhi lead par click karo, uske saare jawab khul jayenge.</p>}
        </>)}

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
            {enqs.length > 0 && <p className="fine">Call karne ke baad "Done" par tick laga do.</p>}
          </>
        )}
      </main>

      {sel && <Detail lead={sel} onClose={() => setSelId(null)} onStatus={changeStatus} />}
    </div>
  );
}