import { useState } from "react";

const inr = (n) => Math.round(n).toLocaleString("en-IN");

export default function Emi() {
  const [amount, setAmount] = useState("10");
  const [rate, setRate] = useState("12");
  const [years, setYears] = useState("5");
  const P = Number(amount) * 100000, n = Number(years) * 12, r = Number(rate) / 1200;
  const ok = P > 0 && n > 0 && Number(rate) >= 0;
  const emi = !ok ? 0 : r === 0 ? P / n : (P * r * (1 + r) ** n) / ((1 + r) ** n - 1);

  return (
    <div className="card">
      <label>Loan amount (lakh)<input type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <label>Interest rate (% per year)<input type="number" min="0" step="any" value={rate} onChange={(e) => setRate(e.target.value)} /></label>
      <label>Tenure (years)<input type="number" min="0" step="any" value={years} onChange={(e) => setYears(e.target.value)} /></label>
      {ok ? (
        <div className="emi-out" aria-live="polite">
          <p>Monthly EMI</p><h3>Rs {inr(emi)}</h3>
          <p>Total interest: Rs {inr(emi * n - P)}</p>
          <p>Total payable: Rs {inr(emi * n)}</p>
        </div>
      ) : <p className="err">Enter an amount, rate and tenure above zero.</p>}
    </div>
  );
}