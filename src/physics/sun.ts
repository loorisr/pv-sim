/**
 * Solar position: a TypeScript port of pvlib's pure-Python `ephemeris`
 * algorithm (Sandia/NASA, Grover Hughes), validated against pvlib in
 * tests/sun.test.ts using reference/pvlib_values.json.
 * Accuracy target: 0.1° for elevation above 5°.
 * Angles returned in degrees; azimuth East of North (0=N, 90=E).
 */

export interface SunPosition {
  /** True (geometric) elevation, degrees. Negative below horizon. */
  elevationDeg: number;
  /** Apparent elevation with refraction correction, degrees. */
  apparentElevationDeg: number;
  azimuthDeg: number;
  /** True zenith = 90 - elevation. */
  zenithDeg: number;
  /** Apparent zenith = 90 - apparent elevation (used for transposition, as in pvlib). */
  apparentZenithDeg: number;
  declinationDeg: number;
  hourAngleDeg: number;
  /** Apparent solar time, decimal hours (solar noon = 12). */
  solarTimeHours: number;
}

const DEG = Math.PI / 180;
const mod360 = (x: number): number => ((x % 360) + 360) % 360;

export function sunPosition(utcMs: number, latDeg: number, lonDeg: number): SunPosition {
  const d = new Date(utcMs);
  const year = d.getUTCFullYear();
  const startOfYear = Date.UTC(year, 0, 1);
  const dayOfYear = Math.floor((utcMs - startOfYear) / 86400000) + 1;
  const decHours =
    d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600 + d.getUTCMilliseconds() / 3600000;

  const yr = year - 1900;
  const yrBegin = 365 * yr + Math.floor((yr - 1) / 4) - 0.5;
  const ezero = yrBegin + dayOfYear;
  const t = ezero / 36525;

  // Greenwich mean sidereal time (degrees), then local apparent sidereal time.
  let gmst0 = 6 / 24 + 38 / 1440 + (45.836 + 8640184.542 * t + 0.0929 * t * t) / 86400;
  gmst0 = 360 * (gmst0 - Math.floor(gmst0));
  const gmsti = mod360(gmst0 + 360 * ((1.0027379093 * decHours) / 24));
  // pvlib ephemeris inverts longitude internally (west-positive convention).
  const longitudeWestPositive = -lonDeg;
  const locAst = mod360(360 + gmsti - longitudeWestPositive);

  const epochDate = ezero + decHours / 24;
  const t1 = epochDate / 36525;
  const obliquityRad = (23.452294 - 0.0130125 * t1 - 1.64e-6 * t1 ** 2 + 5.03e-7 * t1 ** 3) * DEG;
  const mlPerigee = 281.22083 + 4.70684e-5 * epochDate + 0.000453 * t1 ** 2 + 3e-6 * t1 ** 3;
  const meanAnom = mod360(358.47583 + 0.985600267 * epochDate - 0.00015 * t1 ** 2 - 3e-6 * t1 ** 3);
  const eccen = 0.01675104 - 4.18e-5 * t1 - 1.26e-7 * t1 ** 2;

  // Kepler's equation for eccentric anomaly, iterated in degrees as in pvlib.
  let eccenAnom = meanAnom;
  for (let i = 0; i < 50; i++) {
    const next = meanAnom + (eccen * Math.sin(eccenAnom * DEG) * 180) / Math.PI;
    if (Math.abs(next - eccenAnom) <= 0.0001) {
      eccenAnom = next;
      break;
    }
    eccenAnom = next;
  }

  const trueAnom = 2 * mod360(Math.atan2(Math.sqrt((1 + eccen) / (1 - eccen)) * Math.tan((eccenAnom * DEG) / 2), 1) * (180 / Math.PI));
  const aberration = 20 / 3600;
  const ecLon = mod360(mlPerigee + trueAnom) - aberration;
  const ecLonRad = ecLon * DEG;
  const decRad = Math.asin(Math.sin(obliquityRad) * Math.sin(ecLonRad));

  const rtAscen = Math.atan2(Math.cos(obliquityRad) * Math.sin(ecLonRad), Math.cos(ecLonRad)) * (180 / Math.PI);
  let hrAngle = locAst - rtAscen;
  hrAngle = hrAngle - 360 * (Math.abs(hrAngle) > 180 ? 1 : 0);
  const hrAngleRad = hrAngle * DEG;

  const latRad = latDeg * DEG;
  let sunAz = Math.atan2(-Math.sin(hrAngleRad), Math.cos(latRad) * Math.tan(decRad) - Math.sin(latRad) * Math.cos(hrAngleRad)) * (180 / Math.PI);
  if (sunAz < 0) sunAz += 360;
  const sunEl =
    Math.asin(Math.cos(latRad) * Math.cos(decRad) * Math.cos(hrAngleRad) + Math.sin(latRad) * Math.sin(decRad)) *
    (180 / Math.PI);

  // Refraction correction (pvlib ephemeris, at 1013.25 hPa / 12 °C defaults).
  const tanEl = Math.tan(sunEl * DEG);
  let refractArcsec = 0;
  if (sunEl > 5 && sunEl <= 85) {
    refractArcsec = 58.1 / tanEl - 0.07 / tanEl ** 3 + 8.6e-5 / tanEl ** 5;
  } else if (sunEl > -0.575 && sunEl <= 5) {
    refractArcsec =
      sunEl * (-518.2 + sunEl * (103.4 + sunEl * (-12.79 + sunEl * 0.711))) + 1735;
  } else if (sunEl > -1 && sunEl <= -0.575) {
    refractArcsec = -20.774 / tanEl;
  }
  const refractDeg = refractArcsec * (283 / (273 + 12)) * (101325 / 101325) / 3600;

  const apparentEl = sunEl + refractDeg;
  return {
    elevationDeg: sunEl,
    apparentElevationDeg: apparentEl,
    azimuthDeg: sunAz,
    zenithDeg: 90 - sunEl,
    apparentZenithDeg: 90 - apparentEl,
    declinationDeg: decRad * (180 / Math.PI),
    hourAngleDeg: hrAngle,
    solarTimeHours: (180 + hrAngle) / 15,
  };
}

/**
 * Sun position representative of an hourly interval ("time definition"):
 * the middle of the interval, or for the sunrise/sunset hour the middle of
 * the part of the interval when the sun is up.
 */
export function sunForInterval(startMs: number, endMs: number, latDeg: number, lonDeg: number): SunPosition {
  const mid = sunPosition((startMs + endMs) / 2, latDeg, lonDeg);
  if (Math.abs(mid.elevationDeg) > 10) return mid; // the sun moves at most 7.5° in half an hour
  const upStart = sunPosition(startMs, latDeg, lonDeg).elevationDeg > 0;
  const upEnd = sunPosition(endMs, latDeg, lonDeg).elevationDeg > 0;
  if (upStart === upEnd) return mid;
  let lo = startMs;
  let hi = endMs;
  for (let i = 0; i < 14; i++) {
    const m = (lo + hi) / 2;
    if (sunPosition(m, latDeg, lonDeg).elevationDeg > 0 === upStart) lo = m;
    else hi = m;
  }
  const crossing = (lo + hi) / 2;
  return sunPosition(upStart ? (startMs + crossing) / 2 : (crossing + endMs) / 2, latDeg, lonDeg);
}

/** Cosine of the angle of incidence on a tilted surface (pvlib aoi_projection). */
export function aoiProjection(
  surfaceTiltDeg: number,
  surfaceAzimuthDeg: number,
  solarZenithDeg: number,
  solarAzimuthDeg: number,
): number {
  const p =
    Math.cos((surfaceTiltDeg * DEG)) * Math.cos(solarZenithDeg * DEG) +
    Math.sin(surfaceTiltDeg * DEG) * Math.sin(solarZenithDeg * DEG) * Math.cos((solarAzimuthDeg - surfaceAzimuthDeg) * DEG);
  return Math.min(1, Math.max(-1, p));
}

/** Extraterrestrial direct normal irradiance, W/m² (Spencer formulation, I0 = 1361 W/m²). */
export function extraterrestrialIrradiance(utcMs: number): number {
  const d = new Date(utcMs);
  const startOfYear = Date.UTC(d.getUTCFullYear(), 0, 1);
  const dayOfYear = (utcMs - startOfYear) / 86400000 + 1; // fractional
  const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1);
  const e0 =
    1.00011 +
    0.034221 * Math.cos(gamma) +
    0.00128 * Math.sin(gamma) +
    0.000719 * Math.cos(2 * gamma) +
    0.000077 * Math.sin(2 * gamma);
  return 1361 * e0;
}

/** Kasten & Young (1989) relative airmass (pvlib get_relative_airmass default). Zenith = apparent. */
export function relativeAirmass(apparentZenithDeg: number): number {
  if (apparentZenithDeg >= 90) return Number.NaN;
  const z = apparentZenithDeg;
  return 1 / (Math.cos(z * DEG) + 0.50572 * (6.07995 + (90 - z)) ** -1.6364);
}
