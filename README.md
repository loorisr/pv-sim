# pv-sim

**Live app: <https://loorisr.github.io/pv-sim/>**

A web tool for sizing grid-connected PV systems. It runs entirely in the
browser and is hosted on GitHub Pages — no server, no proxy, no accounts.
Weather downloads, TMY generation and simulation happen on the client;
projects (with their TMY) and the weather cache live in your browser's IndexedDB.
Work in progress is saved automatically; exported project files include the TMY.

> **Pre-design estimates only.** Results are not bankable. Hourly simulation
> additionally underestimates inverter clipping.

## Licence

- **Code: PolyForm Noncommercial 1.0.0** (`LICENSE`). The code is public but
  not "open source" in the strict sense. Non-commercial use only — a paid
  weather API key does not permit commercial use of this app.
- **Weather data: CC BY 4.0.** Open-Meteo / ERA5 (Copernicus), modified (the
  TMY is built in your browser). PVGIS uploads remain under PVGIS terms.

## Development

```sh
npm install
npm run dev        # local dev server
npm test           # Vitest suite (physics/TMY/sizing vs pvlib references)
npm run build      # type-check + production build to dist/
```

Deployment is automatic on push to `main` (`.github/workflows/deploy.yml`),
serving the Vite build with a relative base path so project sub-paths work.

## Layout

```
src/
  weather/   openMeteo.ts  pvgis.ts  tmy.ts  quality.ts  timeconv.ts  demo.ts
  physics/   sun.ts  decomposition.ts  transposition.ts  optical.ts  iam.ts
             thermal.ts  module.ts  inverter.ts  mppt.ts  losses.ts
  sizing/    limits.ts  search.ts
  energy/    load.ts  dispatch.ts  economics.ts
  equipment/ catalog.ts
  optimise/  orientation.ts
  simulate/  run.ts  variability.ts  worker.ts  client.ts
  storage/   db.ts  weatherCache.ts  projects.ts  apiKey.ts
  app/       state hooks (weather, projects, sizing, simulation, ...)
  ui/        Site/  Array/  Equipment/  Sizing/  Results/  SelfUse/
reference/   pvlib_reference.py  ->  pvlib_values.json (test fixtures)
tests/       Vitest suites (incl. catalog, datasheets, self-use)
datasheets/  manufacturer PDFs backing the catalogue (see datasheets/README.md)
```

`weather`, `physics` and `sizing` are pure functions with no browser
dependency (storage and the simulation worker are the only browser-bound
parts), so everything above the UI is unit-tested directly.

## How it works

1. **Site & weather** — coordinates (or place search), then either the last
   20 complete years of Open-Meteo ERA5 (`era5_seamless`, UTC; irradiance is
   the preceding-hour mean, temperatures averaged over the hour) with a TMY
   built by Finkelstein–Schafer selection (NSRDB, Sandia, ISO 15927-4 or
   custom weights; at least 10 consecutive complete years), or a PVGIS
   TMY/series CSV upload. Local calendar time is standard time
   (`round(lon/15)` h, no DST); Feb 29 is dropped. Quality panel: month
   years, TMY-vs-long-term GHI, radiation closure, coldest hour with light.
   “Save TMY as CSV” exports the generated TMY as a CSV file (8760 h +
   month selection + site, readable in any spreadsheet); “Load TMY file”
   restores it (the previous JSON version is still accepted) and adopts the
   stored site coordinates so sun position and TMY stay consistent. Loaded
   files carry no multi-year source, so no long-term comparison is shown.
   An interrupted download resumes where it stopped, and the per-minute
   request limit is waited out.
   An optional Open-Meteo API key (memory-only unless you tick "remember" —
   `localStorage` is shared across `*.github.io`) routes to the customer
   archive; historical data generally needs the Professional plan.
2. **Array** — tilt/azimuth/area, mounting (Uc 29/20/15), albedo,
   cell-temperature model, and the loss defaults (soiling monthly, LID,
   mismatch, module quality, DC/AC wiring, availability), horizon profile.
   Further orientations (e.g. an east/west roof) can be added; each uses its
   own MPPT inputs. “Best tilt and azimuth” simulates many orientations and
   maximises the yearly energy or the gain on the electricity bill.
   Optical model: Fresnel (normal or anti-reflective glass), integrated over
   all visible directions for diffuse and ground-reflected light.
3. **Equipment** — modules, string inverters and
   microinverters (1 or 2 modules) from a catalogue (`src/equipment/catalog.ts`),
   or datasheet values typed by the user.
   The single-diode model (Sauer et al.) is fitted to the datasheet (Rsh from
   Vmp/(0.2·(Isc−Imp)), Rsh(0) = 4·Rsh crystalline / 12·Rsh thin film,
   exponent 5.5; γ from the MPP; μγ from μPmpp over 25–45 °C; manual Rs/Rsh
   overrides available). Inconsistent datasheets (e.g. Vmp/Voc > 86%) are
   rejected with a message.
4. **Sizing** — blocking/warning checks (cold Voc, hot voltage, currents,
   area, overload loss) for each orientation, the split of strings over the
   MPPT inputs, and a search over modules-per-string × strings ×
   inverters: the 20 layouts closest to the target (kWp, kWh/year or area)
   are simulated and ranked; tick up to 3 to compare.
5. **Results** — annual/monthly energy, specific yield, PR, loss diagram
   (losses by cause, incl. inverter min-power/overload/min-V/max-V/max-I),
   P50–P99 from simulating each weather year (needs a multi-year source),
   hourly + monthly CSV export, printable report with the required
   credits and the pre-design disclaimer.
6. **Self-use** — hourly consumption (generic profile or measured CSV load
   curve, in clock time), battery (self-consumption strategy: charge from the
   surplus, discharge to the load only), then
   self-consumption, NPV, IRR, payback, LCOE and a comparison of battery
   sizes. Default prices are for France, late 2026, and all editable.

Physics per hour: astronomical sun position → Perez (default) / Hay–Davies /
isotropic transposition → horizon (beam, circumsolar and diffuse) → Fresnel IAM
→ soiling → cell temperature →
single-diode MPP → DC losses (resistive wiring) → inverter limits
(voltage and current per MPPT input) and efficiency → AC wiring/availability.

## Validation status

The Vitest suite compares sun position (target 0.1°), Hay/Perez
transposition (~1%/yr) and the single-diode curve against pvlib values
generated by `reference/pvlib_reference.py` (`pip install pvlib pandas`,
then `python3 reference/pvlib_reference.py`). Remaining known
approximations:

- ERA5/Open-Meteo `direct_radiation` is the beam component on the
  *horizontal* plane (verified live: it equals GHI−DHI hourly), so it is
  converted to DNI with the sun elevation at t−30 min. PVGIS irradiance is
  instantaneous at timestamp + a header-given offset, applied as a time shift
  when evaluating the sun position. Both conventions are documented in
  `src/weather/timeconv.ts` / `src/weather/pvgis.ts`. `era5_seamless` was
  verified to have no missing hours over 2006–2025 for Paris.
- Conformity with the published model equations, formulas, assumptions and
  remaining differences: `docs/MODEL_REFERENCE.md`.
- Whole-system validation against a reference simulation report (3%/yr target) is still
  open — see "Owner TODO before publishing" below.

## Owner TODO before publishing

1. Put the copyright holder's name in the licence header/footer.
2. Confirm the GitHub repository name (the Pages URL follows from it).
3. If a reference simulation report exists, add it as a whole-system test fixture.
