import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation } from "react-router-dom";
import Login from "./Login.jsx";
import { getSession, portalFor } from "./api.js";

/* ------------------------------------------------------------------ content */

const LOANS = [
  { id: "business-loan", name: "Business Loan", short: "Strong banking and GST filings" },
  { id: "cc-od", name: "CC / OD", short: "Working capital for daily operations" },
  { id: "lap-lrd", name: "LAP / LRD", short: "Funding against your property" },
  { id: "machinery", name: "Machinery Finance", short: "Buy or upgrade equipment" },
  { id: "project", name: "Project Funding", short: "Set up a new project" },
];

const CONTACT = { phone: "", email: "", whatsapp: "", address: "", hours: "" }; // fill when client gives them. whatsapp like "919876543210". hours like "Mon to Sat, 10 am to 7 pm"
const PARTNER_BANKS = []; // add real tie-up bank names here later

const HOW = [
  ["Create your account", "Log in with a one-time code sent to your email. No password to remember."],
  ["See your eligibility", "Answer a few questions and get a score, matching products and lenders."],
  ["Submit documents", "Upload your documents online. Our team tells you exactly what each lender needs for your case."],
  ["Get your loan", "We follow your case through sanction and disbursement."],
];

const WHY = [
  ["◎", "A clear score, not guesswork", "A 7-factor score out of 100 shows exactly where your business stands and why."],
  ["⇄", "Right product, right lender", "We match your answers to loan products and the lenders most likely to say yes."],
  ["✓", "Verified accounts, no spam", "Your email is verified when you log in, so only our team contacts you about your case."],
  ["➜", "We follow it to disbursement", "From documents to sanction, our team stays with your case till the money arrives."],
];

const STATS = [
  ["7", "factor eligibility score"],
  ["5", "loan products matched"],
  ["2 min", "to check eligibility"],
  ["Free", "to check and apply"],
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
  ["Why do I need to log in?", "Your account keeps your applications, documents and status in one place. We send a one-time code to your email, so there is no password to remember."],
  ["Which documents will I need?", "Usually KYC, business proof, bank statements, GST returns and ITR. The exact list depends on the lender and product."],
  ["Which loan should I choose?", "The eligibility checker in your account matches products to your answers, for example CC/OD for working capital or LAP if you have a property."],
  ["I am an agent or DSA. Can I join?", "Yes. Open the Partner page to see how it works and get in touch."],
];

const PERKS = [
  ["Bring your clients", "Share business loan leads with us and we handle the follow-up."],
  ["Track every case", "See where each lead stands, from applied to disbursed."],
  ["See your commission", "Know what you have earned and what is still to come."],
  ["Your own referral link", "Share one link and every lead through it is yours."],
];

const NAV = [
  ["/", "Home"],
  ["/how-it-works", "How it works"],
  ["/partner", "Partner"],
  ["/faq", "FAQ"],
  ["/contact", "Contact"],
];

const TITLES = {
  "/": "Business loans matched to your business",
  "/how-it-works": "How it works",
  "/partner": "Become a partner",
  "/faq": "Questions people ask",
  "/contact": "Contact us",
  "/login": "Log in or sign up",
};

/* ------------------------------------------------------------------ helpers */

async function post(path, body) {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.detail === "string" ? json.detail : "Please check your answers and try again.");
  return json;
}

// where "Check eligibility" and "Apply" buttons go: the portal if logged in, else the login page
function startPath() {
  const session = getSession();
  return session ? portalFor(session.user.role) : "/login";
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

/* ------------------------------------------------------------------- layout */

function Header() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => { setOpen(false); }, [pathname]);
  const session = getSession();
  const account = session ? { to: portalFor(session.user.role), label: "My account" } : { to: "/login", label: "Log in / Sign up" };

  return (
    <header className="top">
      <div className="wrap bar">
        <Link className="brand" to="/"><span className="mark">PB</span>Paisa Business</Link>
        <nav className="nav" aria-label="Main">
          {NAV.map(([to, label]) => <NavLink key={to} to={to} end={to === "/"}>{label}</NavLink>)}
        </nav>
        <div className="bar-right">
          <Link className="btn sm bar-cta" to={account.to}>{account.label}</Link>
          <button className="burger" type="button" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-menu" onClick={() => setOpen(!open)}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </div>
      </div>
      {open && (
        <nav className="mnav" id="mobile-menu" aria-label="Mobile">
          {NAV.map(([to, label]) => <NavLink key={to} to={to} end={to === "/"}>{label}</NavLink>)}
          <Link className="btn" to={account.to}>{account.label}</Link>
        </nav>
      )}
    </header>
  );
}

function Footer() {
  const hasContact = CONTACT.phone || CONTACT.email || CONTACT.whatsapp;
  const session = getSession();
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-cta">
          <div>
            <h3>Not sure which loan fits your business?</h3>
            <p>Log in, answer a few questions and see your score, matching products and lenders in about 2 minutes.</p>
          </div>
          <Link className="btn amber" to={startPath()}>Check eligibility</Link>
        </div>

        <div className="foot-grid">
          <div>
            <div className="foot-brand"><span className="mark">PB</span>Paisa Business</div>
            <p>We match your business to the right loan product and lender, and follow your case till disbursement.</p>
            <ul className="foot-trust">
              <li>Free eligibility check</li>
              <li>Email-verified, no spam</li>
              <li>No obligation</li>
            </ul>
          </div>
          <div>
            <h4>Loans</h4>
            <ul>{LOANS.map((l) => <li key={l.id}>{l.name}</li>)}</ul>
          </div>
          <div>
            <h4>Company</h4>
            <ul>
              <li><Link to="/">Home</Link></li>
              <li><Link to="/how-it-works">How it works</Link></li>
              <li><Link to="/faq">FAQ</Link></li>
              <li><Link to="/contact">Contact</Link></li>
            </ul>
          </div>
          <div>
            <h4>Your account</h4>
            <ul>
              <li><Link to={session ? portalFor(session.user.role) : "/login"}>{session ? "My account" : "Log in / Sign up"}</Link></li>
              <li><Link to="/partner">Become a partner</Link></li>
            </ul>
          </div>
          <div>
            <h4>Contact</h4>
            {hasContact || CONTACT.address || CONTACT.hours ? (
              <ul>
                {CONTACT.phone && <li>Call: <a href={`tel:${CONTACT.phone}`}>{CONTACT.phone}</a></li>}
                {CONTACT.email && <li>Email: <a href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a></li>}
                {CONTACT.whatsapp && <li><a href={`https://wa.me/${CONTACT.whatsapp}`}>Chat on WhatsApp</a></li>}
                {CONTACT.address && <li>{CONTACT.address}</li>}
                {CONTACT.hours && <li>{CONTACT.hours}</li>}
              </ul>
            ) : (
              <p>Have a question? Send us a message and our team will call you back.</p>
            )}
            <Link className="btn sm amber" to="/contact">Send a message</Link>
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

function HeroMock() {
  const C = 2 * Math.PI * 52;
  const score = 78;
  return (
    <div className="mock-wrap" aria-hidden="true">
      <div className="float f2"><i>✓</i><div>Verified account<small>No random calls</small></div></div>
      <div className="mock">
        <div className="mock-top"><span /><span /><span /><b>Sample result</b></div>
        <div className="mock-score">
          <svg viewBox="0 0 120 120" className="mock-ring">
            <circle cx="60" cy="60" r="52" className="ring-bg" />
            <circle cx="60" cy="60" r="52" className="ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - score / 100)} transform="rotate(-90 60 60)" />
            <text x="60" y="72" textAnchor="middle" className="ring-num">{score}</text>
          </svg>
          <div>
            <span className="mock-band">Strong profile</span>
            <small>Approximate eligible amount</small>
            <strong>Rs 45 lakh</strong>
          </div>
        </div>
        <h5>Matched products</h5>
        <div className="mock-chips"><span>Business Loan</span><span>CC / OD</span><span>LAP / LRD</span></div>
        <h5>Lenders that fit</h5>
        <div className="mock-row"><b>Lender A</b><span>Business Loan, CC / OD</span></div>
        <div className="mock-row"><b>Lender B</b><span>LAP / LRD</span></div>
      </div>
      <div className="float f1"><i>★</i><div>7-factor score<small>Out of 100</small></div></div>
    </div>
  );
}

function Home() {
  const start = startPath();
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div>
            <span className="eyebrow"><i />Free eligibility check for business owners</span>
            <h1>The right business loan, <em>matched</em> to your business.</h1>
            <p>Log in, answer a few questions and see which loan products and lenders fit you. Then apply online.</p>
            <div className="cta">
              <Link className="btn amber" to={start}>Check eligibility</Link>
              <Link className="btn outline" to={start}>Apply now</Link>
            </div>
            <ul className="hero-trust">
              <li>Takes about 2 minutes</li>
              <li>Email-verified</li>
              <li>No obligation</li>
            </ul>
          </div>
          <HeroMock />
        </div>
      </section>

      <section className="stats" aria-label="Highlights">
        <div className="wrap">
          {STATS.map(([n, l]) => <div className="stat" key={l}><b>{n}</b><span>{l}</span></div>)}
        </div>
      </section>

      <section className="band">
        <div className="wrap">
          <div className="sechead">
            <h2>Loans we arrange</h2>
          </div>
          <div className="grid">
            {LOANS.map((l) => (
              <Link className="pcard" to={start} key={l.id}>
                <span className="badge">{l.name[0]}</span><h3>{l.name}</h3><p>{l.short}</p><span className="more">Apply →</span>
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

      <section className="band">
        <div className="wrap">
          <h2>Why Paisa Business</h2>
          <p className="lead">Less running around, more clarity on what your business can get.</p>
          <div className="why">
            {WHY.map(([ico, t, d]) => <div className="why-card" key={t}><span className="ico" aria-hidden="true">{ico}</span><h3>{t}</h3><p>{d}</p></div>)}
          </div>
        </div>
      </section>

      {PARTNER_BANKS.length > 0 && (
        <section className="band alt">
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
          <div className="cta"><Link className="btn" to={startPath()}>Check eligibility</Link></div>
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
          <div><h2>Interested in joining?</h2><p>Sign up with your email. Our team reviews every request and opens your partner portal once it is approved.</p></div>
          <div className="cta" style={{ marginTop: 0 }}>
            <Link className="btn amber" to="/login?role=dsa">Become a partner</Link>
            <Link className="btn outline" to="/contact">Talk to us</Link>
          </div>
        </div>
      </section>
    </>
  );
}

function FaqPage() {
  return (
    <>
      <PageHead title="Questions people ask">Quick answers about the check, your account and the documents.</PageHead>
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
                <p>Log in, answer a few questions and get your score, matching loans and lenders.</p>
                <Link className="btn sm" to={startPath()}>Check eligibility</Link>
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
          <Route path="/how-it-works" element={<HowPage />} />
          <Route path="/partner" element={<PartnerPage />} />
          <Route path="/faq" element={<FaqPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/login" element={<Login />} />
          {/* old pages now live inside the customer portal */}
          <Route path="/check" element={<Navigate to="/login" replace />} />
          <Route path="/emi" element={<Navigate to="/login" replace />} />
          <Route path="/loans" element={<Navigate to="/login" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
      {CONTACT.whatsapp && <a className="wa" href={`https://wa.me/${CONTACT.whatsapp}`} aria-label="Chat on WhatsApp">Chat on WhatsApp</a>}
    </>
  );
}