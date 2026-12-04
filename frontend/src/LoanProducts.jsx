import { LOANS } from "./data.js";

export default function LoanProducts({ onCheck }) {
  return (
    <div>
      <h2>Loans we arrange</h2>
      <p className="lead">Five loan products. The eligibility checker tells you which ones fit your business.</p>
      <div className="lgrid">
        {LOANS.map((l) => (
          <article className="lcard" id={l.id} key={l.id}>
            <div className="lhead"><span className="badge">{l.name[0]}</span><h2>{l.name}</h2></div>
            <p>{l.about}</p>
            <div className="lcols">
              <div><h4>Best for</h4><p>{l.best}</p></div>
              <div><h4>Usually needed</h4><p>{l.docs}</p></div>
            </div>
            <button type="button" className="btn sm" onClick={onCheck}>Check eligibility</button>
          </article>
        ))}
      </div>
      <p className="fine">The exact requirements depend on the lender and your profile.</p>
    </div>
  );
}