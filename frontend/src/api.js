// Shared helpers for customer and DSA logins (staff/admin keep their own login in Admin.jsx).
const KEY = "pb_user";

export function getSession() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    return s && s.token && s.user ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(token, user) {
  try { localStorage.setItem(KEY, JSON.stringify({ token, user })); } catch { /* storage blocked */ }
}

export function clearSession() {
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}

export const portalFor = (role) => (role === "dsa" ? "/dsa" : role === "customer" ? "/dashboard" : "/admin");

function errorFrom(json) {
  let msg = "Please check your details and try again.";
  if (typeof json.detail === "string") msg = json.detail;
  else if (Array.isArray(json.detail) && json.detail[0]) {
    const d = json.detail[0];
    msg = `${(d.loc || []).slice(1).join(" ")}: ${d.msg}`;
  }
  return new Error(msg);
}

export async function api(path, { method = "GET", body, token } = {}) {
  const res = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = errorFrom(json);
    e.status = res.status;
    throw e;
  }
  return json;
}

// Same as api(), for a form with files (FormData). The browser sets the Content-Type itself.
export async function apiForm(path, form, { token } = {}) {
  const res = await fetch(path, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = errorFrom(json);
    e.status = res.status;
    throw e;
  }
  return json;
}

// Downloads a file (for example an Excel report) with the login token and saves it in the browser.
export async function apiDownload(path, { token, filename = "download" } = {}) {
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const json = await res.json().catch(() => ({}));
    const e = errorFrom(json);
    e.status = res.status;
    throw e;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}