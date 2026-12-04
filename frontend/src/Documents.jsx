import { useEffect, useState } from "react";

const DOC_TYPES = [
  "Aadhaar", "PAN", "Photo", "Bank statement", "GST certificate", "GST returns", "ITR",
  "Business proof", "Property papers", "Machinery quotation", "Project report", "Stock and debtor details", "Promoter details", "Other",
];
export const MAX_MB = 5;

export const sizeText = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const dateText = (iso) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// fetch that returns the raw response and turns server errors into readable messages
export async function request(path, token, options = {}) {
  const res = await fetch(path, { ...options, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    let msg = "Something went wrong. Please try again.";
    if (typeof json.detail === "string") msg = json.detail;
    else if (Array.isArray(json.detail) && json.detail[0]) msg = json.detail[0].msg;
    throw new Error(msg);
  }
  return res;
}

// mode "customer": can upload and remove. mode "admin": can only view.
export default function Documents({ appId, token, mode = "customer" }) {
  const admin = mode === "admin";
  const base = admin ? `/api/applications/${appId}/documents` : `/api/portal/applications/${appId}/documents`;

  const [list, setList] = useState(null);
  const [type, setType] = useState("");
  const [file, setFile] = useState(null);
  const [inputKey, setInputKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const load = () =>
    request(base, token)
      .then((r) => r.json())
      .then((r) => { setList(r); })
      .catch((e) => { setErr(e.message); setList([]); });

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [appId]);

  async function upload(e) {
    e.preventDefault();
    if (!file || !type) return;
    if (file.size > MAX_MB * 1024 * 1024) { setErr(`File is too large. Maximum size is ${MAX_MB} MB.`); return; }
    setErr(""); setBusy(true);
    try {
      const form = new FormData();
      form.append("doc_type", type);
      form.append("file", file);
      await request(base, token, { method: "POST", body: form });
      setFile(null); setType(""); setInputKey((k) => k + 1);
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

  return (
    <div>
      {!admin && (
        <form onSubmit={upload} style={{ display: "grid", gap: 10, marginBottom: 16 }}>
          <label>Document type
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Select a document type</option>
              {DOC_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label>File (PDF, JPG or PNG, up to {MAX_MB} MB)
            <input key={inputKey} type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => setFile(e.target.files?.[0] || null)} />
          </label>
          <div>
            <button className="btn sm" type="submit" disabled={busy || !file || !type}>{busy ? "Uploading..." : "Upload"}</button>
          </div>
        </form>
      )}

      {err && <p role="alert" className="err">{err}</p>}

      {list === null && <p>Loading...</p>}
      {list && !list.length && <p className="fine">{admin ? "The customer has not uploaded any documents yet." : "No documents uploaded yet."}</p>}
      {list && list.map((d) => (
        <div key={d.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "10px 0", borderTop: "1px solid #e3ece3" }}>
          <div>
            <b>{d.doc_type}</b>
            <br />
            <small>{d.filename} · {sizeText(d.size)} · {dateText(d.created_at)}</small>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="button" className="btn sm ghost" onClick={() => view(d)}>View</button>
            {!admin && <button type="button" className="btn sm danger" onClick={() => remove(d)}>Remove</button>}
          </div>
        </div>
      ))}
    </div>
  );
}