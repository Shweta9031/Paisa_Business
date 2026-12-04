import { useState } from "react";
import { api, getSession } from "./api.js";

const STEPS = [
  { key: "vintage_years", q: "How many years has your business been running?", hint: "Count from the year you started operating. An approximate number is fine. Enter 0 if it is less than a year.", type: "number", unit: "years" },
  { key: "turnover", q: "What is your annual turnover?", hint: "Your total yearly sales, as per your ITR or GST returns. Example: for Rs 50 lakh, enter 50.", type: "number", unit: "lakh" },
  { key: "existing_emi", q: "What do you pay in loan EMIs each month?", hint: "Add up the monthly EMIs of all your running loans. Example: Rs 25,000 is 0.25 lakh. Enter 0 if you have no loan.", type: "number", unit: "lakh (0 if none)" },
  { key: "avg_balance", q: "What is your average monthly bank balance?", hint: "Roughly the average balance in your main business account over the last 6 months.", type: "number", unit: "lakh" },
  { key: "net_profit", q: "What is your yearly net profit?", hint: "Profit left after all expenses, as shown in your latest ITR.", type: "number", unit: "lakh" },
  { key: "cibil", q: "What is your CIBIL score?", hint: "You can check it in any credit score app. If you are not sure, enter your best estimate.", type: "number", unit: "300 to 900" },
  { key: "gst_filed", q: "Do you file GST returns regularly?", hint: "Choose Yes if your GST returns were filed on time for the last 12 months.", type: "choice", options: [["Yes", true], ["No", false]] },
  { key: "collateral", q: "What can you offer as collateral?", hint: "Collateral is something you can pledge to the lender, such as a property or machinery.", type: "choice", options: [["Property", "property"], ["Machinery", "machinery"], ["None", "none"]] },
  { key: "purpose", q: "What do you need the funds for?", hint: "Pick the main reason. This helps us match the right loan product.", type: "choice", options: [["Working capital", "working_capital"], ["Machinery", "machinery"], ["New project", "new_project"], ["Expansion", "expansion"]] },
  { key: "funding_required", q: "How much funding do you need?", hint: "The loan amount you are looking for, in lakh. Example: for Rs 20 lakh, enter 20.", type: "number", unit: "lakh" },
  { key: "name", q: "Your name", hint: "Enter your name as it appears on your PAN or Aadhaar.", type: "text" },
  { key: "phone", q: "Your mobile number", hint: "Our team will call you on this number about your case.", type: "tel", unit: "10 digit mobile number" },
];

const MAX = { "Turnover": 20, "Existing debt": 15, "Banking": 15, "Profitability": 15, "Credit behaviour": 15, "Business vintage": 10, "Collateral": 10 };

export default function Checker() {
  const [i, setI] = useState(0);
  const [data, setData] = useState({});
  const [val, setVal] = useState("");
  const [stage, setStage] = useState("questions"); // "questions" or "result"
  const [result, setResult] = useState(null);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const step = STEPS[i];
  const isLast = i + 1 === STEPS.length;

  async function run(fn) {
    setError(""); setBusy(true);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  function next(value) {
    const clean = step.type === "number" ? Number(value) : typeof value === "string" ? value.trim() : value;
    const merged = { ...data, [step.key]: clean };
    setData(merged);
    if (!isLast) {
      setVal("");
      setError("");
      setI(i + 1);
      return;
    }
    // last question done: send everything to the backend with the login token
    run(async () => {
      const s = getSession();
      const r = await api("/api/portal/eligibility", { method: "POST", body: merged, token: s?.token });
      setResult(r);
      setStage("result");
    });
  }

  const apply = () => run(async () => {
    const s = getSession();
    await api("/api/portal/apply", { method: "POST", body: { lead_id: result.lead_id }, token: s?.token });
    setApplied(true);
  });

  const reset = () => { setI(0); setData({}); setVal(""); setStage("questions"); setResult(null); setApplied(false); setError(""); };

  function goBack() {
    setError("");
    const prev = STEPS[i - 1];
    setVal(prev.type === "choice" ? "" : String(data[prev.key] ?? ""));
    setI(i - 1);
  }

  /* ------------------------------------------------------------- result */
  if (stage === "result" && result) {
    const C = 2 * Math.PI * 52;
    return (
      <div className="card result">
        <div className="score-row">
          <svg viewBox="0 0 120 120" className="ring" role="img" aria-label={`Score ${result.score} out of 100`}>
            <circle cx="60" cy="60" r="52" className="ring-bg" />
            <circle cx="60" cy="60" r="52" className={`ring-fg ${result.band}`} strokeDasharray={C} strokeDashoffset={C * (1 - result.score / 100)} transform="rotate(-90 60 60)" />
            <text x="60" y="60" textAnchor="middle" className="ring-num">{result.score}</text>
            <text x="60" y="78" textAnchor="middle" className="ring-sub">out of 100</text>
          </svg>
          <div>
            <span className={`band ${result.band}`}>{result.band} profile</span>
            <p className="amt-label">Approximate eligible amount</p>
            <p className="amt">Rs {result.approx_amount_lakh} lakh</p>
          </div>
        </div>

        <h4>Matched products</h4>
        {result.products.length
          ? <div className="chips">{result.products.map((p) => <span className="chip" key={p}>{p}</span>)}</div>
          : <p>No product matched yet. Our team will review your case.</p>}

        <h4>Lenders that fit</h4>
        {result.banks.length
          ? <div className="banklist">{result.banks.map((b) => <div className="bank" key={b.bank}><strong>{b.bank}</strong><span>{b.products.join(", ")}</span></div>)}</div>
          : <p>No lender matches yet. Our team will review your case.</p>}

        <h4>How your score is made</h4>
        <div className="bars">
          {Object.entries(result.breakdown).map(([k, v]) => {
            const max = MAX[k] || 20;
            return (
              <div className="bar" key={k}>
                <span>{k}</span>
                <div className="track"><i style={{ width: `${Math.min(100, (v / max) * 100)}%` }} /></div>
                <b>{v}/{max}</b>
              </div>
            );
          })}
        </div>

        {applied
          ? <p className="ok" role="status">Application received. Our team will call you on {data.phone}.</p>
          : <button className="btn" disabled={busy} onClick={apply}>{busy ? "Please wait..." : "Apply now"}</button>}
        {error && <p role="alert" className="err">{error}</p>}
        <p className="fine">This is an indicative result. Final approval and terms are decided by the lender.</p>
        <button className="link" onClick={reset}>Start again</button>
      </div>
    );
  }

  /* ----------------------------------------------------------- questions */
  const isPhone = step.key === "phone";
  const canSubmit = !busy && (isPhone ? val.length === 10 : step.type === "text" ? val.trim() !== "" : val !== "");

  return (
    <div className="card">
      <div className="stephead">
        <span className="stepcount">Step {i + 1} of {STEPS.length}</span>
        <div className="stepbar" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={i + 1} aria-label={`Step ${i + 1} of ${STEPS.length}`}>
          <i style={{ width: `${((i + 1) / STEPS.length) * 100}%` }} />
        </div>
      </div>
      <h3 className="qtitle">{step.q}</h3>
      {step.hint && <p className="hint">{step.hint}</p>}
      {step.type === "choice" ? (
        <div className="choices" role="group" aria-label={step.q}>
          {step.options.map(([label, v]) => (
            <button key={label} type="button" className={`opt${data[step.key] === v ? " on" : ""}`} onClick={() => next(v)}>{label}</button>
          ))}
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (canSubmit) next(val); }}>
          <input
            autoFocus
            type={step.type}
            step="any"
            min="0"
            value={val}
            maxLength={isPhone ? 10 : undefined}
            inputMode={isPhone ? "numeric" : undefined}
            onChange={(e) => setVal(isPhone ? e.target.value.replace(/\D/g, "") : e.target.value)}
            aria-label={step.q}
          />
          {step.unit && <small>{step.unit}</small>}
          <button className="btn" type="submit" disabled={!canSubmit}>
            {busy ? "Checking..." : isLast ? "See my result" : "Continue"}
          </button>
        </form>
      )}
      {error && <p role="alert" className="err">{error}</p>}
      {i > 0 && <button type="button" className="back" onClick={goBack}><span aria-hidden="true">←</span> Back</button>}
    </div>
  );
}