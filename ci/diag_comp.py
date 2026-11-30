"""Diagnosis (30 Nov 2026): the competitor + crisis run stalls on Windows ngspice 45.2 (0.5 s on the Mac) while every
variant without one of its parts runs in 1 s. Which solver option gets the stalling run through? 20 s each."""
import os, sys, time
os.environ["HOUSING_NGSPICE_TIMEOUT"] = "20"
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))
from housing import ngspice
from housing.bank_netlist import BANK_DEFAULTS, lines

L, _ = lines({**BANK_DEFAULTS, "competitor": 1})
text, _, _ = ngspice.translate(L)
for name, opt in [("trap (default)", ""), ("gear", " method=gear"), ("gear order 2", " method=gear maxord=2"), ("trap reltol 1e-4", " reltol=1e-4"),
                  ("trap trtol 1", " trtol=1"), ("gear reltol 1e-4", " method=gear reltol=1e-4"), ("trap reltol 2e-3", " reltol=2e-3")]:
    t2 = text.replace(".options method=trap", ".options method=trap" + opt) if "method=gear" not in opt else text.replace(".options method=trap", ".options" + opt)
    t = time.time(); vec, log = ngspice._run_text(t2); dt = time.time() - t
    tt = vec.get("time"); n = 0 if tt is None else tt.size
    print(f"::warning title=diag {name}::{dt:.1f} s, {n} points, end {0 if not n else tt[-1]:.1f}; {' | '.join(log[-2:])}", flush=True)
