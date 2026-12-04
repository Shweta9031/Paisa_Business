import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { api, apiForm, getSession, portalFor, saveSession } from "./api.js";
import "./kyc.css";
import "./kyc-round4.css";


const RESEND_WAIT = 30;
const MAX_FILE = 5 * 1024 * 1024; // 5 MB, same as the server

const EMPTY_KYC = {
  dob: "", gender: "", category: "", experience_years: "",
  firm_name: "", city: "", state: "",
  address: "", pincode: "", address_proof_type: "",
  pan: "", aadhaar_last4: "", gst: "",
  bank_holder: "", bank_account: "", ifsc: "",
};
// The same lists are in backend dsa_kyc.py. Keep both in step.
const GENDERS = ["Male", "Female", "Other"];
const CATEGORIES = ["DSA", "CA", "Advocate", "Builder", "Individual"];
const ADDRESS_PROOFS = ["Electricity bill", "Rent agreement", "Passport", "Voter ID", "Driving licence"];

// key = name used in this form, field = name the server expects
const DOC_FIELDS = [
  { key: "pan", field: "pan_file", label: "PAN card", hint: "A clear photo or scan of the card", image: false },
  { key: "aadhaar_front", field: "aadhaar_front", label: "Aadhaar card, front", hint: "Front side with your photo", image: false },
  { key: "aadhaar_back", field: "aadhaar_back", label: "Aadhaar card, back", hint: "Back side with the address", image: false },
  { key: "address_proof", field: "address_proof_file", label: "Address proof", hint: "A document that shows your current address", image: false },
  { key: "photo", field: "photo", label: "Your photo", hint: "A recent passport-size photo", image: true },
  { key: "cheque", field: "cheque_file", label: "Cancelled cheque or bank passbook", hint: "Showing your name, account number and IFSC", image: false },
  { key: "gst", field: "gst_file", label: "GST certificate", hint: "Only if you have a GST number", image: false, optional: true },
];

const LABEL = {
  firm_name: "Firm or company name", city: "City", state: "State", pan: "PAN number",
  aadhaar_last4: "Aadhaar number, last 4 digits", gst: "GST number", bank_holder: "Account holder name",
  bank_account: "Account number", ifsc: "IFSC code", agree: "The confirmation box",
  dob: "Date of birth", gender: "Gender", category: "Category", experience_years: "Experience",
  address: "Full address", pincode: "Pincode", address_proof_type: "Type of address proof",
  agree_terms: "The partner agreement box", sign_name: "Your signature (full name)", sign_code: "Signing code from your email",
};

const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const GST_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const TOTAL_STEPS = (Object.keys(EMPTY_KYC).length - 1) + DOC_FIELDS.filter((d) => !d.optional).length + 4; // required text fields (all but GST) + required documents + 2 boxes + signature name + signing code

const ymd = (yearsAgo) => { const d = new Date(); d.setFullYear(d.getFullYear() - yearsAgo); return d.toLocaleDateString("en-CA"); }; // YYYY-MM-DD
const MAX_DOB = ymd(18);
const MIN_DOB = ymd(90);

const kb = (n) => (n >= 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// The keys are added in the same order as the form, so the first key is the first thing to fix.
const norm = (v) => v.toLowerCase().replace(/\s+/g, "");

function validateKyc(kyc, files, agree, agreeTerms, sign) {
  const e = {};
  const t = (k) => kyc[k].trim();
  if (!kyc.dob) e.dob = "Enter your date of birth";
  else if (kyc.dob > MAX_DOB) e.dob = "You must be at least 18 years old";
  else if (kyc.dob < MIN_DOB) e.dob = "Enter a valid date of birth";
  if (!GENDERS.includes(kyc.gender)) e.gender = "Select your gender";
  if (!CATEGORIES.includes(kyc.category)) e.category = "Select your category";
  if (!/^\d{1,2}$/.test(kyc.experience_years)) e.experience_years = "Enter your experience in years (0 if you are new)";
  if (t("firm_name").length < 2) e.firm_name = "Enter your firm or company name";
  if (t("city").length < 2) e.city = "Enter your city";
  if (t("state").length < 2) e.state = "Enter your state";
  if (t("address").length < 10) e.address = "Enter your full address (at least 10 characters)";
  if (!/^[1-9]\d{5}$/.test(kyc.pincode)) e.pincode = "Enter a valid 6-digit pincode";
  if (!ADDRESS_PROOFS.includes(kyc.address_proof_type)) e.address_proof_type = "Select the type of address proof you will upload";
  if (!PAN_RE.test(kyc.pan)) e.pan = "Enter a valid PAN, 10 characters like ABCDE1234F";
  if (!/^\d{4}$/.test(kyc.aadhaar_last4)) e.aadhaar_last4 = "Enter the last 4 digits of your Aadhaar";
  if (kyc.gst && !GST_RE.test(kyc.gst)) e.gst = "Enter a valid 15-character GST number, or leave it empty";
  if (t("bank_holder").length < 2) e.bank_holder = "Enter the account holder name";
  if (!/^\d{9,18}$/.test(kyc.bank_account)) e.bank_account = "Enter a valid account number (9 to 18 digits)";
  if (!IFSC_RE.test(kyc.ifsc)) e.ifsc = "Enter a valid IFSC, 11 characters like SBIN0001234";
  DOC_FIELDS.forEach((d) => { if (!d.optional && !files[d.key]) e[`doc_${d.key}`] = "Please add this document"; });
  if (!sign.loaded) e.agree_terms = "The agreement could not be loaded. Please refresh the page";
  else if (!agreeTerms) e.agree_terms = "Please tick this box to accept the partner agreement";
  if (!sign.name.trim() || norm(sign.name) !== norm(sign.expected)) e.sign_name = `Type your name exactly as you entered it in step 1: ${sign.expected.trim()}`;
  if (!/^\d{6}$/.test(sign.code)) e.sign_code = sign.sent ? "Enter the 6-digit code from your email" : "Press \"Send code to my email\" first";
  if (!agree) e.agree = "Please tick this box to continue";
  return e;
}

function Field({ id, label, optional, hint, error, full, mono, children }) {
  return (
    <div className={`kx-f${full ? " full" : ""}${mono ? " code" : ""}${error ? " bad" : ""}`}>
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

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
    </svg>
  );
}

function FileCard({ doc, file, error, onPick, onClear }) {
  const inputRef = useRef(null);
  const [preview, setPreview] = useState("");
  const isImage = !!file && file.type.startsWith("image/");

  useEffect(() => {
    if (!isImage) { setPreview(""); return undefined; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file, isImage]);

  return (
    <div id={`kx-doc_${doc.key}`} className={`kx-doc${file ? " has" : ""}${error ? " bad" : ""}`}>
      <input
        ref={inputRef}
        type="file"
        style={{ display: "none" }}
        accept={doc.image ? ".jpg,.jpeg,.png" : ".pdf,.jpg,.jpeg,.png"}
        aria-label={doc.label}
        onChange={(e) => { onPick(doc, e.target.files[0] || null); e.target.value = ""; }}
      />
      <div className="kx-doc-thumb" aria-hidden="true">
        {preview ? <img src={preview} alt="" /> : file ? "PDF" : <UploadIcon />}
      </div>
      <div className="kx-doc-body">
        <b>{doc.label}{doc.optional && <em>optional</em>}</b>
        {file
          ? <small className="kx-fname">{file.name} &middot; {kb(file.size)}</small>
          : <small>{doc.hint}. {doc.image ? "JPG or PNG" : "PDF, JPG or PNG"}, up to 5 MB.</small>}
        {error && <p className="kx-err" role="alert">{error}</p>}
      </div>
      <div className="kx-doc-act">
        <button type="button" className="kx-btn" onClick={() => inputRef.current && inputRef.current.click()}>{file ? "Change" : "Choose file"}</button>
        {file && <button type="button" className="kx-link" onClick={() => onClear(doc)}>Remove</button>}
      </div>
    </div>
  );
}

export default function Login() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const wantsDsa = params.get("role") === "dsa";
  const ref = (params.get("ref") || "").trim().toUpperCase().slice(0, 20); // referral code from a partner's link

  const [stage, setStage] = useState("email"); // email -> code -> signup -> (partner only) kyc -> done
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [devOtp, setDevOtp] = useState("");
  const [signupToken, setSignupToken] = useState("");
  const [f, setF] = useState({ name: "", phone: "", role: wantsDsa ? "dsa" : "customer" });
  const [kyc, setKyc] = useState(EMPTY_KYC);
  const [files, setFiles] = useState({});
  const [docErr, setDocErr] = useState({}); // wrong file type or too big, per document
  const [agree, setAgree] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false); // the partner agreement
  const [agr, setAgr] = useState(null); // agreement text from the server
  const [signName, setSignName] = useState(""); // typed name = the signature
  const [signCode, setSignCode] = useState(""); // 6-digit code from the email
  const [signSent, setSignSent] = useState(false);
  const [signDev, setSignDev] = useState("");
  const [signWait, setSignWait] = useState(0);
  const [signErr, setSignErr] = useState("");
  const [signBusy, setSignBusy] = useState(false);
  const [tried, setTried] = useState(false); // true after the first press on Submit
  const [touched, setTouched] = useState({}); // text fields the person has already left
  const [reapply, setReapply] = useState(null); // set when a rejected partner applies again: { reason }
  const [wait, setWait] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  useEffect(() => {
    if (signWait <= 0) return;
    const t = setTimeout(() => setSignWait(signWait - 1), 1000);
    return () => clearTimeout(t);
  }, [signWait]);

  // the agreement text comes from the server, so the page and the signed copy always match
  useEffect(() => {
    if (stage !== "kyc" || agr) return;
    fetch("/api/auth/agreement").then((r) => r.json()).then((j) => setAgr(j.points ? j : null)).catch(() => setAgr(null));
  }, [stage, agr]);

  const existing = getSession();
  if (existing) return <Navigate to={portalFor(existing.user.role)} replace />;

  async function run(fn) {
    setErr(""); setBusy(true);
    try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  const finish = (token, user) => {
    saveSession(token, user);
    nav(portalFor(user.role), { replace: true });
  };

  const sendCode = (e) => {
    e?.preventDefault();
    run(async () => {
      const r = await api("/api/auth/email/request", { method: "POST", body: { email } });
      setDevOtp(r.dev_otp || "");
      setCode("");
      setWait(RESEND_WAIT);
      setStage("code");
    });
  };

  const verify = (e) => {
    e.preventDefault();
    run(async () => {
      const r = await api("/api/auth/email/verify", { method: "POST", body: { email, code } });
      if (r.new_user) { setSignupToken(r.signup_token); setStage("signup"); }
      else if (r.reapply) {
        // rejected partner: not logged in, can fix the KYC and apply again with the same email
        setSignupToken(r.signup_token);
        setReapply({ reason: r.reject_reason || "" });
        setF({ name: r.name || "", phone: r.phone || "", role: "dsa" });
        setStage("signup");
      }
      else finish(r.token, r.user);
    });
  };

  const signup = (e) => {
    e.preventDefault();
    if (f.role === "dsa") { setErr(""); setStage("kyc"); window.scrollTo(0, 0); return; } // partner: KYC comes next
    run(async () => {
      const r = await api("/api/auth/signup", { method: "POST", body: { signup_token: signupToken, ...f, ref } });
      finish(r.token, r.user);
    });
  };

  /* ---- KYC step ---- */
  const errors = validateKyc(kyc, files, agree, agreeTerms, { name: signName, code: signCode, expected: f.name, loaded: !!agr, sent: signSent });
  const errKeys = Object.keys(errors);
  const left = errKeys.filter((k) => k !== "gst").length;
  const done = Math.max(0, TOTAL_STEPS - left);
  const show = (k) => ((tried || touched[k]) ? errors[k] : undefined);
  const labelOf = (k) => (k.startsWith("doc_") ? DOC_FIELDS.find((d) => `doc_${d.key}` === k).label : LABEL[k]);

  const setK = (key, value) => setKyc((k) => ({ ...k, [key]: value }));
  const bind = (key, fmt = (v) => v) => ({
    id: `kx-${key}`,
    value: kyc[key],
    onChange: (e) => setK(key, fmt(e.target.value)),
    onBlur: () => setTouched((t) => ({ ...t, [key]: true })),
    "aria-invalid": !!show(key),
  });
  const upper = (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const digits = (v) => v.replace(/\D/g, "");

  const pickFile = (doc, file) => {
    if (!file) return;
    const ext = file.name.toLowerCase().split(".").pop();
    const allowed = doc.image ? ["jpg", "jpeg", "png"] : ["pdf", "jpg", "jpeg", "png"];
    if (!allowed.includes(ext)) { setDocErr((x) => ({ ...x, [doc.key]: `Only ${doc.image ? "JPG or PNG" : "PDF, JPG or PNG"} files are allowed` })); return; }
    if (file.size > MAX_FILE) { setDocErr((x) => ({ ...x, [doc.key]: `This file is ${kb(file.size)}. The maximum is 5 MB` })); return; }
    setDocErr((x) => ({ ...x, [doc.key]: "" }));
    setFiles((x) => ({ ...x, [doc.key]: file }));
  };

  const clearFile = (doc) => {
    setFiles((x) => ({ ...x, [doc.key]: null }));
    setDocErr((x) => ({ ...x, [doc.key]: "" }));
  };

  const goTo = (k) => {
    const el = document.getElementById(`kx-${k}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const target = el.matches("input,select,textarea,button") ? el : el.querySelector("button,input");
    if (target) target.focus({ preventScroll: true });
  };

  const sendSignCode = async () => {
    setSignErr(""); setSignBusy(true);
    try {
      const r = await api("/api/auth/sign/request", { method: "POST", body: { signup_token: signupToken } });
      setSignDev(r.dev_otp || ""); setSignSent(true); setSignCode(""); setSignWait(RESEND_WAIT);
    } catch (e) { setSignErr(e.message); } finally { setSignBusy(false); }
  };

  const submitKyc = (e) => {
    e.preventDefault();
    setTried(true);
    if (errKeys.length) { setErr(""); setTimeout(() => goTo(errKeys[0]), 50); return; }
    run(async () => {
      const fd = new FormData();
      fd.append("signup_token", signupToken);
      fd.append("name", f.name.trim());
      fd.append("phone", f.phone);
      if (ref) fd.append("ref", ref);
      Object.entries(kyc).forEach(([k, v]) => fd.append(k, v.trim()));
      fd.append("signed_name", signName.trim());
      fd.append("sign_code", signCode);
      fd.append("agreement_version", agr.version);
      DOC_FIELDS.forEach((d) => { if (files[d.key]) fd.append(d.field, files[d.key]); });
      await apiForm("/api/auth/signup/partner", fd);
      setStage("done");
      window.scrollTo(0, 0);
    });
  };

  const restart = () => {
    setStage("email"); setCode(""); setErr(""); setDevOtp("");
    setKyc(EMPTY_KYC); setFiles({}); setDocErr({}); setAgree(false); setAgreeTerms(false); setSignName(""); setSignCode(""); setSignSent(false); setSignDev(""); setSignWait(0); setSignErr(""); setTried(false); setTouched({});
    setReapply(null); setF({ name: "", phone: "", role: wantsDsa ? "dsa" : "customer" });
  };
  const staffNote = err.toLowerCase().includes("staff");

  return (
    <>
      <section className="phead">
        <div className="wrap">
          <h1>{wantsDsa ? "Become a partner" : "Log in or sign up"}</h1>
          <p>{wantsDsa ? "Sign up with your email. Our team approves every partner before the portal opens." : "No password needed. We email you a 6-digit code."}</p>
        </div>
      </section>

      <section className="band alt">
        <div className={`wrap ${stage === "kyc" ? "narrow-lg" : "narrow"}`}>
          {stage === "email" && (
            <form className="card" onSubmit={sendCode}>
              <h3>Enter your email</h3>
              <p>New here? We will set up your account after you verify the code.</p>
              <input autoFocus type="email" required autoComplete="email" inputMode="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" />
              <small>We will send a 6-digit code to this email.</small>
              <button className="btn" type="submit" disabled={busy || !email.includes("@")}>{busy ? "Sending..." : "Send code"}</button>
              {err && <p role="alert" className="err">{err}</p>}
            </form>
          )}

          {stage === "code" && (
            <form className="card" onSubmit={verify}>
              <h3>Enter the code sent to {email}</h3>
              <input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} aria-label="6-digit code" />
              {devOtp && <small>Dev mode code: <b>{devOtp}</b></small>}
              <button className="btn" type="submit" disabled={busy || code.length !== 6}>{busy ? "Checking..." : "Verify"}</button>
              {err && <p role="alert" className="err">{err}</p>}
              {staffNote && <p className="fine"><a href="/admin">Go to the staff login</a></p>}
              <div>
                <button type="button" className="link" disabled={busy || wait > 0} onClick={() => sendCode()}>
                  {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
                </button>
              </div>
              <button type="button" className="link" onClick={restart}>Use a different email</button>
            </form>
          )}

          {stage === "signup" && (
            <form className="card" onSubmit={signup}>
              {f.role === "dsa" && (
                <div className="stephead">
                  <span className="stepcount">Step 1 of 2</span>
                  <div className="stepbar"><i style={{ width: "50%" }} /></div>
                </div>
              )}
              {reapply ? (
                <>
                  <h3>Apply again</h3>
                  <p>{email} is verified. Your earlier partner application was not approved.</p>
                  {reapply.reason && <p className="kyc-note">Reason from our team: {reapply.reason}</p>}
                  <p>Check your details, fix what was wrong and send your KYC again.</p>
                </>
              ) : (
                <>
                  <h3>Create your account</h3>
                  <p>{email} is verified. Tell us a little about you.</p>
                  {ref && <p className="fine">Referral code: <b>{ref}</b></p>}
                </>
              )}
              <label>Your name
                <input required autoFocus minLength={2} maxLength={200} autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              </label>
              <label>Mobile number
                <input required type="tel" inputMode="numeric" maxLength={10} autoComplete="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, "") })} />
              </label>
              {!reapply && (
                <>
                  <p className="hint" id="role-label">I am joining as</p>
                  <div className="choices" role="group" aria-labelledby="role-label">
                    <button type="button" className={`opt${f.role === "customer" ? " on" : ""}`} aria-pressed={f.role === "customer"} onClick={() => setF({ ...f, role: "customer" })}>Customer</button>
                    <button type="button" className={`opt${f.role === "dsa" ? " on" : ""}`} aria-pressed={f.role === "dsa"} onClick={() => setF({ ...f, role: "dsa" })}>Partner (DSA)</button>
                  </div>
                </>
              )}
              {f.role === "dsa" && <p className="fine">Next, you will add your KYC details and documents. A partner account opens after our team approves it. We will email you.</p>}
              <button className="btn" type="submit" style={{ marginTop: 16 }} disabled={busy || f.name.trim().length < 2 || f.phone.length !== 10}>
                {f.role === "dsa" ? "Continue to KYC" : busy ? "Creating..." : "Create account"}
              </button>
              {err && <p role="alert" className="err">{err}</p>}
              <div><button type="button" className="link" onClick={restart}>Start again</button></div>
            </form>
          )}

          {stage === "kyc" && (
            <form className="card kx-card" onSubmit={submitKyc} noValidate>
              <div className="kx-head">
                <div className="stephead">
                  <span className="stepcount">Step 2 of 2</span>
                  <div className="stepbar"><i style={{ width: "100%" }} /></div>
                </div>
                <h3>{reapply ? "Update your KYC details" : "Partner KYC details"}</h3>
                <p>Only our team sees these details and documents. We use them to approve your partner account and to pay your commission.</p>
                {reapply?.reason && <p className="kyc-note">Reason from our team: {reapply.reason}</p>}
                <div className="kx-meter" aria-live="polite">
                  <span>{done} of {TOTAL_STEPS} done</span>
                  <div><i style={{ width: `${Math.round((done / TOTAL_STEPS) * 100)}%` }} /></div>
                </div>
              </div>

              <div className="kx-body">
                <Section n="1" title="Personal details">
                  <div className="kx-grid">
                    <Field id="kx-dob" label="Date of birth" hint="You must be 18 or older" error={show("dob")}>
                      <input type="date" min={MIN_DOB} max={MAX_DOB} autoComplete="bday" {...bind("dob")} />
                    </Field>
                    <Field id="kx-gender" label="Gender" error={show("gender")}>
                      <select {...bind("gender")}>
                        <option value="">Select</option>
                        {GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
                      </select>
                    </Field>
                    <Field id="kx-category" label="Category" hint="What best describes you?" error={show("category")}>
                      <select {...bind("category")}>
                        <option value="">Select</option>
                        {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </Field>
                    <Field id="kx-experience_years" label="Experience (years)" hint="Enter 0 if you are new" error={show("experience_years")}>
                      <input inputMode="numeric" maxLength={2} autoComplete="off" {...bind("experience_years", digits)} />
                    </Field>
                  </div>
                </Section>

                <Section n="2" title="Business details">
                  <div className="kx-grid">
                    <Field id="kx-firm_name" label="Firm or company name" full error={show("firm_name")}>
                      <input maxLength={200} autoComplete="organization" {...bind("firm_name")} />
                    </Field>
                    <Field id="kx-city" label="City" error={show("city")}>
                      <input maxLength={100} autoComplete="address-level2" {...bind("city")} />
                    </Field>
                    <Field id="kx-state" label="State" error={show("state")}>
                      <input maxLength={100} autoComplete="address-level1" {...bind("state")} />
                    </Field>
                  </div>
                </Section>

                <Section n="3" title="Address" sub="Your current address. Upload a document that shows it in the Documents section.">
                  <div className="kx-grid">
                    <Field id="kx-address" label="Full address" full error={show("address")}>
                      <textarea rows={3} maxLength={300} autoComplete="street-address" {...bind("address")} />
                    </Field>
                    <Field id="kx-pincode" label="Pincode" mono error={show("pincode")}>
                      <input inputMode="numeric" maxLength={6} autoComplete="postal-code" {...bind("pincode", digits)} />
                    </Field>
                    <Field id="kx-address_proof_type" label="Address proof you will upload" error={show("address_proof_type")}>
                      <select {...bind("address_proof_type")}>
                        <option value="">Select</option>
                        {ADDRESS_PROOFS.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </Field>
                  </div>
                </Section>

                <Section n="4" title="Identity">
                  <div className="kx-grid">
                    <Field id="kx-pan" label="PAN number" mono hint="For example ABCDE1234F" error={show("pan")}>
                      <input maxLength={10} autoComplete="off" {...bind("pan", upper)} />
                    </Field>
                    <Field id="kx-aadhaar_last4" label="Aadhaar number, last 4 digits" mono hint="We do not store the full number" error={show("aadhaar_last4")}>
                      <input inputMode="numeric" maxLength={4} autoComplete="off" {...bind("aadhaar_last4", digits)} />
                    </Field>
                    <Field id="kx-gst" label="GST number" optional mono full hint="Leave empty if you do not have one" error={show("gst")}>
                      <input maxLength={15} autoComplete="off" {...bind("gst", upper)} />
                    </Field>
                  </div>
                </Section>

                <Section n="5" title="Bank details" sub="Your commission will be paid to this account.">
                  <div className="kx-grid">
                    <Field id="kx-bank_holder" label="Account holder name" full error={show("bank_holder")}>
                      <input maxLength={200} autoComplete="off" {...bind("bank_holder")} />
                    </Field>
                    <Field id="kx-bank_account" label="Account number" mono error={show("bank_account")}>
                      <input inputMode="numeric" maxLength={18} autoComplete="off" {...bind("bank_account", digits)} />
                    </Field>
                    <Field id="kx-ifsc" label="IFSC code" mono hint="For example SBIN0001234" error={show("ifsc")}>
                      <input maxLength={11} autoComplete="off" {...bind("ifsc", upper)} />
                    </Field>
                  </div>
                </Section>

                <Section n="6" title="Documents" sub="PDF, JPG or PNG, up to 5 MB each.">
                  <div className="kx-docs">
                    {DOC_FIELDS.map((d) => (
                      <FileCard key={d.key} doc={d} file={files[d.key]} error={docErr[d.key] || show(`doc_${d.key}`)} onPick={pickFile} onClear={clearFile} />
                    ))}
                  </div>
                </Section>

                <Section n="7" title="Sign the partner agreement" sub="Read the agreement, then sign it online: type your name and enter the code we email you.">
                  {agr ? (
                    <details className="kx-agr">
                      <summary>{agr.title} <em>({agr.version})</em></summary>
                      <div className="kx-agr-text">
                        <p>{agr.intro}</p>
                        <ol>{agr.points.map((p, i) => <li key={i}>{p}</li>)}</ol>
                      </div>
                    </details>
                  ) : <p className="kx-hint">Loading the agreement...</p>}
                  <label id="kx-agree_terms" className={`kx-agree${show("agree_terms") ? " bad" : ""}`}>
                    <input type="checkbox" checked={agreeTerms} onChange={(e) => setAgreeTerms(e.target.checked)} />
                    <span>
                      I have read the Partner Agreement and I agree to it.
                      {show("agree_terms") && <span className="kx-err" role="alert" style={{ display: "block" }}>{errors.agree_terms}</span>}
                    </span>
                  </label>
                  <Field id="kx-sign_name" label="Your signature: type your full name" hint={`Type it exactly as in step 1: ${f.name.trim()}`} error={show("sign_name")}>
                    <input id="kx-sign_name" maxLength={200} autoComplete="off" value={signName} onChange={(e) => setSignName(e.target.value)} onBlur={() => setTouched((t) => ({ ...t, sign_name: true }))} aria-invalid={!!show("sign_name")} />
                  </Field>
                  <div className="kx-sign-code">
                    <button type="button" className="kx-btn" disabled={signBusy || signWait > 0 || busy} onClick={sendSignCode}>
                      {signBusy ? "Sending..." : signWait > 0 ? `Send again in ${signWait}s` : signSent ? "Send code again" : "Send code to my email"}
                    </button>
                    {signSent && <small>Code sent to {email}. It is valid for 10 minutes.</small>}
                    {signDev && <small>Dev mode code: <b>{signDev}</b></small>}
                  </div>
                  {signErr && <p role="alert" className="kx-err">{signErr}</p>}
                  <Field id="kx-sign_code" label="Signing code from your email" mono error={show("sign_code")}>
                    <input id="kx-sign_code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={signCode} onChange={(e) => setSignCode(digits(e.target.value))} onBlur={() => setTouched((t) => ({ ...t, sign_code: true }))} aria-invalid={!!show("sign_code")} />
                  </Field>
                </Section>

                <label id="kx-agree" className={`kx-agree${show("agree") ? " bad" : ""}`}>
                  <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
                  <span>
                    I confirm that these details and documents are mine and are correct.
                    {show("agree") && <span className="kx-err" role="alert" style={{ display: "block" }}>{errors.agree}</span>}
                  </span>
                </label>

                {tried && errKeys.length > 0 && (
                  <div className="kx-sum" role="alert">
                    <b>Please complete {errKeys.length === 1 ? "this" : `these ${errKeys.length}`} before you submit:</b>
                    <ul>{errKeys.map((k) => <li key={k}><button type="button" onClick={() => goTo(k)}>{labelOf(k)}</button></li>)}</ul>
                  </div>
                )}

                <div className="kx-submit">
                  <button className="btn" type="submit" disabled={busy}>{busy ? "Submitting..." : "Submit for approval"}</button>
                  <button type="button" className="back" disabled={busy} onClick={() => { setErr(""); setStage("signup"); window.scrollTo(0, 0); }}><span>←</span> Back</button>
                </div>
                {busy && <p className="kx-busy">Uploading your documents. Please wait, this can take a few seconds.</p>}
                {err && <p role="alert" className="err">{err}</p>}
              </div>
            </form>
          )}

          {stage === "done" && (
            <div className="card cdone" role="status">
              <span className="cdone-tick" aria-hidden="true">✓</span>
              <h3>Application submitted</h3>
              <p>Thank you, {f.name.trim()}. Our team will check your KYC details and documents.</p>
              <p>We will email you at {email} once your partner account is approved. You can log in after that.</p>
              <p>You signed the partner agreement online. A copy of it is in the email we sent you.</p>
              <Link className="btn" to="/" style={{ marginTop: 14 }}>Back to home</Link>
            </div>
          )}
        </div>
      </section>
    </>
  );
}