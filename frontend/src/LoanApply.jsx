import { useEffect, useState } from "react";
import { api, getSession } from "./api.js";
import DocWizard from "./DocWizard.jsx";
import Timeline from "./Timeline.jsx";

const TYPES = ["Business Loan", "CC / OD", "LAP / LRD", "Machinery Finance", "Project Funding"];
const BUSINESS_TYPES = ["Proprietorship", "Partnership", "Private Limited", "LLP", "Other"];
const TENURES = [[12, "1 year"], [24, "2 years"], [36, "3 years"], [48, "4 years"], [60, "5 years"], [84, "7 years"], [120, "10 years"], [180, "15 years"]];

const tenureLabel = (m) => (TENURES.find(([v]) => v === m) || [m, `${m} months`])[1];
const dateOf = (iso) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default function LoanApply({ user, onDone }) {
  const empty = {
    loan_type: "", amount: "", tenure_months: "36", purpose: "",
    business_name: "", business_type: "", city: "",
    name: user?.name || "", phone: user?.phone || "",
  };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const valid = f.loan_type && Number(f.amount) > 0 && Number(f.amount) <= 500 && f.business_name.trim() && f.name.trim() && f.phone.length === 10;

  async function submit(e) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const s = getSession();
      const a = await api("/api/portal/applications", {
        method: "POST",
        token: s?.token,
        body: { ...f, amount: Number(f.amount), tenure_months: Number(f.tenure_months) },
      });
      setDone(a);
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="card cdone" role="status">
        <span className="cdone-tick" aria-hidden="true">✓</span>
        <h3>Application submitted</h3>
        <p>Your application number is <b>#{done.id}</b> for {done.loan_type}, Rs {done.amount} lakh. Our team will review it and call you on {done.phone}.</p>
        <div className="cta" style={{ marginTop: 0 }}>
          <button type="button" className="btn" onClick={onDone}>Upload documents</button>
          <button type="button" className="btn ghost" onClick={() => { setDone(null); setF(empty); }}>Apply for another loan</button>
        </div>
      </div>
    );
  }

  return (
    <form className="card cform" onSubmit={submit}>
      <h3>Apply for a loan</h3>
      <p>Fill in the details below. Our team will review your application and contact you.</p>

      <label>Loan type
        <select required value={f.loan_type} onChange={set("loan_type")}>
          <option value="">Select a loan type</option>
          {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>

      <label>Loan amount needed (in lakh, maximum 500)
        <input required type="number" min="0.1" max="500" step="any" value={f.amount} onChange={set("amount")} />
      </label>

      <label>Repayment period
        <select value={f.tenure_months} onChange={set("tenure_months")}>
          {TENURES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>

      <label>Business name
        <input required maxLength={200} value={f.business_name} onChange={set("business_name")} />
      </label>

      <label>Type of business
        <select value={f.business_type} onChange={set("business_type")}>
          <option value="">Select</option>
          {BUSINESS_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>

      <label>City
        <input maxLength={100} value={f.city} onChange={set("city")} />
      </label>

      <label>What will you use the loan for? <span className="cform-opt">(optional)</span>
        <textarea maxLength={500} value={f.purpose} onChange={set("purpose")} />
      </label>

      <label>Your name
        <input required maxLength={200} value={f.name} onChange={set("name")} />
      </label>

      <label>Mobile number
        <input required type="tel" inputMode="numeric" maxLength={10} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })} />
      </label>

      <button className="btn" type="submit" disabled={busy || !valid}>{busy ? "Submitting..." : "Submit application"}</button>
      {err && <p role="alert" className="err">{err}</p>}
      <p className="fine">Submitting an application is not a loan approval. Final approval and terms are decided by the lender.</p>
    </form>
  );
}

export function MyApplications({ onApply }) {
  const [openId, setOpenId] = useState(null);
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const s = getSession();
    api("/api/portal/applications", { token: s?.token })
      .then(setList)
      .catch((e) => setErr(e.message));
  }, []);

  if (err) return <div className="card"><p role="alert" className="err">{err}</p></div>;
  if (!list) return <div className="card"><p>Loading...</p></div>;
  if (!list.length) {
    return (
      <div className="card">
        <h3>No applications yet</h3>
        <p>When you apply for a loan, it will show up here with its status.</p>
        <button type="button" className="btn" onClick={onApply}>Apply for a loan</button>
      </div>
    );
  }

  return (
    <div>
      <h3>My applications</h3>
      {list.map((a) => (
        <div className="card" key={a.id} style={{ marginBottom: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <h4 style={{ margin: 0 }}>#{a.id} · {a.loan_type}</h4>
            <span className="chip">{a.status}</span>
          </div>
          <p>Rs {a.amount} lakh for {tenureLabel(a.tenure_months)} · {a.business_name}</p>
          <p className="fine">Applied on {dateOf(a.created_at)}</p>
          <Timeline appId={a.id} token={getSession()?.token} />
          {a.status === "Documents Needed" && <p role="status" className="err">Our team needs more documents from you. Please upload them below.</p>}
          <button type="button" className="btn sm ghost" onClick={() => setOpenId(openId === a.id ? null : a.id)}>
            {openId === a.id ? "Hide documents" : "Documents"}
          </button>
          {openId === a.id && (
            <div style={{ marginTop: 14 }}>
              <DocWizard appId={a.id} loanType={a.loan_type} token={getSession()?.token} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function DocumentsTab({ onApply }) {
  const [list, setList] = useState(null);
  const [err, setErr] = useState("");
  const [appId, setAppId] = useState("");

  useEffect(() => {
    const s = getSession();
    api("/api/portal/applications", { token: s?.token })
      .then((r) => { setList(r); if (r.length) setAppId(String(r[0].id)); })
      .catch((e) => setErr(e.message));
  }, []);

  if (err) return <div className="card"><p role="alert" className="err">{err}</p></div>;
  if (!list) return <div className="card"><p>Loading...</p></div>;
  if (!list.length) {
    return (
      <div className="card">
        <h3>Documents</h3>
        <p>Documents are uploaded against a loan application. Apply for a loan first, then come back here to upload your documents.</p>
        <button type="button" className="btn" onClick={onApply}>Apply for a loan</button>
      </div>
    );
  }

  const current = list.find((a) => String(a.id) === appId);
  return (
    <div className="card">
      <h3>Upload documents</h3>
      <p>Choose the application these documents belong to.</p>
      <label>Application
        <select value={appId} onChange={(e) => setAppId(e.target.value)}>
          {list.map((a) => <option key={a.id} value={a.id}>#{a.id} · {a.loan_type} · Rs {a.amount} lakh · {a.status}</option>)}
        </select>
      </label>
      {current?.status === "Documents Needed" && <p role="status" className="err">Our team needs more documents from you for this application.</p>}
      <div style={{ marginTop: 16 }}>
        <DocWizard key={appId} appId={Number(appId)} loanType={current?.loan_type} token={getSession()?.token} />
      </div>
    </div>
  );
}