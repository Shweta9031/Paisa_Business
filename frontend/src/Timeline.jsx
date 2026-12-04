import { useEffect, useState } from "react";
import { api } from "./api.js";

const when = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export default function Timeline({ appId, token }) {
  const [items, setItems] = useState(null);

  useEffect(() => {
    api(`/api/portal/applications/${appId}/history`, { token })
      .then(setItems)
      .catch(() => setItems([]));
  }, [appId, token]);

  if (!items) return <p className="fine">Loading timeline...</p>;

  const rows = [...items].reverse(); // newest first
  return (
    <ol className="tl" aria-label={`Status history for application ${appId}`}>
      {rows.map((r, i) => (
        <li key={r.id + "-" + i} className={i === 0 ? "tl-now" : ""}>
          <i aria-hidden="true" />
          <div>
            <b>{r.new_status}</b>
            <small>{when(r.created_at)}</small>
            {r.note && <p>{r.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}