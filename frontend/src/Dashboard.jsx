import { useEffect, useState } from "react";
import { api, getSession } from "./api.js";
import { waLink, waReady } from "./WhatsAppButton.jsx";

const STEPS = ["Submitted", "Under Review", "Documents Needed", "Approved", "Disbursed"];
const pad = (n) => String(n).padStart(2, "0");
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const time12 = (s) => { const [h, m] = s.split(":").map(Number); return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`; };
const prettyDate = (s) => new Date(`${s}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const shortDate = (s) => new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const tenureText = (m) => (m % 12 === 0 ? `${m / 12} yr` : `${m} mo`);
const countDocs = (r) => (Array.isArray(r) ? r.length : r?.documents?.length ?? 0);

export default function Dashboard({ user, go }) {
  const token = getSession()?.token;
  const [apps, setApps] = useState(null);
  const [appts, setAppts] = useState(null);
  const [elig, setElig] = useState(undefined); // undefined = loading, null = none yet
  const [docCount, setDocCount] = useState(null);

  useEffect(() => {
    api("/api/portal/applications", { token })
      .then(async (list) => {
        setApps(list);
        try {
          const counts = await Promise.all(
            list.slice(0, 10).map((a) => api(`/api/portal/applications/${a.id}/documents`, { token }).then(countDocs).catch(() => 0))
          );
          setDocCount(counts.reduce((x, y) => x + y, 0));
        } catch { setDocCount(0); }
      })
      .catch(() => setApps([]));
    api("/api/portal/appointments", { token }).then(setAppts).catch(() => setAppts([]));
    api("/api/portal/eligibility/latest", { token }).then(setElig).catch(() => setElig(null));
  }, [token]);

  const today = todayIso();
  const upcoming = (appts || [])
    .filter((a) => (a.status === "Booked" || a.status === "Confirmed") && a.appt_date >= today)
    .sort((a, b) => (a.appt_date + a.slot).localeCompare(b.appt_date + b.slot));
  const latest = apps && apps[0];
  const stepIdx = latest ? STEPS.indexOf(latest.status) : -1;

  return (
    <>
      <div className="db-hello">
        <h2>Hello, {user.name}</h2>
        <p>Here is a quick summary of your account.</p>
      </div>

      <div className="db-tiles">
        <div className="db-tile"><small>Applications</small><h3>{apps ? apps.length : "-"}</h3><p>Total submitted</p></div>
        <div className="db-tile"><small>Documents</small><h3>{docCount ?? "-"}</h3><p>Files uploaded</p></div>
        <div className="db-tile"><small>Appointments</small><h3>{appts ? upcoming.length : "-"}</h3><p>Upcoming calls</p></div>
        <div className="db-tile"><small>Eligibility score</small><h3>{elig === undefined ? "-" : elig ? elig.score : "NA"}</h3><p>{elig ? `${elig.temperature} profile` : "Not checked yet"}</p></div>
      </div>

      <div className="db-grid">
        <div className="db-card">
          <h3>Latest application</h3>
          {apps === null && <p className="muted">Loading...</p>}
          {apps && !latest && (
            <>
              <p className="muted">You have not applied for a loan yet.</p>
              <button type="button" className="btn" onClick={() => go("apply")}>Apply for loan</button>
            </>
          )}
          {latest && (
            <>
              <p className="muted">
                #{latest.id} &middot; {latest.loan_type} &middot; Rs {latest.amount} lakh &middot; {tenureText(latest.tenure_months)} &middot; {shortDate(latest.created_at)}
              </p>
              {latest.status === "Rejected" ? (
                <div className="db-rejected">This application was not approved. Please contact us for details.</div>
              ) : (
                <div className="db-steps" aria-label={`Status: ${latest.status}`}>
                  {STEPS.map((s, i) => (
                    <div key={s} className={`db-step${i <= stepIdx ? " done" : ""}${i === stepIdx ? " now" : ""}`}>
                      <i>{i < stepIdx ? "\u2713" : i + 1}</i>{s}
                    </div>
                  ))}
                </div>
              )}
              <div className="db-actions" style={{ marginTop: 14 }}>
                                {waReady && (
                  <a className="btn sm ghost" href={waLink(`Hello Paisa Business, I am ${user.name}. I have a question about my application #${latest.id} (${latest.loan_type}).`)} target="_blank" rel="noreferrer">Ask on WhatsApp</a>
                )}
                <button type="button" className="btn sm" onClick={() => go("docs")}>Upload documents</button>
                <button type="button" className="btn sm ghost" onClick={() => go("apps")}>View all applications</button>
              </div>
            </>
          )}
        </div>

        <div className="db-card">
          <h3>Next appointment</h3>
          {appts === null && <p className="muted">Loading...</p>}
          {appts && upcoming.length === 0 && (
            <>
              <p className="muted">No upcoming appointment.</p>
              <button type="button" className="btn sm" onClick={() => go("book")}>Book appointment</button>
            </>
          )}
          {upcoming[0] && (
            <>
              <div className="db-score" style={{ fontSize: 28 }}>{time12(upcoming[0].slot)}</div>
              <p className="muted" style={{ marginTop: 6 }}>{prettyDate(upcoming[0].appt_date)}<br />{upcoming[0].purpose} &middot; <span className="db-badge">{upcoming[0].status}</span></p>
              <button type="button" className="btn sm ghost" onClick={() => go("book")}>Manage</button>
            </>
          )}
        </div>
      </div>

      <div className="db-grid">
        <div className="db-card">
          <h3>Recent applications</h3>
          {apps && apps.length === 0 && <p className="muted">Nothing here yet.</p>}
          {apps && apps.length > 0 && (
            <table className="db-list">
              <thead><tr><th>#</th><th>Loan</th><th>Amount</th><th>Date</th><th>Status</th></tr></thead>
              <tbody>
                {apps.slice(0, 3).map((a) => (
                  <tr key={a.id}>
                    <td>{a.id}</td><td>{a.loan_type}</td><td>Rs {a.amount} lakh</td><td>{shortDate(a.created_at)}</td>
                    <td><span className="db-badge">{a.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="db-card">
          <h3>Eligibility</h3>
          {elig === undefined && <p className="muted">Loading...</p>}
          {elig === null && (
            <>
              <p className="muted">Check how much loan you can get.</p>
              <button type="button" className="btn sm" onClick={() => go("check")}>Check eligibility</button>
            </>
          )}
          {elig && (
            <>
              <div className="db-score">{elig.score}<small> / 100</small></div>
              <p className="muted" style={{ marginTop: 8 }}>
                {elig.band ? `${elig.band} profile` : `${elig.temperature} profile`}
                {elig.approx_amount_lakh != null && <><br />About Rs {elig.approx_amount_lakh} lakh eligible</>}
              </p>
              <button type="button" className="btn sm ghost" onClick={() => go("check")}>Check again</button>
            </>
          )}
        </div>
      </div>

      <div className="db-card">
        <h3>Quick actions</h3>
        <div className="db-actions">
          <button type="button" className="btn" onClick={() => go("apply")}>Apply for loan</button>
          <button type="button" className="btn ghost" onClick={() => go("docs")}>Upload documents</button>
          <button type="button" className="btn ghost" onClick={() => go("book")}>Book appointment</button>
          <button type="button" className="btn ghost" onClick={() => go("emi")}>EMI calculator</button>
        </div>
      </div>
    </>
  );
}