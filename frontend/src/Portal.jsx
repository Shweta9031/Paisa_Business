import { useEffect, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, clearSession, getSession, portalFor, saveSession } from "./api.js";
import Appointments from "./Appointments.jsx";
import Checker from "./Checker.jsx";
import Dashboard from "./Dashboard.jsx";
import Emi from "./Emi.jsx";
import LoanApply, { DocumentsTab, MyApplications } from "./LoanApply.jsx";
import LoanProducts from "./LoanProducts.jsx";
import { WhatsAppFloat } from "./WhatsAppButton.jsx";
import "./customer.css";


// Loads the logged-in user and keeps the cached copy fresh, so a DSA sees "approved" as soon as admin approves.
function useMe() {
  const nav = useNavigate();
  const session = getSession();
  const [user, setUser] = useState(session ? session.user : null);

  const refresh = () => {
    if (!session) return;
    api("/api/auth/me", { token: session.token })
      .then((u) => { setUser(u); saveSession(session.token, u); })
      .catch((e) => { if (e.status === 401) { clearSession(); nav("/login", { replace: true }); } });
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { refresh(); }, []);

  const logout = () => { clearSession(); nav("/", { replace: true }); };
  return { session, user, logout, refresh };
}

function Shell({ title, onLogout, children }) {
  useEffect(() => { document.title = `${title} | Paisa Business`; }, [title]);
  return (
    <div className="adm">
      <header className="adm-top">
        <div className="adm-in">
          <Link className="adm-brand" to="/" style={{ color: "#fff", textDecoration: "none" }}><span className="mark">PB</span>Paisa Business</Link>
          <button className="adm-out" onClick={onLogout}>Log out</button>
        </div>
      </header>
      <main className="adm-main">{children}</main>
    </div>
  );
}

const I = (d) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

const TABS = [
  ["home", "Dashboard", I(<><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>)],
  ["apply", "Apply for loan", I(<><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /><path d="M12 12v6M9 15h6" /></>)],
  ["apps", "My applications", I(<><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" /></>)],
  ["docs", "Documents", I(<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />)],
  ["book", "Book appointment", I(<><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>)],
  ["check", "Check eligibility", I(<><path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z" /><path d="M9 12l2 2 4-4" /></>)],
  ["emi", "EMI calculator", I(<><rect x="5" y="2" width="14" height="20" rx="2" /><path d="M8 6h8M8 11h2M14 11h2M8 15h2M14 15h2M8 19h2M14 19h2" /></>)],
  ["loans", "Loan products", I(<><path d="M12 2v20" /><path d="M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" /></>)],
];

export function Customer() {
  const { session, user, logout } = useMe();
  const [tab, setTab] = useState("home");
  const [open, setOpen] = useState(false);

  const current = TABS.find((t) => t[0] === tab);
  useEffect(() => { if (current) document.title = `${current[1]} | Paisa Business`; }, [current]);

  if (!session || !user) return <Navigate to="/login" replace />;
  if (user.role !== "customer") return <Navigate to={portalFor(user.role)} replace />;

  const go = (key) => { setTab(key); setOpen(false); window.scrollTo(0, 0); };

  return (
    <div className={`adm cp${open ? " open" : ""}`}>
      <aside className="cp-side" aria-label="Customer portal">
        <Link className="cp-brand" to="/">
          <span className="mark">PB</span>
          <span><b>Paisa Business</b><small>CUSTOMER AREA</small></span>
        </Link>
        <div className="cp-label">MAIN MENU</div>
        <nav className="cp-nav">
          {TABS.map(([key, label, icon]) => (
            <button key={key} type="button" className={tab === key ? "on" : ""} aria-current={tab === key ? "page" : undefined} onClick={() => go(key)}>
              {icon}{label}
            </button>
          ))}
        </nav>
        <div className="cp-user">
          <b>{user.name}</b>
          <span>{user.email}</span>
          <button type="button" onClick={logout}>Log out</button>
        </div>
      </aside>
      <div className="cp-ov" onClick={() => setOpen(false)} />

      <div className="cp-body">

        <div className="cp-top">
          <button type="button" className="cp-burger" onClick={() => setOpen(true)} aria-label="Open menu">
            {I(<path d="M3 6h18M3 12h18M3 18h18" />)}
          </button>
          <h1>{current ? current[1] : ""}</h1>
        </div>
        <main className="cp-content">
          {tab === "home" && <Dashboard user={user} go={go} />}
          {tab === "apply" && <LoanApply user={user} onDone={() => go("docs")} />}
          {tab === "apps" && <MyApplications onApply={() => go("apply")} />}
          {tab === "docs" && <DocumentsTab onApply={() => go("apply")} />}
          {tab === "book" && <Appointments user={user} />}
          {tab === "check" && <Checker />}
          {tab === "emi" && <Emi />}
          {tab === "loans" && <LoanProducts onCheck={() => go("check")} />}
        </main>
      </div>

      <WhatsAppFloat user={user} />
    </div>
  );
}

export function Dsa() {
  const { session, user, logout, refresh } = useMe();
  const pending = user?.status === "pending";

  // while waiting for approval, check again every 20 seconds so the portal opens by itself
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(refresh, 20000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);

  if (!session || !user) return <Navigate to="/login" replace />;
  if (user.role !== "dsa") return <Navigate to={portalFor(user.role)} replace />;

  let body;
  if (user.status === "pending") {
    body = (
      <div className="card cdone" role="status">
        <span className="cdone-tick" aria-hidden="true">…</span>
        <h2>Your account is under review</h2>
        <p>Thank you, {user.name}. We will email you at {user.email} as soon as it is approved.</p>
        <p className="fine">Until then, the partner portal stays locked.</p>
      </div>
    );
  } else if (user.status === "active") {
    body = (
      <div className="card">
        <h2>Welcome, {user.name}</h2>
        <p className="lead">Your partner account is approved. Lead submission, your referral link and commission will appear here soon.</p>
      </div>
    );
  } else {
    body = (
      <div className="card cdone">
        <h2>{user.status === "rejected" ? "Your request was not approved" : "This account is not active"}</h2>
        <p>Please contact us to know more.</p>
        <Link className="btn" to="/contact">Contact us</Link>
      </div>
    );
  }

  return <Shell title="Partner portal" onLogout={logout}>{body}</Shell>;
}