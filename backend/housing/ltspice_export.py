"""LTspice export of the coupled housing + bank netlist (7 Dec 2026, Jesse: 'I want to copy it and paste it into LTspice').

The bank rows use idt() and ddt() inside behavioural sources. LTspice evaluates those as functions, and with ~60 of them
in feedback loops its first time step fails ("time step too small" at t = 0, tested 7 Dec 2026). ngspice never sees them:
ngspice.py turns each one into a small circuit. This module writes the same circuits in LTspice syntax, so the export is
a plain circuit:
  idt(x, ic)  ->  B<k> 0 <k> I=x   (the inflow as a current)
                  C<k> <k> 0 1     (a 1 F capacitor: its voltage is the stock, V = start + integral of the inflow)
                  R<k> <k> 0 1e15  (DC path for the operating point)
                  .ic V(<k>)=ic    (the start value, held during the operating point)
  ddt(x)      ->  B<k> 0 <k> I=x, L<k> <k> 0 1, R<k> <k> 0 1e3: V = dx/dt (filtered over 1 ms, as in ngspice.py)
Every stock of the bank (book, deposits, equity, vintages, ...) is then a capacitor charged by its inflow.
"""
from __future__ import annotations

import re


def _split_args(s: str) -> list[str]:
    out, depth, cur = [], 0, ""
    for ch in s:
        if ch == "," and depth == 0:
            out.append(cur); cur = ""; continue
        depth += ch == "("; depth -= ch == ")"
        cur += ch
    return out + [cur]


def _rewrite(expr: str, fn: str, make) -> str:
    """Replace every fn( ... ) call by make(args), innermost first."""
    pat = re.compile(rf"\b{fn}\(", re.I)
    while True:
        hits = list(pat.finditer(expr))
        if not hits:
            return expr
        m = hits[-1]                     # the last opening call holds no unprocessed call of its own
        i, depth = m.end(), 1
        while depth:
            depth += expr[i] == "("; depth -= expr[i] == ")"; i += 1
        expr = expr[:m.start()] + make(_split_args(expr[m.end():i - 1])) + expr[i:]


def export(lines: list[str], title: str = "coupled housing + bank netlist") -> str:
    extra: list[str] = []
    ics: list[str] = []
    n = [0]

    def new(prefix: str) -> str:
        n[0] += 1
        return f"{prefix}{n[0]}"

    def idt(a: list[str]) -> str:
        k = new("xint"); ic = a[1].strip() if len(a) > 1 else "0"
        extra.extend([f"B{k} 0 {k} I={a[0]}", f"C{k} {k} 0 1", f"R{k} {k} 0 1e15"]); ics.append(f"V({k})={ic}")
        return f"V({k})"

    def ddt(a: list[str]) -> str:
        k = new("xddt")
        extra.extend([f"B{k} 0 {k} I={a[0]}", f"L{k} {k} 0 1", f"R{k} {k} 0 1e3"])
        return f"V({k})"

    # Signal sources (a B current source shorted 0-0 or onto one node, read elsewhere as I(name)) become voltage sources on
    # their own node, read as V(node): a value, not a branch current in the loops. ngspice.py does the same.
    sig: dict[str, str] = {}
    for l in lines:
        t = l.split()
        if len(t) > 3 and t[0][0].upper() == "B" and (t[1] == t[2] or (t[1] == "0" and t[2] == "0")) and re.match(r"I\s*=", t[3], re.I):
            ref = t[0][2:] if t[0].startswith("B§") else t[0]
            sig[ref.lower()] = "s_" + re.sub(r"\W", "_", ref.lower())
    refpat = re.compile(r"\bI\(\s*([A-Za-z0-9_§]+)\s*\)", re.I) if sig else None
    to_v = lambda s: refpat.sub(lambda m: f"V({sig[m.group(1).lower()]})" if m.group(1).lower() in sig else m.group(0), s) if refpat else s

    out = [f"* {title} (LTspice export: integrators as 1 F capacitors, signal sources as voltage nodes; see backend/housing/ltspice_export.py)"]
    for l in lines:
        if l.startswith(".backanno") or l.strip() == ".end":
            continue
        if l.startswith("*") and re.search(r"/Users/|[A-Za-z]:\\|/home/", l):   # no local file paths in a public download
            continue
        if l.strip() and not l.startswith(("*", ".")):
            t = l.split(None, 3)
            ref = (t[0][2:] if t[0].startswith("B§") else t[0]).lower()
            if ref in sig:
                l = f"{t[0]} {sig[ref]} 0 V={re.sub(r'^I\s*=', '', t[3], flags=re.I)}"
            l = to_v(l)
            if "idt(" in l.lower() or "ddt(" in l.lower():
                l = _rewrite(_rewrite(l, "idt", idt), "ddt", ddt)
        out.append(l)
    tran = next((i for i, l in enumerate(out) if l.startswith(".tran")), len(out))
    out[tran:tran] = extra + ([".ic " + " ".join(ics)] if ics else [])
    return "\n".join(out + [".end"]) + "\n"
