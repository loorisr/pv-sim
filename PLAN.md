# pv-sim: development plan

A web tool for sizing grid-connected PV systems. It runs entirely in the browser and is hosted on GitHub Pages.

Values marked **[verify]** come from general knowledge of PVsyst, not from a help page read for this project. They must be checked before coding.

## 1. Scope

| Topic | Decision |
|---|---|
| Hosting | GitHub Pages, static files only: no server, no proxy |
| Weather | Open-Meteo with a TMY built in the browser; manual PVGIS TMY upload as alternative |
| Equipment | Datasheet values typed by the user; no `.PAN`/`.OND` import |
| Open-Meteo key | Optional, supplied by the user |
| Licence | Non-commercial |
| First release | Grid-connected, one orientation, one inverter model, identical strings |

**Later:** row shading, multiple orientations, batteries, self-consumption, economics.
**Not planned:** 3D shading, accounts, cloud storage, bankable reports.

## 2. Architecture

TypeScript, React, Vite; Vitest for tests. Simulation and TMY generation run in a Web Worker.

```
src/
  weather/   openMeteo.ts  pvgis.ts  tmy.ts  quality.ts
  physics/   sun.ts  transposition.ts  optical.ts  thermal.ts
             module.ts  inverter.ts  losses.ts
  sizing/    limits.ts  search.ts
  simulate/  run.ts  worker.ts
  storage/   weatherCache.ts  projects.ts  apiKey.ts
  ui/        one folder per screen
reference/   Python script producing pvlib reference values
tests/
```

`weather`, `physics` and `sizing` are pure functions with no browser dependency, so they can be tested directly.

| Data | Where it is kept |
|---|---|
| Generated TMY and 20-year data | IndexedDB, keyed by coordinates, dataset and period |
| Projects, modules, inverters | IndexedDB, with JSON export/import |
| API key | Memory only, or `localStorage` if the user ticks "remember" |

## 3. Weather

### 3.1 Download
- Last 20 complete years (currently 2006-2025), plus one day on each side.
- Variables: GHI, DNI, DHI, temperature, dew point, wind speed in m/s.
- **ERA5 for all years.** The default "best match" changes model in 2017, which breaks the rule that all years share one source. Use `era5_seamless` **[verify: no missing values]**.
- On a quota error, show the waiting time from the response and offer PVGIS upload.

### 3.2 Time convention
A one-hour error here would distort every result, so it gets its own tests.
- Request everything in UTC.
- Open-Meteo irradiance is the mean of the **preceding** hour: evaluate the sun position at `t - 30 min`.
- Temperature and wind are instantaneous: average `t - 1 h` and `t`.
- Day and month boundaries use local standard time, `round(longitude / 15)` hours from UTC, with no daylight saving.
- PVGIS uses a different convention **[verify]**; convert on import.

### 3.3 TMY generation
1. Remove 29 February, giving 8,760 hours per year.
2. Compute ten daily indices (table below).
3. For each index and calendar month, build the cumulative distribution (CDF) of each year and of all years.
4. Finkelstein-Schafer score: `FS = (1/n) * sum |CDF_year(x_i) - CDF_all(x_i)|`
5. Weighted score: `WS = sum(weight * FS)`
6. Keep the 5 lowest scores and rank them by closeness to the long-term mean and median.
7. Remove candidates with abnormal runs of temperature or GHI (33rd/67th percentiles, NREL procedure **[verify]**). Take the best one left; if none is left, take the best of step 6.
8. Join the 12 months. Interpolate temperature, dew point and wind over 6 hours either side of each boundary. Leave irradiance untouched.

NREL NSRDB weights, in twentieths:

| | Max | Min | Mean | Daily total |
|---|---|---|---|---|
| Temperature | 1 | 1 | 2 | |
| Dew point | 1 | 1 | 2 | |
| Wind | 1 | | 1 | |
| GHI | | | | 5 |
| DNI | | | | 5 |

### 3.4 Quality checks shown to the user
- Year chosen for each month.
- TMY annual GHI against the 20-year mean; warn above 2%.
- `GHI = DHI + DNI * sin(sun height)`; warn if the annual gap is above 2%.
- Lowest temperature in the 20 years with GHI above 10 W/m2 (PVsyst's rule), proposed for the Voc check.
- A reminder that ERA5 irradiance has a 25 km grid.

## 4. Physics: one hourly step

| # | Step | Model |
|---|---|---|
| 1 | Sun position | PVsyst equations: declination, equation of time, hour angle |
| 2 | Plane irradiance | Hay, then Perez as default once tested; ground reflection with albedo 0.2 |
| 3 | Horizon | Removes the beam component when the sun is below the profile |
| 4 | IAM | Beam by incidence angle; constant factors for diffuse and albedo **[verify]** |
| 5 | Soiling | Monthly factors |
| 6 | Cell temperature | `Tc = Ta + 0.9 * G * (1 - eff) / (Uc + Uv * wind)` **[verify]** |
| 7 | Module | One-diode, maximum power point |
| 8 | DC losses | Module quality, LID, mismatch, wiring (R * I^2) |
| 9 | Inverter | Voltage, current and power limits, then efficiency curve |
| 10 | AC losses | Wiring, fixed availability factor |

### 4.1 Module parameters from the datasheet
**Inputs:** Isc, Voc, Imp, Vmp, muIsc, muPmpp, muVoc, cells in series, technology, maximum system voltage, dimensions.

1. `Rsh = Vmp / (0.2 * (Isc - Imp))`
2. `Rsh(0) = 4 * Rsh` for crystalline, `12 * Rsh` for most thin film; exponent -5.5.
3. For a given Rs, solve Iph, I0 and gamma so the curve passes through Isc, the maximum power point and Voc.
4. Adjust Rs until relative efficiency at 200 W/m2 is -3%.
5. Adjust muGamma to match muPmpp, measured as the 25-45 degC slope.
6. Reject inconsistent datasheets with a clear message, e.g. Vmp/Voc above 84%.

Half-cut modules: ask for cells **electrically in series** (a 144 half-cell module usually has 72).

### 4.2 Inverter
**Inputs:** AC power, maximum DC voltage, MPPT range, minimum voltage for full power, MPPT count, maximum operating and short-circuit current per MPPT, maximum and Euro efficiency.

Losses are reported by cause, as in PVsyst: minimum power, overload, minimum voltage, maximum voltage, maximum current. Hourly data underestimates clipping; the results will say so.

### 4.3 Default parameters
All editable. All **[verify]**.

| Parameter | Default |
|---|---|
| Uc, free-standing / partly ventilated / insulated back | 29 / 20 / 15 W/m2K |
| Uv | 0 |
| Soiling | 3% |
| LID | 2% |
| Mismatch | 2% |
| DC wiring at STC | 1.5% |

## 5. Sizing

| Check | Rule | Result |
|---|---|---|
| Cold voltage | `N * Voc(Tmin) <= min(inverter max, module max)` | Blocking |
| Hot voltage | `N * Vmp(Tcell hot) >= MPPT min` | Blocking |
| Cold operating voltage | `N * Vmp(Tcell cold) <= MPPT max` | Warning |
| Short-circuit current | strings per MPPT * Isc <= MPPT limit | Blocking |
| Operating current | strings per MPPT * Imp <= MPPT limit | Warning |
| Area | modules * module area <= available area | Blocking |
| Overload loss | below 3% of annual energy, editable | Warning |

Datasheet muVoc is used for the cold check. A safety factor on Isc is available but off by default, because it depends on local rules.

**Search:** list every modules-per-string, strings and inverter-count combination that passes the blocking checks, filter by target (kWp, kWh/year or area), simulate the best 20, and sort by yield, lowest clipping or closest to target.

## 6. Screens
1. **Site:** coordinates or place search, weather source, API key, TMY quality, horizon.
2. **Array:** tilt, azimuth, available area, mounting type.
3. **Equipment:** module and inverter forms, with the resulting I-V curves.
4. **Sizing:** target and ranked layouts with pass/fail checks; pick up to 3 to compare.
5. **Results:** annual and monthly energy, specific yield, performance ratio, loss diagram, CSV export, printable report.

## 7. API key and licence

**Key**
- Optional. Without it, the free service is used. With it, requests go to Open-Meteo's customer server **[verify address for historical data]**.
- A "test key" button gives a clear error. Open-Meteo's FAQ suggests historical data needs the Professional plan.
- Never stored in the repository, project exports or error messages.
- "Remember" is off by default. `localStorage` is shared by every site under the same `username.github.io`, and the form will say so.

**Licence**
- Code: **PolyForm Noncommercial 1.0.0**, a standard licence written for this purpose. The code is public but not "open source" in the strict sense.
- Weather data: CC BY 4.0. Credit Open-Meteo and ERA5/Copernicus in the app and report, and state that the data was modified.
- The README and app footer state "non-commercial use". A paid weather key does not permit commercial use of the app.

## 8. Testing

| Part | Compared with | Target |
|---|---|---|
| Sun position | pvlib | 0.1 degree, sun above 5 degrees |
| Hay and Perez | pvlib | 1% per year |
| One-diode curve | pvlib | 0.1% on Pmpp |
| Datasheet fit | Entered values | 0.1% on Isc, Voc, Pmpp |
| TMY | Synthetic years with a known answer | Exact month choice |
| Energy balance | Sum of losses in the diagram | 0.01% |
| Whole system | PVsyst report, if available | 3% per year |

Test sites: Paris, Nairobi, Sydney, Tromso and Suva (hemispheres, polar night, date line).

## 9. Milestones

| # | Deliverable | Done when |
|---|---|---|
| M0 | Repository, licence, tests, automatic deployment | An empty app is live on GitHub Pages |
| M1 | Weather: Open-Meteo, key, TMY, PVGIS upload | A TMY is built and saved for all five test sites |
| M2 | Physics engine | All pvlib comparisons pass |
| M3 | Sizing | Limits match hand-calculated examples |
| M4 | Complete interface | **First release:** coordinates to printed report |
| M5 | Row shading, multiple orientations and MPPTs | |
| M6 | Batteries, self-consumption, economics | |

Before M2, read the remaining PVsyst pages (transposition, IAM, thermal, array losses, sizing conditions) and clear every **[verify]**.

## 10. Main risks

| Risk | Response |
|---|---|
| ERA5 is biased for the site | Compare with PVGIS; show both yields |
| Free quota reached (a site costs an estimated 520 of 5,000 calls/hour) | Cache; PVGIS upload |
| Open-Meteo changes its free service | PVGIS upload works independently |
| Datasheet cannot be fitted | Clear message, manual Rs and Rsh |
| Results taken as bankable | "Pre-design estimate" on every report |

## 11. Needed from the owner
1. Name for the copyright line (it will be public).
2. GitHub repository name.
3. A PVsyst report for validation, if one exists.
