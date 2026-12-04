import { useEffect, useRef, useState } from "react";
import { MAX_MB, request, sizeText } from "./Documents.jsx";

const S = (type, title, hint, optional = false) => ({ type, title, hint, optional });

const AADHAAR = S("Aadhaar", "Aadhaar card", "A clear photo or scan of the owner's Aadhaar. Upload the front and back as one PDF, or as two files.");
const PAN = S("PAN", "PAN card", "PAN card of the owner or of the business.");
const PHOTO = S("Photo", "Passport size photo", "A recent photo of the applicant.", true);
const BANK = S("Bank statement", "Bank statements", "Your main business account, usually the last 6 to 12 months. You can upload more than one file.");
const GSTR = S("GST returns", "GST returns", "Your latest GST returns. You can upload more than one file.");
const ITR = S("ITR", "Income tax return (ITR)", "Your latest ITR with the computation of income.");
const PROOF = S("Business proof", "Business proof", "Registration certificate, GST certificate or shop licence.", true);
const STOCK = S("Stock and debtor details", "Stock and debtor details", "A statement of your current stock and the money your customers owe you.");
const PROP = S("Property papers", "Property papers", "Sale deed or title papers of the property you offer as security.");
const MACH = S("Machinery quotation", "Machinery quotation", "The supplier's quotation for the machinery you want to buy.");
const PROJ = S("Project report", "Project report", "Your plan for the new project, with costs and expected income.");
const PROMO = S("Promoter details", "Promoter details", "Details of the promoters or partners and what each of them will invest.");

const FLOWS = {
  "Business Loan": [AADHAAR, PAN, PHOTO, BANK, GSTR, ITR, PROOF],
  "CC / OD": [AADHAAR, PAN, PHOTO, BANK, GSTR, ITR, STOCK, PROOF],
  "LAP / LRD": [AADHAAR, PAN, PHOTO, PROP, BANK, ITR, PROOF],
  "Machinery Finance": [AADHAAR, PAN, PHOTO, MACH, BANK, GSTR, ITR, PROOF],
  "Project Funding": [AADHAAR, PAN, PHOTO, PROJ, PROMO, BANK, ITR, PROOF],
};

export default function DocWizard({ appId, loanType, token }) {
  const steps = FLOWS[loanType] || FLOWS["Business Loan"];
  const base = `/api/portal/applications/${appId}/documents`;

  const [list, setList] = useState(null);
  const [i, setI] = useState(0);
  const [file, setFile] = useState(null);
  const [inputKey, setInputKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const first = useRef(true);

  async function load() {
    try {
      const r = await (await request(base, token)).json();
      setList(r);
      if (first.current) {
        first.current = false;
        // start at the first step with nothing uploaded yet; if everything is done, show the checklist
        const idx = steps.findIndex((s) => !r.some((d) => d.doc_type === s.type));
        setI(idx === -1 ? steps.length : idx);
      }
    } catch (e) {
      setErr(e.message);
      setList([]);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [appId]);

  const go = (n) => { setErr(""); setFile(null); setInputKey((k) => k + 1); setI(n); };
  const filesOf = (s) => (list || []).filter((d) => d.doc_type === s.type);

  async function upload(step) {
    if (!file) return;
    if (file.size > MAX_MB * 1024 * 1024) { setErr(`File is too large. Maximum size is ${MAX_MB} MB.`); return; }
    setErr(""); setBusy(true);
    try {
      const form = new FormData();
      form.append("doc_type", step.type);
      form.append("file", file);
      await request(base, token, { method: "POST", body: form });
      setFile(null); setInputKey((k) => k + 1);
      await load();
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }

  async function view(d) {
    setErr("");
    const w = window.open("", "_blank");
    try {
      const res = await request(`/api/documents/${d.id}/file`, token);
      const url = URL.createObjectURL(await res.blob());
      if (w) { w.location.href = url; }
      else { const a = document.createElement("a"); a.href = url; a.download = d.filename; a.click(); }
    } catch (x) {
      if (w) w.close();
      setErr(x.message);
    }
  }

  async function remove(d) {
    if (!window.confirm(`Remove ${d.filename}?`)) return;
    setErr("");
    try {
      await request(`/api/portal/documents/${d.id}`, token, { method: "DELETE" });
      await load();
    } catch (x) {
      setErr(x.message);
    }
  }

  if (list === null) return <p>Loading...</p>;

  /* ---------------------------------------------------------- checklist */
  if (i >= steps.length) {
    const required = steps.filter((s) => !s.optional);
    const missing = required.filter((s) => !filesOf(s).length);
    return (
      <div>
        <h3>Your documents</h3>
        {missing.length === 0
          ? <p className="ok" role="status">All required documents are uploaded. Our team will review them and contact you if anything else is needed.</p>
          : <p>{required.length - missing.length} of {required.length} required documents uploaded. Please upload the rest so we can process your application.</p>}
        {steps.map((s, n) => {
          const count = filesOf(s).length;
          return (
            <div key={s.type} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "10px 0", borderTop: "1px solid #e3ece3" }}>
              <div>
                <b>{count ? "✓" : "○"} {s.title}</b>{s.optional && <small> (optional)</small>}
                <br />
                <small>{count ? `${count} file${count > 1 ? "s" : ""} uploaded` : "Not uploaded yet"}</small>
              </div>
              <button type="button" className={count ? "btn sm ghost" : "btn sm"} onClick={() => go(n)}>{count ? "View or add more" : "Upload"}</button>
            </div>
          );
        })}
        {err && <p role="alert" className="err">{err}</p>}
        <button type="button" className="back" onClick={() => go(steps.length - 1)}><span aria-hidden="true">←</span> Back</button>
      </div>
    );
  }

  /* --------------------------------------------------------------- step */
  const step = steps[i];
  const mine = filesOf(step);
  const isLast = i + 1 === steps.length;

  return (
    <div>
      <div className="stephead">
        <span className="stepcount">Step {i + 1} of {steps.length}</span>
        <div className="stepbar" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={i + 1} aria-label={`Step ${i + 1} of ${steps.length}`}>
          <i style={{ width: `${((i + 1) / steps.length) * 100}%` }} />
        </div>
      </div>

      <h3 className="qtitle">{step.title}{step.optional && <small> (optional)</small>}</h3>
      <p className="hint">{step.hint}</p>

      {mine.map((d) => (
        <div key={d.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "10px 0", borderTop: "1px solid #e3ece3" }}>
          <div>
            <b>✓ {d.filename}</b>
            <br />
            <small>{sizeText(d.size)} uploaded</small>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn sm ghost" onClick={() => view(d)}>View</button>
            <button type="button" className="btn sm danger" onClick={() => remove(d)}>Remove</button>
          </div>
        </div>
      ))}

      <div style={{ display: "grid", gap: 10, margin: "14px 0" }}>
        <input key={inputKey} type="file" accept=".pdf,.jpg,.jpeg,.png" aria-label={`Choose file for ${step.title}`} onChange={(e) => setFile(e.target.files?.[0] || null)} />
        <small>PDF, JPG or PNG, up to {MAX_MB} MB</small>
        <div>
          <button type="button" className="btn sm" disabled={busy || !file} onClick={() => upload(step)}>
            {busy ? "Uploading..." : mine.length ? "Upload another file" : "Upload"}
          </button>
        </div>
      </div>

      {err && <p role="alert" className="err">{err}</p>}

      <div className="cta" style={{ marginTop: 8 }}>
        <button type="button" className={mine.length ? "btn" : "btn ghost"} onClick={() => go(i + 1)}>
          {mine.length ? (isLast ? "Finish" : "Continue") : "Skip for now"}
        </button>
      </div>

      {i > 0 && <button type="button" className="back" onClick={() => go(i - 1)}><span aria-hidden="true">←</span> Back</button>}
    </div>
  );
}