import { describe, expect, it } from 'vitest';
import { BATTERY_CATALOG, INVERTER_CATALOG, MODULE_CATALOG } from '../src/equipment/catalog';

/** PDF files saved under datasheets/, as found by Vite. */
const saved = new Set(
  Object.keys(import.meta.glob('../datasheets/*/*.pdf')).map((k) => k.split('/').slice(-2).join('/')),
);

/** Catalogue entry name -> datasheet file, relative to datasheets/. */
const FILES: Record<string, string> = {
  // Modules
  'LONGi Hi-MO X10 LR7-54HVH-490M (490 Wp)': 'modules/longi-himo-x10-lr7-54hvh-475-490m.pdf',
  'LONGi Hi-MO X10 LR7-54HVD-500M (500 Wp, bifacial)': 'modules/longi-himo-x10-lr7-54hvd-475-500m.pdf',
  'Aiko Neostar 2P A480-MAH54Mw (480 Wp)': 'modules/aiko-neostar-2p-a480-mah54mw.pdf',
  'Aiko Neostar 3P+54 A490-MCE54Dw (490 Wp)': 'modules/aiko-neostar-3p-54-a490-mce54dw.pdf',
  'JA Solar JAM54D40-460/LB (460 Wp)': 'modules/ja-solar-jam54d40-435-460-lb.pdf',
  'Aiko Neostar A545-MCE60Dw (545 Wp, bifacial biverre Back Contact)': 'modules/aiko-neostar-a545-mce60dw.pdf',
  'Amerisolar AS-7M120N-HC 500W Full Black (500 Wp)': 'modules/amerisolar-as-7m120n-hc-500w.pdf',
  'Trina Vertex S+ TSM-450NEG9R.28 (450 Wp)': 'modules/trina-vertex-s-neg9r28-430-460.pdf',
  'Trina Vertex S+ TSM-475NEG9R.28 (475 Wp)': 'modules/trina-vertex-s-neg9r28-450-475.pdf',
  'DualSun Flash DS415-108M10-02 Half-Cut (415 Wp)': 'modules/dualsun-flash-ds415-108m10-02.pdf',
  'DualSun Flash 500 TOPCon 2.0 DS500-108M10RTB-07 (500 Wp, bifacial)': 'modules/dualsun-flash-500-topcon-20-500w.pdf',
  'Voltec Tarka 110 VSMP 445W (445 Wp)': 'modules/voltec-tarka-110-vsmp-435-460.pdf',
  'SunPower Performance 6 SPR-P6-410-BLK (410 Wp)': 'modules/sunpower-performance-6-spr-p6-410-blk.pdf',
  'Jinko Tiger Neo JKM515N-54HL4M-BDV (515 Wp)': 'modules/jinko-tiger-neo-54hl4m-bdv-495-520.pdf',
  // Inverters
  'Enphase IQ8AC (360 W)': 'inverters/enphase-iq8ac-iq8hc-360-380.pdf',
  'Enphase IQ8HC (380 W)': 'inverters/enphase-iq8ac-iq8hc-360-380.pdf',
  'Enphase IQ8X (380 W, high-voltage modules)': 'inverters/enphase-iq8x-80-m-int.pdf',
  'Enphase IQ8P (475 W)': 'inverters/enphase-iq8p-72-m-int.pdf',
  'Hoymiles HMS-400-1T (400 W)': 'inverters/hoymiles-hms-brochure-1t-2t.pdf',
  'Hoymiles HMS-450-1T (450 W)': 'inverters/hoymiles-hms-brochure-1t-2t.pdf',
  'Hoymiles HMS-500-1T (500 W)': 'inverters/hoymiles-hms-brochure-1t-2t.pdf',
  'Hoymiles HMS-800-2T (800 W)': 'inverters/hoymiles-hms-brochure-1t-2t.pdf',
  'Hoymiles HMS-900-2T (900 W)': 'inverters/hoymiles-hms-brochure-1t-2t.pdf',
  'Hoymiles HMS-1000-2T (1000 W)': 'inverters/hoymiles-hms-brochure-1t-2t.pdf',
  'APsystems EZ1-SPE (500 W, plug-in)': 'inverters/apsystems-ez1-spe-500.pdf',
  'APsystems EZ1-M (800 W, plug-in)': 'inverters/apsystems-ez1-m-ez1-h-emea.pdf',
  'APsystems DS3-L (730 W)': 'inverters/apsystems-ds3-ds3l-ds3h-emea.pdf',
  'APsystems DS3 (880 W)': 'inverters/apsystems-ds3-ds3l-ds3h-emea.pdf',
  'APsystems DS3-H (960 W)': 'inverters/apsystems-ds3-ds3l-ds3h-emea.pdf',
  'TSUN TSOL-MX500 (500 W, 1 module)': 'inverters/tsun-tsol-mx500-gen3.pdf',
  'SOSSEN 1000 (1000 W, 2 modules)': 'inverters/sossen-micro-600-800-1000-fr.pdf',
  'Huawei SUN2000-5K-MAP0 (5 kW, 3-phase)': 'inverters/huawei-sun2000-map0-5-12k.pdf',
  'Huawei SUN2000-6K-MAP0 (6 kW, 3-phase)': 'inverters/huawei-sun2000-map0-5-12k.pdf',
  'Huawei SUN2000-8K-MAP0 (8 kW, 3-phase)': 'inverters/huawei-sun2000-map0-5-12k.pdf',
  'Huawei SUN2000-10K-MAP0 (10 kW, 3-phase)': 'inverters/huawei-sun2000-map0-5-12k.pdf',
  'SMA Sunny Boy 5.0 (SB5.0-1AV-41, 5 kW, 1-phase)': 'inverters/sma-sunny-boy-3-6.pdf',
  'Sungrow SH5.0RS (5 kW, 1-phase hybrid)': 'inverters/sungrow-sh-rs-3-6kw.pdf',
  'Sungrow SH6.0RS (6 kW, 1-phase hybrid)': 'inverters/sungrow-sh-rs-3-6kw.pdf',
  // Batteries
  'Jackery SolarVault 3 Pro 2.52 kWh (1.2 kW max)': 'batteries/jackery-solarvault-3-pro-2.52kwh.pdf',
  'Anker SOLIX Solarbank 2 E1600 AC 1.6 kWh (1.0 kW)': 'batteries/anker-solix-solarbank-2-e1600-ac.pdf',
  'Anker SOLIX Solarbank Max AC 7 kWh (3.5 kW max)': 'batteries/anker-solix-solarbank-max-ac-7kwh-fr.pdf',
  'Marstek Venus E 3.0 5.12 kWh (2.5 kW max)': 'batteries/marstek-venus-e-5.12kwh.pdf',
  'Zendure SolarFlow 2400 AC + 1× AB3000X (2.88 kWh, 2.4 kW max)': 'batteries/zendure-solarflow-2400ac-ab3000x.pdf',
  'Zendure SolarFlow 2400 AC + 2× AB3000X (5.76 kWh, 2.4 kW max)': 'batteries/zendure-solarflow-2400ac-ab3000x.pdf',
  'Hoymiles HiBattery 4020 AC (4.02 kWh, 2.5 kW max)': 'batteries/hoymiles-hibattery-4020-ac-fr.pdf',
  'EcoFlow STREAM AC 5000 (5.02 kWh, 2.5 kW max)': 'batteries/ecoflow-stream-ac-5000-en.pdf',
  'Zendure SolarFlow 4000 Mix Pro (8.04 kWh, 4 kW max)': 'batteries/zendure-solarflow-4000-mix-pro-nl.pdf',
};

describe('datasheets', () => {
  it('covers every non-generic catalogue entry with a saved PDF', () => {
    const entries = [...MODULE_CATALOG, ...INVERTER_CATALOG, ...BATTERY_CATALOG];
    for (const e of entries) {
      if (e.group === 'Generic') continue;
      const file = FILES[e.item.name];
      expect(file, `missing datasheet mapping for ${e.item.name}`).toBeTruthy();
      expect(saved.has(file!), `missing file datasheets/${file} for ${e.item.name}`).toBe(true);
    }
  });

  it('has no unreferenced PDF', () => {
    const referenced = new Set(Object.values(FILES));
    for (const f of saved) expect(referenced.has(f), `unreferenced file datasheets/${f}`).toBe(true);
  });
});
