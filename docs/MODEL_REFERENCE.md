# Model reference for pv-sim

Everything used to verify and fix the backend: sources, formulas,
observed deviations, choices and limits.

## 1. Sources

Models and methods used: irradiation (chain, decomposition, transposition,
albedo), solar geometry and time, single-diode model (temperature behaviour,
exponential Rsh, Rs/Rsh determination and parameter extraction), inverter
(efficiency, operating limits), losses (IAM incidence, soiling, thermal, LID,
quality, mismatch, wiring), TMY (generation, algorithms), battery storage,
economic evaluation, multiple orientations and P50/P90.

Not covered: batteries, pumps, bifacial, trackers, near shading, FirstSolar/CREST
spectral corrections, ageing, transformers, auxiliaries, inverter Pnom(T).
These topics are not modelled in pv-sim.

## 2. Formulas used

### Irradiation
- `GHI = DHI + BHI`, `BHI = DNI·sin(HSol)`. Depending on available data:
  GHI only → diffuse model; GHI+DHI → `BHI = GHI−DHI`; GHI+DNI → `DHI = GHI−BHI`.
- `Kt = GHI/EHI`, `EHI = ENI·sin(HSol)`, solar constant 1361 W/m² (≥ 8.1), Kt = 0 below 2°.
- Erbs: `DHI/GHI = 1−0.09Kt` (Kt ≤ 0.22) ;
  `0.9511−0.1604Kt+4.388Kt²−16.638Kt³+12.336Kt⁴` (≤ 0.8) ; `0.165` above.
- Perez (default): `DiffInc = DHI·[(1−F1)(1+cosβ)/2 + F2·sinβ]`,
  `CircInc = DHI·F1·cosθ/max(sin5°, sinHSol)`.
- Hay: `Kb = BHI/EHI`, `DiffInc = DHI(1−Kb)(1+cosβ)/2`, `CircInc = DHI·Kb·cosθ/sinHSol`.
- Albedo: `ρ·GHI·(1−cosβ)/2`, usual ρ 0.2.
- HSol < 2°: beam and circumsolar are zero in-plane.
- Circumsolar handled separately (like beam) for shading and IAM.
- Time: sun in the middle of the interval; for sunrise/sunset hours, in the
  middle of the sunlit part. “Time shift” for data whose timestamp differs. No daylight saving.

### IAM
- Fresnel by default (air-glass, optional anti-reflective coating; no
  multiple reflections), normalised at 0°, integrated over isotropic diffuse and albedo.
- ASHRAE removed: the old `1 − b0(1/cosθ − 1)` parametrisation, b0 = 0.05, is no longer offered; old projects are migrated to Fresnel.

### Temperature
- `Tc = Ta + α·G·(1−η)/(Uc + Uv·v)`, α = 0.9, G = GlobEff, η from the single-diode model (2–3 iterations).
- Uc/Uv: free-standing 29/0 ; intermediate 20/0 ; insulated back 15/0 ; dome 27/0 ;
  with measured wind 25/1.2. The default for a new project is 20/0.

### Module (single diode)
- `I = Iph − I0[exp(q(V+I·Rs)/(Ncs·γ·k·Tc)) − 1] − (V+I·Rs)/Rsh`
- `Iph = G/1000·[IphRef + μIsc(Tc−25)]`
- `I0 = I0Ref·(Tc/TRef)³·exp[(q·Eg/(γk))(1/TRef − 1/Tc)]`
- Eg: Si 1.12 ; CIS 1.03 ; a-Si 1.7 ; CdTe 1.5 eV. `γ(T) = γRef + μγ(T−25)`.
- `Rsh(G) = base + (Rsh0−base)·exp(−5.5·G/1000)` ; `Rsh = Vmp/(0.2(Isc−Imp))` ;
  Rsh0 = 4·Rsh (crystalline) or 12·Rsh (thin film).
- Rs: −3% relative efficiency at 200 W/m². Otherwise raise Rsh (≤ ×4), then Voc slightly.
- μPmpp: 25–45 °C secant. Avoid Vmp/Voc > 84% (pv-sim: rejected above 86%; recent modules reaching 85.8%).

### Array losses (diagram order)
IAM → soiling → irradiance level → thermal → LID → module quality →
mismatch → DC wiring → inverter → AC wiring → availability.

| Parameter | Guideline |
|---|---|
| Module quality | ¼ of the tolerance range ; ±3% → +1.5% ; 0/+3% → **−0.75% (gain)** |
| LID | no default ; 2% if enabled (typ. 1–3%, p-type crystalline) |
| Mismatch (crystalline, > 3 modules in series) | 2% ; thin film 1% |
| Mismatch between strings per MPPT | 0 / 0.05 / 0.1 / 0.15% (1 / 2 / 3–10 / > 10) |
| DC wiring | 1.5% at STC, `R·I²` loss (≈ 60% of that fraction over the year) |
| Soiling | no published default on the page consulted |

### Inverter
- Curve built from ηmax and ηEuro: threshold + resistive loss `R·I²`,
  maximum at 60% of Pnom. ηEuro = 0.03·η5 + 0.06·η10 + 0.13·η20 + 0.10·η30 + 0.48·η50 + 0.20·η100.
- Limits: the operating point **moves along the I/V curve** to the
  limit ; the loss is the deviation from MPP. Causes: Pmin, Pmax (overload), Vmin, Vmax, Imax.
- Explicit Imax, or `PnomDC/VminPnom`. The Imax loss is masked by overload.

### TMY
1. ≥ 10 **consecutive and complete** years, same site, same source.
2. Daily min/max/mean ; CDF per month-year and long-term CDF per month.
3. `FS = Σ|long-term CDF − candidate CDF|` over days ; `WS = Σ weights·FS`.
4. Selection:
   - **NSRDB** and **Sandia**: best 5 WS, re-ranked by closeness to the mean
     and median, then filtered on frequency and length of temperature
     and GHI extremes (unpublished criteria).
   - **ISO 15927-4**: best 3 WS, then mean wind closest to the long term.
   - **Custom**: user weights.
5. Concatenation and interpolation at month junctions.
6. TMin: all years, hours > 10 W/m² (informative in the source literature).

| Daily index | ISO | Sandia (/24) | NSRDB (/20) |
|---|---|---|---|
| T max / min / mean | 0 / 0 / 1 | 1 / 1 / 2 | 1 / 1 / 2 |
| Dew point max / min / mean | 0 | 1 / 1 / 2 | 1 / 1 / 2 |
| Wind max / mean | 0 / 0 (final criterion) | 2 / 2 | 1 / 1 |
| Relative humidity mean | 1 | 0 | 0 |
| GHI | 1 | 12 | 5 |
| DNI | 0 | 0 | 5 |

## 3. Deviations found in pv-sim and fixes

| # | Before | Now | File |
|---|---|---|---|
| 1 | IAM ASHRAE + constant factors for diffuse/albedo | Fresnel (normal or anti-reflective glass), integrated ; ASHRAE removed, old projects migrated to Fresnel | `src/physics/iam.ts` |
| 2 | Circumsolar treated as diffuse (IAM, horizon) | Follows the beam | `src/simulate/run.ts` |
| 3 | Horizon: DNI set to 0 *before* Perez (biased ε and diffuse) | Full transposition, then removal of beam and circumsolar | idem |
| 4 | No sun-height threshold ; unbounded DNI | Zero beam below 2° ; DNI ≤ extraterrestrial | idem, `weather/openMeteo.ts` |
| 5 | Sun always in the middle of the hour | Middle of the sunlit part at sunrise/sunset | `sunForInterval`, `physics/sun.ts` |
| 6 | PVGIS: time shift reported but ignored | “Time shift” applied and saved in the TMY CSV | `weather/pvgis.ts` |
| 7 | Missing DNI or DHI → 0 | Decomposition (Erbs for GHI only) | `physics/decomposition.ts` |
| 8 | Cell temperature with STC efficiency | Single-diode model efficiency, iterated | `simulate/run.ts` |
| 9 | Eg = 1.121 eV ; 1.5 eV for all thin films | 1.12 ; CIS 1.03 ; a-Si 1.7 ; CdTe 1.5 | `physics/module.ts` |
| 10 | Fixed Rsh when −3% unreachable | Rsh raised up to ×4 | idem |
| 11 | ηEuro taken as efficiency at 20% ; parabola, no low-load knee | Threshold + R·I², max at 60%, exact Euro average | `physics/inverter.ts` |
| 12 | Outside MPPT window: all power lost | Clipping on the I/V curve | idem |
| 13 | `VminPnom` limit counted as voltage loss | Counted as current limit, masked by overload | idem |
| 14 | Negative module quality (gain) ignored | Accepted | `simulate/run.ts` |
| 15 | PR computed on post-horizon irradiation | On GlobInc, before shading | idem |
| 16 | Loss diagram from energy at 25 °C | Full cascade GHI → grid, in % | `ui/Results/LossDiagram.tsx` |
| 17 | TMY from 2 years, non-consecutive years allowed | ≥ 10 consecutive complete years | `weather/tmy.ts` |
| 18 | NSRDB method only | NSRDB, Sandia, ISO 15927-4, custom weights | idem |
| 19 | Re-ranking of the 5 months unweighted ; extreme filter on length only | Weighted ; length and frequency | idem |
| 20 | Smoothing at all junctions | Only between months of different years | idem |

Already conforming: Perez and Hay, single-diode model, Rsh(G), μγ by 25–45 °C
secant, DC wiring, NSRDB weights, TMin rule.

## 4. Free choices and assumptions

- **Fresnel indices**: 1.526 (glass) and 1.29 (anti-reflective), usual values ; EVA assumed
  index-matched to the glass.
- **TMY extreme filter**: NREL TMY3 rule quoted from memory (not re-checked at the source):
  drop among the 5 the month with the longest run, the one with the most runs, and those with
  none. Series: T > P67, T < P33, GHI < P33. Ties are not dropped.
- **Inverter curve**: the resistive share is usually fixed by a factor with undocumented units ;
  its maximum is imposed at 60% of Pnom instead.
- **Smoothing**: linear interpolation over 6 h on each side.
- **Completeness**: a year is complete with ≥ 364 usable days (one day possibly lost
  through the UTC → local time conversion).

## 5. Remaining deviations

- Diffuse: the recent ENGERER2 model not implemented, its coefficients are unpublished → Erbs.
- Horizon: albedo not reduced (left to the user's choice) ; beam cut
  according to the sun position in the middle of the hour, without seeking the crossing instant.
- Multiple orientations on one MPPT input (mixing losses): not modelled,
  each orientation has its own inputs.
- Inverter: no 3-voltage curves, no Pnom(T), no sub-hourly clipping correction.
- Mismatch between strings: to be included in the “Mismatch” field.
- Module: no Voc increase as a last resort ; no spectral correction
  (a-Si, CdTe), no “light soaking” effect (CIS).
- Solar geometry: pvlib ephemerides, more accurate than the usual approximate formulas.
- TMin drives the cold-Voc check (informative use at the source).
- **No comparison against a real simulation report from commercial software**: one would be needed to validate the whole.

## 6. Measurements

Synthetic weather example, Paris, 15.4 kWp: 18 849 → 18 985 kWh/year (+0.7%).

Annual TMY GHI deviation from the long term (ERA5 2006–2025):

| Site | Old NSRDB | New NSRDB | ISO |
|---|---|---|---|
| Paris | +0.41% | −2.39% | +0.08% |
| Lyon | +1.96% | +0.79% | −1.12% |
| Nice | +0.85% | +0.23% | +2.02% |
| Nairobi | +0.15% | +0.30% | +0.75% |
| Sydney | +0.84% | +0.23% | +0.37% |

Mean absolute NSRDB deviation: 0.84% → 0.79%. In Paris the UI warns (> 2%):
prefer ISO or Sandia (−0.99%).

## 7. Complements (horizon, orientations, P50/P90)

Sources: standard evaluations and simulation-process references for grid-tied
PV arrays (`physics/iam.ts`, `simulate/*`).

- **Horizon and diffuse**: horizon and IAM integrated together over the visible sky ; the
  factor is constant over the year. Done in `integratedIam` (`physics/iam.ts`).
- **Orientations**: weather and array computed per plane ; irradiations averaged pro rata of surfaces.
- **MPPT** (`physics/mppt.ts`): strings spread as evenly as possible, planes never mixed, modules
  balanced across inverters. Voltage and current limited per input ; threshold, overload and
  efficiency on the inverter. `PnomDC/VminPnom` applies to the sum of currents.
- **P50/P90** (`simulate/variability.ts`): normal law centred on the TMY simulation ;
  σ = √(σ_weather² + σ_others²). σ_weather: standard deviation of year-by-year simulated outputs.
  P75/P90/P95/P99 = P50·(1 − z·σ), z = 0.6745 / 1.2816 / 1.6449 / 2.3263.
  **Assumption**: σ_others = 1.5%, editable. Source-weather bias not included.
- **Cold Vmp**: cell at the temperature of the coldest sunlit hour (before:
  heated by 1000 W/m², hence underestimated voltage).

## 8. Self-consumption, battery, profitability, orientation

Sources: documentation of grid-tied systems with storage and of the
economic evaluation ;
[S21 tariff of June 2026](https://www.photovoltaique.info/fr/actualites/detail/arrete-s21-detail-des-modifications-et-nouveau-tarif-unique/).

- **Battery** (`energy/dispatch.ts`): “self-consumption” strategy, AC-coupled. Charges on
  surplus only, discharges to the load only, never to the grid. SOC between 20 and 95%
  (usual defaults). Year 1 starts with the end-of-year charge (steady state).
  Other tools also model cycle ageing and efficiency curves ; here, fixed yearly
  loss and constant efficiencies.
- **Consumption** (`energy/load.ts`): legal time (time zone, daylight saving) converted to TMY time.
  Generic profiles are **assumptions**. The hourly step hides peaks: self-consumption slightly overestimated.
- **Profitability** (`energy/economics.ts`): saving = bill without solar − bill with solar, at the hourly purchase price.
  NPV, IRR, simple payback, ROI = net gain / investment, LCOE = discounted costs /
  discounted production. No loan, no tax ; residual value not counted.
- **Orientation** (`optimise/orientation.ts`): grid of full simulations, then degree-level refinement.
  Between-row shading not modelled.

| Default | Value | Origin |
|---|---|---|
| Exported surplus | €0.011/kWh, +2%/year, 20 years | 1 June 2026 ruling (≤ 100 kWp) |
| Grant | 0 | removed by the same ruling |
| Purchase | €0.20/kWh ; €0.159 off-peak (enter €0.214 on-peak) | August 2026 Tarif Bleu, via comparison sites (not verified with EDF) |
| Installation | €2,000/kWp | observed range 1,650 to 2,500, **assumption** |
| Battery | €800/kWh | observed range 600 to 1,000, **assumption** |
| Running costs, replacements, durations, rates | see `defaults.ts` | **assumptions** |

## 9. Verify

```sh
npm test         # incl. tests/conformity, features and selfuse
npm run build
```
