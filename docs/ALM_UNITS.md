> **NOT ACTIVE (7 Dec 2026, late evening).** This unit conversion was taken out of the ALM model before the bank demo:
> it flattened the dynamics Jesse needed. The code is kept in `backend/housing/units.py` (not imported) for later. The
> model in use is the 3 Dec 2026 core (`9971cb6`) plus: the savings port into the deposits (households spend their extra
> savings over ~10 years), firm lending that follows firms' sales, lending supply that reacts to funding *lost* and is
> capped at 1, the subsidy split 90% to the rent flow (`imp_split` 0.10), a subsidy slider of ±60, a shock-strength knob
> (`shock_gain`, ×1–×5 on the crisis credit cut and the Covid shock), gross mortgage lending on the canvas, and the
> 1-ohm load on the crisis clock for LTspice.

# ALM model in one money unit (7 Dec 2026)

Change log of the unit conversion of the ALM model (bank mode). Requested by Jesse on 7 Dec 2026: "one uniform unit, so
everything in the model uses the same units", broad strokes, not fitted further. Only the bank's copy of the housing
netlist changes; the thesis netlist (`model/19okt_housing_market.net`) and the housing website are untouched.

## The unit

**1 model unit = €8.81 bn**, so that Dutch residential mortgage debt is 100 (€881.4 bn, DNB, first three quarters of 2024).
Flows are per year. The bank's book was already 100, so the bank keeps its scale; the CPB part is brought to it.

## Why

The CPB netlist's money flows were in their own proportions: household income 259, imputed rent 87, savings 28.7 a year,
against a mortgage debt of 100. Real proportions are about 53, 6 and 6. So a subsidy step of 20 was 20 times all
Dutch owner-occupier subsidies, and the bank's books hardly moved because the CPB part was far larger than the bank.

## How (backend/housing/units.py)

Every money branch gets its resistance and inductance multiplied by one factor f = old flow / target flow. At unchanged
node voltages (the price level at the investors' node, the households' node) its current at rest is then the target,
and its time constant L/R is unchanged. Node capacitors scale with the total conductance at their node, so nodes keep
their time constants. Money sources are scaled to their targets. Behavioural sources that read a rescaled current get
the old size back, so their own calibration holds. The tables below are generated from the code (`units.docs()`).

| Flow | Before (CPB netlist) | After (units/yr) | Old / target | Source |
|---|---|---|---|---|
| income | 259.056 | 53.35 | 4.856 | CBS 2023: household disposable income EUR 470.3 bn (table 84493NED) |
| savings | 28.694 | 5.9 | 4.863 | CBS 2023: household savings ('vrije besparingen') EUR 52 bn |
| imputed_rent | 86.83 | 6.13 | 14.16 | CBS 2024 national accounts: imputed rent of owner-occupiers EUR 54 bn |
| rent | 25.062 | 3.0 | 8.354 | OPEN, Claude's estimate: about EUR 27 bn rent paid by tenants (no total found; Aedes: average social rent EUR 595 a month) |
| construction | 90.644 | 1.11 | 81.66 | CBS 2023: building costs of permitted new dwellings EUR 9.8 bn |
| maintenance | 20.215 | 4.32 | 4.679 | the rest of the investors' rent income at rest (CBS 2023: all investment in dwellings EUR 55.1 bn = 6.25 units, of which new build 1.11) |
| consumption | 123.47 | 39.37 | 3.136 | the rest of the households' budget at rest: income + savings interest - savings - rent - imputed rent |
| savings_interest | – | 1.02 | – | the bank's savings rate 1.5% (demo value) x household deposits 68 |
| mortgage_interest | – | 3.7 | – | the bank's mortgage rate 3.7% (demo value) x mortgage debt 100 |

| Element | Factor | Why |
|---|---|---|
| R12 | ×3.136 | branch of consumption |
| L§Consumption | ×3.136 | branch of consumption |
| L14 | ×3.136 | branch of consumption |
| R18 | ×4.863 | branch of savings |
| L8 | ×4.863 | branch of savings |
| R4 | ×14.16 | branch of imputed_rent |
| R6 | ×14.16 | branch of imputed_rent |
| L§Imputed_rent | ×14.16 | branch of imputed_rent |
| L§Gross_imputed_rent | ×14.16 | branch of imputed_rent |
| C2 | 1/14.16 | branch of imputed_rent |
| R5 | ×8.354 | branch of rent |
| R3 | ×8.354 | branch of rent |
| L§Rent | ×8.354 | branch of rent |
| L§Gross_rent | ×8.354 | branch of rent |
| C3 | 1/8.354 | branch of rent |
| R13 | ×81.66 | branch of construction |
| L2 | ×81.66 | branch of construction |
| R9 | 3 → 8.098 | maintenance branch, with the price sensitivity PRICE_SENS = 1.45 (DNB 2023 rate effect) |
| L1 | ×2.699 | keeps the maintenance branch's time constant L/R |
| V§Maintenance_costs | 30 → 55.66 V | keeps the maintenance flow at rest at 4.32 |
| B§Construction | 0.002 → 0.02807 | houses built per year unchanged: (a·cc)^0.6 = a^0.6·cc^0.6 |
| C6 | ×0.1908 | node capacitor: keeps the node time constant |
| C4 | ×0.09714 | node capacitor: keeps the node time constant |
| R8 | ×10.29 | node resistor in series with C4: keeps the node time constant |
| Incomeactual | ×0.2059 | household income (its whole path) |
| I§Owner_occupied_subsidies | ×0.04207 | owner-occupier subsidy path: 1.01 units at the start = about EUR 8.9 bn, the mortgage interest deduction EUR 11.3 bn minus the eigenwoningforfait EUR 2.8 bn (2026 budget, cited in a TU Delft thesis; primary source to check); the CPB path's shape is kept |
| I§Rental_subsidies1 | ×0.1125 | rental subsidy: 0.45 units = about EUR 4 bn huurtoeslag (Tweede Kamer kst-36608-6) |
| behavioural sources reading I(Rent) | I(Rent) × 8.354 | their own calibration keeps the old size |
| behavioural sources reading I(Imputed_rent) | I(Imputed_rent) × 14.16 | their own calibration keeps the old size |
| behavioural sources reading I(Construction_cost) | I(Construction_cost) × 81.66 | their own calibration keeps the old size |

## Price sensitivity (circuit, not a behavioural element)

In model units the plain circuit reacted too strongly to the mortgage rate (+2.5 pp → −21% house price after five years;
DNB 2023: about −14%). Following Jesse ("change the resistors"), the investors' node is made less sensitive through the
maintenance branch: R9 lower and its source V§Maintenance_costs higher, so the maintenance flow at rest stays 4.32 and the
start stays at rest (`units.PRICE_SENS = 1.45`). The behavioural rate element `B§Rate_channel` is then not needed
(`k_rate = 1`: the element is left out of the netlist). Jesse: the maintenance branch may be held constant or removed if
it influences the dynamics too much.

| Check | Model | Target |
|---|---|---|
| +2.5 pp mortgage rate, house price after 5 years | −14.1% | about −14% (DNB Analysis 2023) |
| Abolishing the mortgage interest deduction (−1.28 units = €11.3 bn), after 5 years / long run | −7.1% / −6.1% | −4.5% to −13.5% (CPB Document 128, 2006) |
| 10% permanent lending-supply cut: price after 5 years / price per % debt after 23 years | −7.4% / 0.67 | 3.5–4% for −6% debt / 0.75 (DNB Occasional Studies 13-2, 2015) |
| +1 unit subsidy (€8.8 bn a year), calm, desk off | price +5%, Tier 1 +0.3 pp, book +1.2%, deposits +1.1 | (the point of the change) |

## Ports: exactly what the banks book

| Netlist element | Before | Now (model units, per year) |
|---|---|---|
| `B§Mortgages` (new lending, into the investors) | flow / 6 / kD (a sixth of a year's flow) | the market's net new lending, a year's flow |
| `B§Mortgage_Debt` | idt(I(Mortgages)) + 100 | idt(I(Mortgages)) / 6 + M0 + Mc0 (the market's debt) |
| `B§Mortgage_interest` | debt × 0.01033-based rate | market debt × the rate households pay (3.70 at rest) |
| `B§Rate_channel` | (k_rate − 1) extra | left out (k_rate = 1) |
| `B2` (savings interest) | 5 × (rate × deposits) / start | rate × deposits of both banks (1.02 at rest) |
| `B5` (loan interest) | 10 × (rate × loans) / start | rate × loans of both banks (0.995 at rest) |
| `B§Firm_loans` | new loans / kF | the market's new loans to firms (23.25 at rest) |
| `B§Credit_conditions` | k_credit × (supply − 1), k_credit 110 | k_credit × the supply's slow level (10-year lag), k_credit 14 |

## Bank balance sheet (backend/housing/bank_netlist.py, BANK_DEFAULTS)

| Item | Before | Now | Source / reason |
|---|---|---|---|
| Savings deposits Dep0 | 110 | 68 | DNB: household bank deposits €600 bn (end 2024) |
| Loans to firms Lf0 | 40 | 31 | DNB: domestic corporate bank loans €277 bn (March 2025) |
| New loans to firms a year | 30 | 23.25 | same turnover as before (1.33 years) |
| Equity E0 | 8.5 | 7.267 | keeps the start Tier 1 (13.7%) |
| Bonds Bd0 (new) | – | 29.08 | Claude's addition: long-term funding (ASF 100%, at the 10-year rate) that keeps the start LCR at 123%; real banks fund part of their mortgages with covered bonds. NSFR starts at 121% (was 126%) |
| Other banks W0 | 35 | 35 | unchanged |
| P_PER_SUBSIDY | 12.2516 | 4.161 | start price per unit of the historical subsidy path (a fixed point: index 100.00 at ×1) |
| k_rate | 110 | 1 | price sensitivity now in the circuit (above) |
| k_credit | 110 | 14 (tau_credit 10 yr, new) | calibrated above |
| supply_cut (new) | – | 0 | test-only: a permanent lending-supply cut, for the credit-channel calibration |

The ledger (`bank_ledger.py`) gained the bonds (balance sheet, interest on bonds, ASF, the interbank port); the balance,
equity and cash checks stay zero.

## Frontend

- Subsidy step: range ±3 units (was ±20), default −1.28 = abolishing the mortgage interest deduction; the slider shows €bn.
- Unit labels: "units (€8.8 bn)" instead of "model units".
- Guided tour: every quoted number rerun and updated (BankTour.ts).

## Tests (tests/test_bank.py)

Start values (loan-to-deposit, firm book, NSFR 121%, subsidy 1.01), the crisis depth (open loop −6.9%, default −9.8%),
the subsidy step (+1 unit: price +3 to +8%), the runaway test (k_rate 100 breaks down at year 15.5; note: 300 runs
through, the stress test is not monotonic) and the credit ratio (0.70 ± 0.08) were updated, each with a dated comment.
The port test now uses the deduction abolition (−1.28).

## Borrowing capacity (added 7 Dec 2026, after the units)

Why: with the units in place, a subsidy step moved the house price (+15% for +3 units) but hardly the mortgage book
(+2.8%). New loans were capped by loan-to-income with a fixed income and no subsidy, so a higher price lowered the
loan-to-value of new loans and new lending in euros barely grew (+3%).

What: a netlist element, `B§Borrowing_capacity 0 0 I=(I(Incomeactual)/Y0 x (P0 - S0) + I(Owner_occupied_subsidies) +
I(Gov_step)) / P0`. P0 = mortgage payments at rest (interest + amortisation on the market's book, 5.37), S0 = owner subsidy
at the start, Y0 = income at the start; 1 at the start. Dutch lending norms (Nibud) set the affordable payment from income
and count the mortgage interest deduction, so more subsidy or income allows larger loans. The loan limit `B§bk_lti` is
multiplied by it. It reads the income source (`Incomeactual`), not the inductor current `I(Income)`: that made LTspice stall.

Visible: on the canvas a violet line from Households and Government into My Bank, labelled with its value at the cursor
("borrowing capacity 156 (start 100): income + subsidy"), clickable for its plot; on My Bank's breadboard the element
`B§Borrowing_capacity` next to the mortgages source, its tooltip the netlist line; in Metrics the line "Borrowing capacity".

Effect (calm economy, +3 units = EUR 26 bn a year from 1997.5):

| After 28 years | Before (no capacity) | Open loop | Closed loop |
|---|---|---|---|
| Borrowing capacity | – | 156 | 156 |
| House price | +15% | +11.5% | +8.7% |
| Mortgage book | +2.8% | +19.7% | +24.7% |
| NSFR | +1.4 pp | −12.6 pp | +0.1 pp (desk: mortgage rate +1.6 pp, deposits +19) |

Checks after the change: DNB rate effect −14.4% after five years (target about −14%); abolishing the deduction
(historical path on) −11.8% after five years, −4.2% long run, mortgage book −18.5% (CPB: −4.5% to −13.5%).
P_PER_SUBSIDY re-fixed to 4.062 (start index 100.00). Tests: crisis depths −7.6% (open) and −10.6% (default), start
tolerances 0.05, a new test `test_borrowing_capacity_carries_the_subsidy_to_the_bank`.

## B§Credit_conditions removed (7 Dec 2026)

Jesse: "who is supplying that current?" Nobody: it was a current from ground into the investors' node, with no counterparty,
and its gain (14) and 10-year lag were Claude's fit to DNB OS 13-2. Removed (`k_credit = 0`, the element is left out; the
drawing on the investors' breadboard is gone too). Credit now reaches housing only through the mortgage port: lending supply
x borrowing capacity in `B§Mortgages`.

| Check without it | Model | Target |
|---|---|---|
| +2.5 pp rate, price after 5 years | −13.8% | about −14% (DNB 2023) |
| Abolishing the deduction, after 5 years / long run | −11.8% / −3.7%, book −18.5% | −4.5% to −13.5% (CPB 2006) |
| 10% lending-supply cut, price after 5 years | −3.0% | 3.5–4% for −6% debt (DNB 2015) |
| 10% lending-supply cut, long run | prices recover | lasting, 0.75% per 1% debt (DNB 2015): NOT reproduced |
| +3 subsidy, mortgage book after 28 years | +18.8% open, +19.4% closed | – |
| Default run (crisis), lowest price | −5.0% (was −10.6%) | – |

Tests: `test_credit_channel_matches_dnb` replaced by `test_credit_channel_through_the_mortgage_port` (five-year point only;
the long run is stated as not reproduced); crisis depths updated. Tour numbers rerun.

## Breadboards (7 Dec 2026)

- The housing agents' breadboards are drawn from the thesis map; in the ALM model their tooltips now show the bank copy's
  netlist line and value (for example R9: 8.098 instead of 3), read from the run itself (`withNetlist`, BankBusView.tsx).
- `B§Credit_conditions` was drawn on the Housing investors' breadboard for a moment, then removed (above).
- The topology of the drawing is unchanged and still matches the netlist: same elements, same nodes.

## Open (not fitted, on purpose)

- Rent paid by tenants (3.0 units, about €27 bn) is Claude's estimate; no total found.
- The bank's rates (3.7% mortgages, 1.5% savings) are demo values; DNB publishes the rates on outstanding contracts.
- Households have no current accounts yet (Jesse); deposits are savings only.
- At rest households save 5.9 a year; the deposits follow what they save beyond that start flow, so the bank does not
  accumulate the start flow itself.
- The competitor's sizes (book 25, deposits 8, ...) are unchanged demo values.
- The maintenance branch is the price-sensitivity knob; it can be held constant or removed.
- The owner-occupier subsidy path keeps the CPB shape, scaled so that it starts at €8.9 bn (2026 budget via a TU Delft
  thesis; primary source to check).
