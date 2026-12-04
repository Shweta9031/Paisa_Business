import { useCallback, useEffect, useState } from "react";
import { api, getSession } from "./api.js";

const PURPOSES = ["Loan guidance", "Document help", "Application follow-up", "Other"];
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const time12 = (s) => { const [h, m] = s.split(":").map(Number); return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`; };
const prettyDate = (s) => new Date(`${s}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

// same look for every box in this form
const fieldStyle = {
  width: "100%",
  boxSizing: "border-box",
  padding: "14px 16px",
  border: "1px solid #c9d6cf",
  borderRadius: 12,
  font: "inherit",
  background: "#fff",
  color: "inherit",
};
const labelStyle = { display: "grid", gap: 6, fontWeight: 600 };

export default function Appointments({ user }) {
  const token = getSession()?.token;
  const [date, setDate] = useState("");
  const [slots, setSlots] = useState(null); // null = no date picked yet / loading
  const [slot, setSlot] = useState("");
  const [purpose, setPurpose] = useState(PURPOSES[0]);
  const [phone, setPhone] = useState(user?.phone || "");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [list, setList] = useState(null);

  const loadList = useCallback(() => {
    api("/api/portal/appointments", { token })
      .then(setList)
      .catch((e) => setErr(e.message));
  }, [token]);

  const loadSlots = useCallback((d) => {
    if (!d) { setSlots(null); return; }
    setSlots(null);
    api(`/api/portal/appointments/slots?date=${d}`, { token })
      .then((r) => setSlots(r.slots))
      .catch((e) => { setSlots([]); setErr(e.message); });
  }, [token]);

  useEffect(() => { loadList(); }, [loadList]);

  function pickDate(d) {
    setDate(d); setSlot(""); setErr(""); setMsg("");
    loadSlots(d);
  }

  async function submit(e) {
    e.preventDefault();
    setErr(""); setMsg("");
    if (!date || !slot) { setErr("Please choose both a date and a time slot."); return; }
    setBusy(true);
    try {
      await api("/api/portal/appointments", {
        method: "POST", token,
        body: { appt_date: date, slot, purpose, phone, note },
      });
      setMsg(`Your appointment is booked for ${prettyDate(date)} at ${time12(slot)}. Our team will call you on ${phone}.`);
      setSlot(""); setNote("");
      loadSlots(date);
      loadList();
    } catch (x) {
      setErr(x.message);
      loadSlots(date);
    } finally {
      setBusy(false);
    }
  }

  async function cancel(a) {
    if (!window.confirm(`Cancel your appointment on ${prettyDate(a.appt_date)} at ${time12(a.slot)}?`)) return;
    try {
      await api(`/api/portal/appointments/${a.id}`, { method: "PATCH", token });
      setMsg("Your appointment has been cancelled.");
      loadList();
      if (date) loadSlots(date);
    } catch (x) {
      setErr(x.message);
    }
  }

  const canCancel = (a) => a.status === "Booked" || a.status === "Confirmed";

  return (
    <>
      <div className="card">
        <h2>Book an appointment</h2>
        <p className="lead">Pick a day and time that suits you. Our team will call you on your phone.</p>
        <p className="fine">Timings: Monday to Saturday, 10:00 AM to 6:00 PM. Closed on Sunday.</p>

        <form onSubmit={submit} style={{ display: "grid", gap: 18, marginTop: 16 }}>
          <label style={labelStyle}>Date
            <input style={fieldStyle} type="date" required value={date} min={iso(inDays(0))} max={iso(inDays(30))} onChange={(e) => pickDate(e.target.value)} />
          </label>

          {date && (
            <div>
              <p style={{ margin: "0 0 8px", fontWeight: 600 }}>Time slot</p>
              {slots === null && <p className="fine">Loading slots...</p>}
              {slots && slots.length === 0 && <p className="fine">No slots are available on this day. Please choose another date.</p>}
              {slots && slots.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {slots.map((s) => (
                    <button key={s} type="button" aria-pressed={slot === s} className={slot === s ? "btn sm" : "btn sm ghost"} onClick={() => setSlot(s)}>
                      {time12(s)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <label style={labelStyle}>Purpose of the call
            <select style={fieldStyle} value={purpose} onChange={(e) => setPurpose(e.target.value)}>
              {PURPOSES.map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>

          <label style={labelStyle}>Phone number (we will call you on this)
            <input style={fieldStyle} type="tel" required inputMode="numeric" maxLength={10} pattern="[6-9][0-9]{9}" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} />
          </label>

          <label style={labelStyle}>Note (optional)
            <textarea style={{ ...fieldStyle, resize: "vertical", minHeight: 96 }} rows={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What would you like to discuss?" />
          </label>

          <div>
            <button className="btn" type="submit" disabled={busy}>{busy ? "Booking..." : "Book appointment"}</button>
          </div>
          {msg && <p role="status" className="fine">{msg}</p>}
          {err && <p role="alert" className="err">{err}</p>}
        </form>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h2>My appointments</h2>
        {list === null && <p className="fine">Loading...</p>}
        {list && list.length === 0 && <p className="fine">You have no appointments yet.</p>}
        {list && list.length > 0 && (
          <div className="adm-table">
            <table>
              <thead><tr><th>Date</th><th>Time</th><th>Purpose</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id} className={canCancel(a) ? "" : "adm-done"}>
                    <td>{prettyDate(a.appt_date)}</td>
                    <td>{time12(a.slot)}</td>
                    <td>{a.purpose}{a.note && <><br /><small>{a.note}</small></>}</td>
                    <td>{a.status}</td>
                    <td>{canCancel(a) && <button type="button" className="btn sm danger" onClick={() => cancel(a)}>Cancel</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}