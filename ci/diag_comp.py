"""Diagnosis (30 Nov 2026): which part makes the competitor + crisis run stall on Windows ngspice 45.2 (0.5 s on the Mac).
Runs the variant with one new part switched off at a time, 20 s each, and prints the results as GitHub annotations."""
import os, sys, time
os.environ.setdefault("HOUSING_NGSPICE_TIMEOUT", "20")
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
from housing import ngspice
from housing.bank_netlist import BANK_DEFAULTS, lines

def run(name, over, edit=lambda L: L):
    L, _ = lines({**BANK_DEFAULTS, **over}); L = edit(L)
    text, _, _ = ngspice.translate(L); t = time.time(); vec, log = ngspice._run_text(text); dt = time.time() - t
    tt = vec.get("time"); n = 0 if tt is None else tt.size
    print(f"::warning title=diag {name}::{dt:.1f} s, {n} points, end {0 if not n else tt[-1]:.1f}; {' | '.join(log[-2:])}", flush=True)

AW = "*(1-u(I(bk_rmc_fl)-I(bk_rmc_in))*u(-I(bk_t1c_err)))"
run("A competitor + crisis (as the test)", {"competitor": 1})
run("B calm", {"competitor": 1, "funding_cut": 0, "premium_pp": 0})
run("C no firm loans at the competitor", {"competitor": 1, "comp_Lf0": 0})
run("D no switching at reset", {"competitor": 1, "T_fix": 1e6})
run("E no anti-windup gate", {"competitor": 1}, lambda L: [l.replace(AW, "") for l in L])
run("F borrowing room at My Bank's rate", {"competitor": 1}, lambda L: [l.replace("I(bk_rnew)", "I(bk_rm)") for l in L])
run("G funding cut only", {"competitor": 1, "premium_pp": 0})
run("H premium only", {"competitor": 1, "funding_cut": 0})
run("I at rest, crisis on", {"competitor": 1, "comp_gap_pp": 0, "comp_t1_target_pct": 0})
