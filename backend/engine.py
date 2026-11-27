"""PB Eligibility Engine v1 (rule-based). Amounts in Rs lakh unless noted."""

# PLACEHOLDER policies. Replace with real bank policy sheets from the client.
BANKS = [
    {"name": "Bank A", "products": ["business_loan", "cc_od"], "min_turnover": 20, "min_vintage": 2, "min_cibil": 700},
    {"name": "Bank B", "products": ["lap_lrd", "machinery", "project"], "min_turnover": 50, "min_vintage": 3, "min_cibil": 680},
    {"name": "NBFC C", "products": ["business_loan", "lap_lrd", "cc_od"], "min_turnover": 12, "min_vintage": 2, "min_cibil": 650},
]

PRODUCT_NAMES = {
    "cc_od": "CC / OD (Working Capital)",
    "lap_lrd": "LAP / LRD",
    "machinery": "Machinery Finance",
    "project": "Project Funding",
    "business_loan": "Business Loan",
}


def slab(value, steps):
    """steps: [(min_value, points), ...] highest first."""
    for threshold, points in steps:
        if value >= threshold:
            return points
    return 0


def score(d):
    debt_ratio = (d["existing_emi"] * 12) / max(d["net_profit"], 0.1)
    bank_ratio = d["avg_balance"] / max(d["turnover"] / 12, 0.1)
    parts = {
        "Turnover": slab(d["turnover"], [(100, 20), (50, 16), (20, 12), (10, 8), (0, 4)]),
        "Existing debt": 15 if debt_ratio < 0.2 else 11 if debt_ratio < 0.4 else 6 if debt_ratio < 0.6 else 2,
        "Banking": slab(bank_ratio, [(0.3, 15), (0.15, 11), (0.05, 6), (0, 2)]),
        "Profitability": slab(d["net_profit"] / max(d["turnover"], 0.1), [(0.12, 15), (0.07, 11), (0.03, 6), (0, 2)]),
        "Credit behaviour": slab(d["cibil"], [(750, 15), (700, 11), (650, 7), (0, 2)]),
        "Business vintage": slab(d["vintage_years"], [(5, 10), (3, 8), (2, 5), (0, 2)]),
        "Collateral": {"property": 10, "machinery": 6, "none": 0}[d["collateral"]],
    }
    return sum(parts.values()), parts


def match_products(d, banking_points):
    out = []
    if d["purpose"] == "working_capital":
        out.append("cc_od")
    if d["collateral"] == "property":
        out.append("lap_lrd")
    if d["purpose"] == "machinery":
        out.append("machinery")
    if d["purpose"] == "new_project":
        out.append("project")
    if d["gst_filed"] and banking_points >= 11:
        out.append("business_loan")
    return out


def evaluate(d):
    total, parts = score(d)
    products = match_products(d, parts["Banking"])
    banks = [
        {"bank": b["name"], "products": [PRODUCT_NAMES[p] for p in products if p in b["products"]]}
        for b in BANKS
        if d["turnover"] >= b["min_turnover"] and d["vintage_years"] >= b["min_vintage"]
        and d["cibil"] >= b["min_cibil"] and any(p in b["products"] for p in products)
    ]
    band = "Strong" if total >= 70 else "Moderate" if total >= 50 else "Low"
    amount = min(d["funding_required"], round(d["turnover"] * 0.3 * total / 100, 1))
    return {
        "score": total, "band": band, "breakdown": parts,
        "products": [PRODUCT_NAMES[p] for p in products],
        "banks": banks, "approx_amount_lakh": amount,
    }
