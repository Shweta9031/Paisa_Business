import { useEffect, useState } from "react";
import { Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import Emi from "./Emi.jsx";

/* ------------------------------------------------------------------ content */

const LOANS = [
  {
    id: "business-loan", name: "Business Loan", short: "Strong banking and GST filings",
    about: "A term loan for businesses with a steady bank account and regular GST filings. Use it for stock, expansion or any general business need.",
    best: "Established businesses with regular banking and GST returns",
    docs: "KYC, bank statements, GST returns, ITR",
  },
  {
    id: "cc-od", name: "CC / OD", short: "Working capital for daily operations",
    about: "A working-capital limit from the bank. You draw money when you need it and pay interest only on the amount you use.",
    best: "Daily operations, stock and payments to suppliers",
    docs: "KYC, bank statements, GST returns, ITR, stock and debtor details",
  },
  {
    id: "lap-lrd", name: "LAP / LRD", short: "Funding against your property",
    about: "Funding against a property you own (LAP), or against the rent your property earns (LRD). It usually suits larger amounts and longer repayment.",
    best: "Owners of commercial or residential property who need larger funds",
    docs: "KYC, property papers, bank statements, ITR",
  },
  {
    id: "machinery", name: "Machinery Finance", short: "Buy or upgrade equipment",
    about: "Funding to buy new equipment or upgrade what you have. The machinery itself often acts as the security.",
    best: "Manufacturers and service businesses adding or replacing equipment",
    docs: "KYC, machinery quotation, bank statements, GST returns, ITR",
  },
  {
    id: "project", name: "Project Funding", short: "Set up a new project",
    about: "Funding to set up a new unit or project, based on your plan and your own contribution.",
    best: "New projects with a clear plan and promoter contribution",
    docs: "KYC, project report, promoter details, bank statements, ITR",
  },
];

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
];

const CONTACT = { phone: "", email: "", whatsapp: "", address: "", hours: "" }; // fill when client gives them. whatsapp like "919876543210". hours like "Mon to Sat, 10 am to 7 pm"
const PARTNER_BANKS = []; // add real tie-up bank names here later

const HOW = [
  ["Share your details", "Answer a few questions about your business. It takes a couple of minutes."],
  ["See your eligibility", "Verify your mobile number and get a score, matching products and lenders."],
  ["Submit documents", "Our team tells you exactly what each lender needs for your case."],
  ["Get your loan", "We follow your case through sanction and disbursement."],
];

const DOCS = [
  ["KYC", "PAN and Aadhaar of the owner or partners"],
  ["Business proof", "Registration, GST certificate or shop licence"],
  ["Bank statements", "Usually the last 6 to 12 months"],
  ["GST returns and ITR", "Latest filings"],
  ["Property papers", "Only for LAP / LRD"],
  ["Machinery quotation", "Only for machinery finance"],
  ["Project report", "Only for project funding"],
];

const FAQS = [
  ["Is the eligibility result a loan approval?", "No. It is an indicative check based on what you enter. Final approval and terms are decided by the lender."],
  ["Why do you ask for an OTP?", "To confirm your mobile number so our team can reach you about your case."],
  ["Which documents will I need?", "Usually KYC, business proof, bank statements, GST returns and ITR. The exact list depends on the lender and product."],
  ["Which loan should I choose?", "The checker matches products to your answers, for example CC/OD for working capital or LAP if you have a property."],
  ["I am an agent or DSA. Can I join?", "Yes. Open the Partner page to see how it works and get in touch."],
];

const PERKS = [
  ["Bring your clients", "Share business loan leads with us and we handle the follow-up."],
  ["Track every case", "See where each lead stands, from applied to disbursed."],
  ["See your commission", "Know what you have earned and what is still to come."],
  ["Your own referral link", "Share one link and every lead through it is yours."],
];

const NAV = [
  ["/loans", "Loans"],
  ["/how-it-works", "How it works"],
  ["/emi", "EMI"],
  ["/partner", "Partner"],
  ["/faq", "FAQ"],
  ["/contact", "Contact"],
];

const TITLES = {
  "/": "Business loans matched to your business",
  "/loans": "Loans we arrange",
  "/check": "Check your eligibility",
  "/emi": "EMI calculator",
  "/how-it-works": "How it works",
  "/partner": "Become a partner",
  "/faq": "Questions people ask",
  "/contact": "Contact us",
};

/* ------------------------------------------------------------------ helpers */

async function post(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.detail === "string" ? json.detail : "Please check your answers and try again.");
  return json;
}

function PageHead({ title, children }) {
  return (
    <section className="phead">
      <div className="wrap">
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
    </section>
  );
}

function RouteEffects() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    document.title = `${TITLES[pathname] || "Page not found"} | Paisa Business`;
    if (hash) {
      const el = document.getElementById(hash.slice(1));
      if (el) { el.scrollIntoView(); return; }
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

/* ------------------------------------------------------------------ checker */

function Checker() {
  const [i, setI] = useState(0);
  const [data, setData] = useState({});
  const [val, setVal] = useState("");
  const [stage, setStage] = useState("questions");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [devOtp, setDevOtp] = useState("");
  const [token, setToken] = useState("");
  const [result, setResult] = useState(null);
  const [applied, setApplied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const step = STEPS[i];

  async function run(fn) {
    setError(""); setBusy(true);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  function next(value) {
    setData({ ...data, [step.key]: step.type === "number" ? Number(value) : value });
    setVal("");
    if (i + 1 < STEPS.length) setI(i + 1); else setStage("phone");
  }

  const sendOtp = (e) => { e.preventDefault(); run(async () => { const r = await post("/api/otp/send", { phone }); setDevOtp(r.dev_otp || ""); setStage("otp"); }); };
  const verify = (e) => {
    e.preventDefault();
    run(async () => {
      const v = await post("/api/otp/verify", { phone, code });
      setToken(v.otp_token);
      setResult(await post("/api/eligibility", { ...data, phone, otp_token: v.otp_token }));
      setStage("result");
    });
  };
  const apply = () => run(async () => { await post("/api/apply", { lead_id: result.lead_id, otp_token: token }); setApplied(true); });
  const reset = () => { setI(0); setData({}); setStage("questions"); setPhone(""); setCode(""); setResult(null); setApplied(false); setError(""); };

  if (stage === "result" && result) {
    const C = 2 * Math.PI * 52;
    const MAX = { "Turnover": 20, "Existing debt": 15, "Banking": 15, "Profitability": 15, "Credit behaviour": 15, "Business vintage": 10, "Collateral": 10 };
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
          ? <p className="ok" role="status">Application received. Our team will call you on {phone}.</p>
          : <button className="btn" disabled={busy} onClick={apply}>Apply now</button>}
        {error && <p role="alert" className="err">{error}</p>}
        <p className="fine">This is an indicative result. Final approval and terms are decided by the lender.</p>
        <button className="link" onClick={reset}>Start again</button>
      </div>
    );
  }

  if (stage === "phone") return (
    <form className="card" onSubmit={sendOtp}>
      <h3>Verify your mobile number</h3>
      <p>We will send a 6-digit OTP to see your result.</p>
      <input autoFocus type="tel" inputMode="numeric" maxLength={10} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} aria-label="Mobile number" />
      <small>10 digit mobile number</small>
      <button className="btn" type="submit" disabled={busy || phone.length !== 10}>Send OTP</button>
      {error && <p role="alert" className="err">{error}</p>}
      <button type="button" className="back" onClick={() => { setStage("questions"); setI(STEPS.length - 1); }}><span aria-hidden="true">←</span> Back</button>
    </form>
  );

  if (stage === "otp") return (
    <form className="card" onSubmit={verify}>
      <h3>Enter the OTP sent to {phone}</h3>
      <input autoFocus inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} aria-label="OTP" />
      {devOtp && <small>Dev mode OTP: <b>{devOtp}</b></small>}
      <button className="btn" type="submit" disabled={busy || code.length !== 6}>Verify and see result</button>
      {error && <p role="alert" className="err">{error}</p>}
      <button type="button" className="link" onClick={() => { setCode(""); setError(""); setStage("phone"); }}>Change number or resend</button>
    </form>
  );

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
        <form onSubmit={(e) => { e.preventDefault(); if (val !== "") next(val); }}>
          <input autoFocus type={step.type} step="any" min="0" value={val} onChange={(e) => setVal(e.target.value)} aria-label={step.q} />
          {step.unit && <small>{step.unit}</small>}
          <button className="btn" type="submit">Continue</button>
        </form>
      )}
      {i > 0 && <button type="button" className="back" onClick={() => setI(i - 1)}><span aria-hidden="true">←</span> Back</button>}
    </div>
  );
}

/* ------------------------------------------------------------------- layout */

function Header() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);

  return (
    <header className="top">
      <div className="wrap bar">
        <Link className="brand" to="/"><span className="mark">PB</span>Paisa Business</Link>
        <nav className="nav" aria-label="Main">
          {NAV.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
        </nav>
        <div className="bar-right">
          <Link className="btn sm bar-cta" to="/check">Check eligibility</Link>
          <button className="burger" type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>
      {open && (
        <nav className="mnav" id="mobile-menu" aria-label="Mobile">
          {NAV.map(([to, label]) => <NavLink key={to} to={to}>{label}</NavLink>)}
          <Link className="btn" to="/check">Check eligibility</Link>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  const hasContact = CONTACT.phone || CONTACT.email || CONTACT.whatsapp;
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-grid">
          <div>
            <div className="foot-brand"><span className="mark">PB</span>Paisa Business</div>
            <p>We match your business to the right loan product and lender, and follow your case till disbursement.</p>
          </div>
          <div>
            <h4>Loans</h4>
            <ul>{LOANS.map((l) => <li key={l.id}><Link to={`/loans#${l.id}`}>{l.name}</Link></li>)}</ul>
          </div>
          <div>
            <h4>Company</h4>
            <ul>
              <li><Link to="/how-it-works">How it works</Link></li>
              <li><Link to="/emi">EMI calculator</Link></li>
              <li><Link to="/partner">Become a partner</Link></li>
              <li><Link to="/faq">FAQ</Link></li>
              <li><Link to="/contact">Contact</Link></li>
            </ul>
          </div>
          <div>
            <h4>Contact</h4>
            {hasContact ? (
              <ul>
                {CONTACT.phone && <li>Call: <a href={`tel:${CONTACT.phone}`}>{CONTACT.phone}</a></li>}
                {CONTACT.email && <li>Email: <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a></li>}
                {CONTACT.whatsapp && <li><a href={`https://wa.me/${CONTACT.whatsapp}`}>Chat on WhatsApp</a></li>}
              </ul>
            ) : (
              <p>Check your eligibility and our team will call you after OTP verification.</p>
            )}
            <Link className="btn sm amber" to="/check">Check eligibility</Link>
          </div>
        </div>
        <div className="foot-bottom">
          <span>Loan approval is subject to the lender's policy. Eligibility shown here is indicative only.</span>
          <span>&copy; {new Date().getFullYear()} Paisa Business &middot; <a href="/admin">Staff login</a></span>
        </div>
      </div>
    </footer>
  );
}

/* -------------------------------------------------------------------- pages */

function Home() {
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div>
            <h1>The right business loan, matched to your business.</h1>
            <p>Answer a few questions. See which loan products and lenders fit you, then apply online.</p>
            <div className="cta">
              <Link className="btn amber" to="/check">Check eligibility</Link>
              <Link className="btn outline" to="/check">Apply now</Link>
            </div>
          </div>
          <div className="hero-card">
            <h3>What you get</h3>
            <ul>
              <li>A 7-factor eligibility score out of 100</li>
              <li>Loan products matched to your need</li>
              <li>Lenders that fit your profile</li>
              <li>OTP-verified, so no random calls</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="band">
        <div className="wrap">
          <div className="sechead">
            <h2>Loans we arrange</h2>
            <Link to="/loans">See all loans</Link>
          </div>
          <div className="grid">
            {LOANS.map((l) => (
              <Link className="pcard" to={`/loans#${l.id}`} key={l.id}>
                <span className="badge">{l.name[0]}</span><h3>{l.name}</h3><p>{l.short}</p><span className="more">Know more</span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="band alt">
        <div className="wrap">
          <div className="sechead">
            <h2>How it works</h2>
            <Link to="/how-it-works">See the details</Link>
          </div>
          <div className="steps">
            {HOW.map(([t, d], n) => <div className="step" key={t}><span className="num">{n + 1}</span><h3>{t}</h3><p>{d}</p></div>)}
          </div>
        </div>
      </section>

      {PARTNER_BANKS.length > 0 && (
        <section className="band">
          <div className="wrap"><h2>Our lending partners</h2>
            <div className="banks">{PARTNER_BANKS.map((b) => <span key={b}>{b}</span>)}</div></div>
        </section>
      )}

      <section className="dsa">
        <div className="wrap row">
          <div><h2>Become a partner</h2><p>Bring clients, track every case and see your commission in one place.</p></div>
          <Link className="btn amber" to="/partner">Know more</Link>
        </div>
      </section>
    </>
  );
}

function Loans() {
  return (
    <>
      <PageHead title="Loans we arrange">Five loan products. The checker tells you which ones fit your business.</PageHead>
      <section className="band">
        <div className="wrap narrow-lg">
          <div className="lgrid">
            {LOANS.map((l) => (
              <article className="lcard" id={l.id} key={l.id}>
                <div className="lhead"><span className="badge">{l.name[0]}</span><h2>{l.name}</h2></div>
                <p>{l.about}</p>
                <div className="lcols">
                  <div><h4>Best for</h4><p>{l.best}</p></div>
                  <div><h4>Usually needed</h4><p>{l.docs}</p></div>
                </div>
                <Link className="btn sm" to="/check">Check eligibility</Link>
              </article>
            ))}
          </div>
          <p className="fine">The exact requirements depend on the lender and your profile.</p>
        </div>
      </section>
    </>
  );
}

function Check() {
  return (
    <>
      <PageHead title="Check your eligibility">It takes a couple of minutes. You will verify your mobile number at the end.</PageHead>
      <section className="band alt">
        <div className="wrap narrow">
          <Checker />
        </div>
      </section>
    </>
  );
}

function EmiPage() {
  return (
    <>
      <PageHead title="EMI calculator">Plan your monthly payment before you apply.</PageHead>
      <section className="band">
        <div className="wrap narrow">
          <Emi />
          <p className="fine">Check how much you may be eligible for, then compare it with the EMI you are comfortable paying.</p>
          <Link className="btn" to="/check">Check eligibility</Link>
        </div>
      </section>
    </>
  );
}

function HowPage() {
  return (
    <>
      <PageHead title="How it works">From a few answers to a loan in your account.</PageHead>
      <section className="band">
        <div className="wrap">
          <div className="steps">
            {HOW.map(([t, d], n) => <div className="step" key={t}><span className="num">{n + 1}</span><h3>{t}</h3><p>{d}</p></div>)}
          </div>
        </div>
      </section>
      <section className="band alt">
        <div className="wrap">
          <h2>Documents you may need</h2>
          <p className="lead">The exact list depends on the lender and the product. Our team will confirm it for your case.</p>
          <ul className="doclist">
            {DOCS.map(([t, d]) => <li key={t}><b>{t}</b>{d}</li>)}
          </ul>
          <div className="cta"><Link className="btn" to="/check">Check eligibility</Link></div>
        </div>
      </section>
    </>
  );
}

function PartnerPage() {
  return (
    <>
      <PageHead title="Become a partner">Are you an agent, DSA or consultant? Work with us and grow your business loan business.</PageHead>
      <section className="band">
        <div className="wrap">
          <div className="perks">
            {PERKS.map(([t, d]) => <div className="perk" key={t}><h3>{t}</h3><p>{d}</p></div>)}
          </div>
        </div>
      </section>
      <section className="dsa">
        <div className="wrap row">
          <div><h2>Interested in joining?</h2><p>The partner portal is coming soon. Get in touch and we will contact you when it opens.</p></div>
          <Link className="btn amber" to="/contact">Talk to us</Link>
        </div>
      </section>
    </>
  );
}

function FaqPage() {
  return (
    <>
      <PageHead title="Questions people ask">Quick answers about the check, the OTP and the documents.</PageHead>
      <section className="band">
        <div className="wrap narrow">
          {FAQS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}
        </div>
      </section>
    </>
  );
}

function ContactPage() {
  const empty = { name: "", phone: "", kind: "loan", message: "" };
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setErr(""); setBusy(true);
    try { await post("/api/enquiry", f); setSent({ name: f.name, phone: f.phone }); setF(empty); }
    catch (x) { setErr(x.message); }
    finally { setBusy(false); }
  }

  return (
    <>
      <PageHead title="Contact us">Talk to our team about your loan or about becoming a partner.</PageHead>
      <section className="band">
        <div className="wrap">
          <div className="cgrid">
            {sent ? (
              <div className="card cform cdone" role="status">
                <span className="cdone-tick" aria-hidden="true">✓</span>
                <h3>Thank you, {sent.name}</h3>
                <p>We have your message. Our team will call you on {sent.phone}.</p>
                <button type="button" className="back" onClick={() => setSent(null)}>Send another message</button>
              </div>
            ) : (
              <form className="card cform" onSubmit={submit}>
                <h3>Send us a message</h3>
                <p>Share your number and our team will call you back.</p>
                <label>Your name
                  <input required maxLength={200} autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
                </label>
                <label>Mobile number
                  <input required type="tel" inputMode="numeric" maxLength={10} autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })} />
                </label>
                <label>I am interested in
                  <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
                    <option value="loan">A business loan</option>
                    <option value="partner">Becoming a partner (DSA or agent)</option>
                    <option value="other">Something else</option>
                  </select>
                </label>
                <label>Message <span className="cform-opt">(optional)</span>
                  <textarea maxLength={1000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
                </label>
                <button className="btn" type="submit" disabled={busy || f.phone.length !== 10 || !f.name.trim()}>{busy ? "Sending..." : "Send message"}</button>
                {err && <p role="alert" className="err">{err}</p>}
                <p className="fine">Use a 10 digit Indian mobile number. We will only use it to contact you about your enquiry.</p>
              </form>
            )}

            <div className="cside">
              {CONTACT.phone && <div className="ccard"><h3>Call us</h3><a href={`tel:${CONTACT.phone}`}>{CONTACT.phone}</a></div>}
              {CONTACT.email && <div className="ccard"><h3>Email us</h3><a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a></div>}
              {CONTACT.whatsapp && <div className="ccard"><h3>WhatsApp</h3><a href={`https://wa.me/${CONTACT.whatsapp}`}>Chat with us</a></div>}
              {CONTACT.address && <div className="ccard"><h3>Visit us</h3><p className="plain">{CONTACT.address}</p></div>}
              {CONTACT.hours && <div className="ccard"><h3>Working hours</h3><p className="plain">{CONTACT.hours}</p></div>}
              <div className="ccard">
                <h3>Want to know what you qualify for?</h3>
                <p>Answer a few questions and get your score, matching loans and lenders.</p>
                <Link className="btn sm" to="/check">Check eligibility</Link>
              </div>
              <div className="ccard">
                <h3>Are you an agent or DSA?</h3>
                <p>Choose "Becoming a partner" in the form, or read how partnering works.</p>
                <Link className="more" to="/partner">About partnering</Link>
              </div>
            </div>
          </div>
          <p className="fine">Looking for quick answers? See the <Link to="/faq">FAQ</Link> or <Link to="/how-it-works">how it works</Link>.</p>
        </div>
      </section>
    </>
  );
}

function NotFound() {
  return (
    <section className="band">
      <div className="wrap nf">
        <h1>Page not found</h1>
        <p className="lead">The page you are looking for does not exist.</p>
        <Link className="btn" to="/">Go to home</Link>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------------- app */

export default function App() {
  return (
    <>
      <RouteEffects />
      <Header />
      <main id="top">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/loans" element={<Loans />} />
          <Route path="/check" element={<Check />} />
          <Route path="/emi" element={<EmiPage />} />
          <Route path="/how-it-works" element={<HowPage />} />
          <Route path="/partner" element={<PartnerPage />} />
          <Route path="/faq" element={<FaqPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
      {CONTACT.whatsapp && <a className="wa" href={`https://wa.me/${CONTACT.whatsapp}`} aria-label="Chat on WhatsApp">Chat on WhatsApp</a>}
    </>
  );
}