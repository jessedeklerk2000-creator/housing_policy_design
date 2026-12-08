"""One money unit for the ALM model (7 Dec 2026, Jesse: 'I want one uniform unit, so everything in the model uses the same
units'). Applied to the bank's copy of the housing netlist only; the thesis netlist and the housing website are untouched.

THE UNIT: 1 model unit = EUR 8.81 bn, so that total Dutch residential mortgage debt is 100 (EUR 881.4 bn, DNB, first three
quarters of 2024: dnb.nl/en/statistics/dashboards/residential-mortgages). Flows are per year.

HOW: the CPB netlist's money flows were in its own, arbitrary proportions (income 259, imputed rent 87, savings 28.7 a
year against a mortgage debt of 100). Each money branch below gets its resistance and inductance multiplied by the same
factor f = old flow / target flow. At unchanged node voltages (the efforts: the price level at the investors' node, the
households' node) its current at rest is then the target, and its time constant L/R is unchanged. Node capacitors are
scaled with the change of the total conductance at their node, so each node keeps its time constant too. Sources that
are money flows are scaled to their target. Every change is listed in BRANCH, NODE, SOURCE and EXPR, and documented in
docs/ALM_UNITS.md, generated from these tables (docs()).
"""
from __future__ import annotations

import re

UNIT_BN = 8.814          # EUR bn per model unit (DNB: mortgage debt EUR 881.4 bn = 100 units)

# Target flows at rest (calm economy, no subsidy path), units a year, and where they come from
TARGET = {
    "income": (53.35, "CBS 2023: household disposable income EUR 470.3 bn (table 84493NED)"),
    "savings": (5.90, "CBS 2023: household savings ('vrije besparingen') EUR 52 bn"),
    "imputed_rent": (6.13, "CBS 2024 national accounts: imputed rent of owner-occupiers EUR 54 bn"),
    "rent": (3.00, "OPEN, Claude's estimate: about EUR 27 bn rent paid by tenants (no total found; Aedes: average social rent EUR 595 a month)"),
    "construction": (1.11, "CBS 2023: building costs of permitted new dwellings EUR 9.8 bn"),
    "maintenance": (4.32, "the rest of the investors' rent income at rest (CBS 2023: all investment in dwellings EUR 55.1 bn = 6.25 units, of which new build 1.11)"),
    "consumption": (39.37, "the rest of the households' budget at rest: income + savings interest - savings - rent - imputed rent"),
    "savings_interest": (1.02, "the bank's savings rate 1.5% (demo value) x household deposits 68"),
    "mortgage_interest": (3.70, "the bank's mortgage rate 3.7% (demo value) x mortgage debt 100"),
}
# CPB netlist flows at rest before the change (calm, no subsidy path; measured 7 Dec 2026)
OLD = {"income": 259.056, "savings": 28.694, "imputed_rent": 86.830, "rent": 25.062, "construction": 90.644, "maintenance": 20.215,
       "consumption": 123.470}
f = {k: OLD[k] / TARGET[k][0] for k in OLD}

# money branches: element -> the flow whose factor it takes (R and L x f, a capacitor inside the branch / f)
BRANCH = {
    "R12": "consumption", "L§Consumption": "consumption", "L14": "consumption",   # households -> firms (L§F_Consumption stays: coupled to F_loans, K = -1)
    "R18": "savings", "L8": "savings",                                            # households -> bank
    "R4": "imputed_rent", "R6": "imputed_rent", "L§Imputed_rent": "imputed_rent", "L§Gross_imputed_rent": "imputed_rent", "C2": "imputed_rent",
    "R5": "rent", "R3": "rent", "L§Rent": "rent", "L§Gross_rent": "rent", "C3": "rent",
    "R13": "construction", "L2": "construction",                                  # investors -> constructors (its current is the price carrier)
    "R9": "maintenance", "L1": "maintenance",
}
# node capacitors: total conductance at the node after / before (computed from the factors above)
_g13_old = 1 / 3 + 1 / 15 + 1 / (6.698 + 4.465) + 1 / (1.933 + 1.289)
_g13_new = 1 / (3 * f["consumption"]) + 1 / (15 * f["savings"]) + 1 / ((6.698 + 4.465) * f["rent"]) + 1 / ((1.933 + 1.289) * f["imputed_rent"])
_g7_old = 1 / 1 + 1 / 3 + 1 / (6.698 + 4.465) + 1 / (1.933 + 1.289)
_g7_new = 1 / f["construction"] + 1 / (3 * f["maintenance"]) + 1 / ((6.698 + 4.465) * f["rent"]) + 1 / ((1.933 + 1.289) * f["imputed_rent"])
NODE = {"C6": _g13_new / _g13_old, "C4": _g7_new / _g7_old, "R8": _g7_old / _g7_new}   # C x ratio; R8 (in series with C4) / ratio

# Price sensitivity of the investors' node (7 Dec 2026, Jesse: 'change the resistors'): the node conductance is raised by
# PRICE_SENS through the maintenance branch (R9 lower, its source V§Maintenance_costs higher, so the maintenance flow at
# rest stays 4.32 and the start stays at rest). PRICE_SENS calibrated to DNB 2023 (+2.5 pp mortgage rate -> house prices
# about -14% after five years), with no behavioural rate element (k_rate = 1). C4 x PRICE_SENS, R8 / PRICE_SENS: the node
# keeps its time constant.
PRICE_SENS = 1.45
V7 = 90.644                                                   # the investors' node voltage at rest (the price level)
_r9 = 3 * f["maintenance"]
R9_NEW = 1 / (1 / _r9 + (PRICE_SENS - 1) * _g7_new)
VM_NEW = V7 - TARGET["maintenance"][0] * R9_NEW
NODE["C4"] *= PRICE_SENS; NODE["R8"] /= PRICE_SENS

SOURCE = {   # money sources: value factor
    "Incomeactual": (TARGET["income"][0] / OLD["income"], "household income (its whole path)"),
    "I§Owner_occupied_subsidies": (1.01 / 24.01, "owner-occupier subsidy path: 1.01 units at the start = about EUR 8.9 bn, the mortgage interest deduction EUR 11.3 bn minus the eigenwoningforfait EUR 2.8 bn (2026 budget, cited in a TU Delft thesis; primary source to check); the CPB path's shape is kept"),
    "I§Rental_subsidies1": (0.45 / 4.0, "rental subsidy: 0.45 units = about EUR 4 bn huurtoeslag (Tweede Kamer kst-36608-6)"),
}
# behavioural expressions that read a rescaled current: give them the old size back, so their own calibration holds
EXPR = {"I(Rent)": f["rent"], "I(Imputed_rent)": f["imputed_rent"], "I(Construction_cost)": f["construction"]}


def _scale_value(line: str, k: float) -> str:
    t = line.split()
    t[3] = repr(float(t[3]) * k)
    return " ".join(t)


def _scale_pwl(line: str, k: float) -> str:
    head, _, rest = line.partition("(")
    nums = rest.rstrip(")").split()
    if head.split()[3].upper().startswith("PWL"):
        nums = [n if i % 2 == 0 else repr(float(n) * k) for i, n in enumerate(nums)]
    else:                                                  # PULSE(v1 v2 ...): scale the two levels
        nums = [repr(float(n) * k) if i < 2 else n for i, n in enumerate(nums)]
    return f"{head}({' '.join(nums)})"


def apply(lines: list[str]) -> list[str]:
    """The bank's copy of the housing netlist in model units (see the module docstring)."""
    out = []
    for l in lines:
        t = l.split()
        name = t[0] if t and not l.startswith(("*", ".")) else ""
        if name == "R9":
            l = f"R9 {t[1]} {t[2]} {R9_NEW!r}"
        elif name == "L1" and len(t) > 3:                    # keeps the branch time constant L/R
            l = _scale_value(l, f["maintenance"] * R9_NEW / _r9)
        elif name == "V§Maintenance_costs":
            l = re.sub(r"PULSE\(30 30 ", f"PULSE({VM_NEW!r} {VM_NEW!r} ", l)
        elif name in BRANCH and len(t) > 3:
            k = f[BRANCH[name]]
            l = _scale_value(l, 1 / k if name.startswith("C") else k)
        elif name in NODE and len(t) > 3:
            l = _scale_value(l, NODE[name])
        elif name in SOURCE:
            k = SOURCE[name][0]
            l = _scale_pwl(l, k) if "(" in l else _scale_value(l, k)
        elif name == "B§Construction":   # 0.002*delay(cc**0.6, 6): the factor goes outside, (a*cc)**0.6 = a**0.6 * cc**0.6
            l = l.replace("I=0.002*", f"I={0.002 * f['construction'] ** 0.6!r}*")   # (a product inside delay() stops ngspice's operating point)
        elif name.startswith("B") and "I=" in l.replace(" ", "") or name.startswith("B4"):
            for ref, k in EXPR.items():
                l = re.sub(re.escape(ref), f"({ref}*{k!r})", l, flags=re.I)
        out.append(l)
    return out


def docs() -> str:
    """docs/ALM_UNITS.md, the change log of the unit conversion (regenerate after any change here)."""
    rows = ["| Flow | Before (CPB netlist) | After (units/yr) | Old / target | Source |", "|---|---|---|---|---|"]
    for k, (v, src) in TARGET.items():
        rows.append(f"| {k} | {OLD.get(k, '–')} | {v} | {f[k]:.4g} |" if k in f else f"| {k} | – | {v} | – |")
        rows[-1] += f" {src} |"
    br = ["| Element | Factor | Why |", "|---|---|---|"] + [f"| {n} | {('1/' if n.startswith('C') else '×')}{f[k]:.4g} | branch of {k} |" for n, k in BRANCH.items() if n not in ("R9", "L1")]
    br += [f"| R9 | 3 → {R9_NEW:.4g} | maintenance branch, with the price sensitivity PRICE_SENS = {PRICE_SENS} (DNB 2023 rate effect) |",
           f"| L1 | ×{f['maintenance'] * R9_NEW / _r9:.4g} | keeps the maintenance branch's time constant L/R |",
           f"| V§Maintenance_costs | 30 → {VM_NEW:.4g} V | keeps the maintenance flow at rest at {TARGET['maintenance'][0]} |",
           f"| B§Construction | 0.002 → {0.002 * f['construction'] ** 0.6:.4g} | houses built per year unchanged: (a·cc)^0.6 = a^0.6·cc^0.6 |"]
    br += [f"| {n} | ×{v:.4g} | node {'capacitor' if n.startswith('C') else 'resistor in series with C4'}: keeps the node time constant |" for n, v in NODE.items()]
    br += [f"| {n} | ×{v:.4g} | {why} |" for n, (v, why) in SOURCE.items()]
    br += [f"| behavioural sources reading {r} | {r} × {k:.4g} | their own calibration keeps the old size |" for r, k in EXPR.items()]
    return "\n".join(rows) + "\n\n" + "\n".join(br) + "\n"
