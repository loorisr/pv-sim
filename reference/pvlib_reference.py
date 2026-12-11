#!/usr/bin/env python3
"""Produce reference values from pvlib for the TypeScript tests.

Run:  python3 reference/pvlib_reference.py
Writes reference/pvlib_values.json next to this file.

Requires pvlib (pip install pvlib pandas). The committed JSON is what the
Vitest suite reads, so tests do not need Python.

Sun positions use pvlib's pure-Python `ephemeris` (Sandia/NASA algorithm):
the TypeScript port in src/physics/sun.ts implements the same algorithm,
so agreement here validates the port, not independent astronomy.
Transposition and the single-diode model use pvlib's production code paths
(perez / haydavies / calcparams_pvsyst / singlediode).
"""

import json
from pathlib import Path

import pandas as pd
from pvlib import atmosphere, irradiance, pvsystem, solarposition


def sun_cases():
    sites = {
        "paris_summer": (48.8566, 2.3522, "2023-06-21 10:00"),
        "paris_winter": (48.8566, 2.3522, "2023-01-15 12:00"),
        "nairobi": (-1.2921, 36.8219, "2023-03-20 09:00"),
        "sydney": (-33.8688, 151.2093, "2023-12-21 00:00"),
        "tromso_midnight_sun": (69.6492, 18.9553, "2023-06-21 22:00"),
        "tromso_polar_night": (69.6492, 18.9553, "2023-12-21 10:00"),
        "suva": (-18.1248, 178.4501, "2023-06-21 00:00"),
    }
    out = {}
    for name, (lat, lon, ts) in sites.items():
        times = pd.DatetimeIndex([pd.Timestamp(ts, tz="UTC")])
        pos = solarposition.ephemeris(times, lat, lon)
        row = pos.iloc[0]
        out[name] = {
            "lat": lat,
            "lon": lon,
            "utc": ts,
            "elevation_deg": float(row["elevation"]),
            "apparent_elevation_deg": float(row["apparent_elevation"]),
            "azimuth_deg": float(row["azimuth"]),
            "zenith_deg": float(row["zenith"]),
            "apparent_zenith_deg": float(row["apparent_zenith"]),
        }
    return out


def transposition_cases():
    cases = [
        # name, tilt, surface_az, zenith_app, azimuth, dni, dhi, ghi
        ("paris_noon_clear", 30.0, 180.0, 25.0, 170.0, 800.0, 100.0, 900.0),
        ("vertical_east", 90.0, 90.0, 60.0, 120.0, 300.0, 250.0, 400.0),
        ("flat_overcast", 0.0, 0.0, 50.0, 200.0, 50.0, 600.0, 650.0),
        ("tilted_low_sun", 35.0, 200.0, 75.0, 240.0, 450.0, 80.0, 180.0),
    ]
    out = {}
    for name, tilt, saz, zen, azm, dni, dhi, ghi in cases:
        am_rel = float(atmosphere.get_relative_airmass(zen))
        dni_extra = float(irradiance.extraterrestrial_irradiance(pd.Timestamp("2023-06-21", tz="UTC")) if False else 1410.0)
        hay = irradiance.haydavies(tilt, saz, dhi, dni, dni_extra, zen, azm, return_components=True)
        per = irradiance.perez(tilt, saz, dhi, dni, dni_extra, zen, azm, am_rel, return_components=True)
        total_hay = irradiance.haydavies(tilt, saz, dhi, dni, dni_extra, zen, azm)
        total_per = irradiance.perez(tilt, saz, dhi, dni, dni_extra, zen, azm, am_rel)
        out[name] = {
            "surface_tilt_deg": tilt,
            "surface_azimuth_deg": saz,
            "apparent_zenith_deg": zen,
            "solar_azimuth_deg": azm,
            "dni": dni,
            "dhi": dhi,
            "ghi": ghi,
            "dni_extra": dni_extra,
            "airmass_relative": am_rel,
            "hay_poa_sky_diffuse": float(total_hay),
            "hay_circumsolar": float(hay["poa_circumsolar"]),
            "perez_poa_sky_diffuse": float(total_per),
            "perez_isotropic": float(per["poa_isotropic"]),
            "perez_circumsolar": float(per["poa_circumsolar"]),
            "perez_horizon": float(per["poa_horizon"]),
        }
    return out


def module_cases():
    # Fixed PVsyst-model parameters (not a datasheet fit): the TS test feeds
    # the same parameters through calcparamsPvsyst + singleDiodeMpp and
    # compares every returned point.
    params = {
        "effective_irradiance": [1000.0, 200.0, 800.0, 400.0],
        "temp_cell": [25.0, 25.0, 50.0, 45.0],
        "alpha_sc": 0.0069,          # A/K
        "gamma_ref": 1.05,
        "mu_gamma": 0.0008,          # 1/K
        "I_L_ref": 13.85,
        "I_o_ref": 3.0e-10,
        "R_sh_ref": 377.0,
        "R_sh_0": 1508.0,
        "R_s": 0.30,
        "cells_in_series": 72,
    }
    calc = pvsystem.calcparams_pvsyst(
        pd.Series(params["effective_irradiance"]),
        pd.Series(params["temp_cell"]),
        params["alpha_sc"], params["gamma_ref"], params["mu_gamma"],
        params["I_L_ref"], params["I_o_ref"], params["R_sh_ref"],
        params["R_sh_0"], params["R_s"], params["cells_in_series"],
    )
    i_l, i_o, r_s, r_sh, n_nsvth = calc
    sd = pvsystem.singlediode(i_l, i_o, r_s, r_sh, n_nsvth)
    cases = []
    for idx in range(len(params["effective_irradiance"])):
        cases.append({
            "G": params["effective_irradiance"][idx],
            "Tcell": params["temp_cell"][idx],
            "I_L": float(i_l.iloc[idx]),
            "I_0": float(i_o.iloc[idx]),
            "R_s": float(r_s.iloc[idx]),
            "R_sh": float(r_sh.iloc[idx]),
            "nNsVth": float(n_nsvth.iloc[idx]),
            "i_sc": float(sd["i_sc"].iloc[idx]),
            "v_oc": float(sd["v_oc"].iloc[idx]),
            "i_mp": float(sd["i_mp"].iloc[idx]),
            "v_mp": float(sd["v_mp"].iloc[idx]),
            "p_mp": float(sd["p_mp"].iloc[idx]),
            "i_x": float(sd["i_x"].iloc[idx]),
            "i_xx": float(sd["i_xx"].iloc[idx]),
        })
    return {"params": {k: v for k, v in params.items()}, "cases": cases}


def main():
    data = {
        "generator": "reference/pvlib_reference.py",
        "versions_note": "generated with then-current pvlib; see pvlib.__version__ at generation time",
        "sun": sun_cases(),
        "transposition": transposition_cases(),
        "module": module_cases(),
    }
    import pvlib
    data["pvlib_version"] = pvlib.__version__
    out = Path(__file__).with_name("pvlib_values.json")
    out.write_text(json.dumps(data, indent=2) + "\n")
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
