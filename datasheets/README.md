# Datasheets

Manufacturer datasheets backing every non-generic entry of the equipment
catalogue (`src/equipment/catalog.ts`). Values the catalogue marks
`// estimate` come from **no** datasheet — see the comments in
`catalog.ts`.

Downloaded 2026-12-11. These files are for traceability only: they are **not**
bundled into the web app (`dist/`).

## Modules (`modules/`)

| Catalogue entry | File | Source |
|---|---|---|
| LONGi Hi-MO X10 LR7-54HVH-490M (490 Wp) | `longi-himo-x10-lr7-54hvh-475-490m.pdf` | <https://static.longi.com/Hi_MO_X10_Explorer_LR_7_54_HVH_475_490_M_30_30_and_15_Frame_e909d07793.pdf> |
| LONGi Hi-MO X10 LR7-54HVD-500M (500 Wp, bifacial) | `longi-himo-x10-lr7-54hvd-475-500m.pdf` | <https://cdn.enfsolar.com/z/pp/2026/11/32dh9epyszz8435j/lr-7-54-hvd-475-500-m-30-30-and-15-frame-scientist-bgv-03-en.pdf> (official LONGi doc, via ENF Solar) |
| Aiko Neostar 2P A480-MAH54Mw (480 Wp) | `aiko-neostar-2p-a480-mah54mw.pdf` | <https://aikosolar.com/wp-content/uploads/2025/10/Neostar-2P_188-AIKO-A-MAH54Mw_450-485W_1757x1134x30mm_V4.1_202510_DsDr_EN.pdf> |
| Aiko Neostar 3P+54 A490-MCE54Dw (490 Wp) | `aiko-neostar-3p-54-a490-mce54dw.pdf` | <https://shop.krannich-solar.com/ita-it/product-downloads/6864013/NEOSTAR-3P-54-A490-MCE54Dw-terza-generazione/Datasheet-EN.pdf> (official AIKO doc, via Krannich Solar) |
| JA Solar JAM54D40-460/LB (460 Wp) | `ja-solar-jam54d40-435-460-lb.pdf` | <https://www.jasolar.com/uploadfile/fujian/2024/1120/50da37384838dbe.pdf> |
| Aiko Neostar A545-MCE60Dw (545 Wp, …) | `aiko-neostar-a545-mce60dw.pdf` | <https://aikosolar.com/wp-content/uploads/2026/06/Neostar-3P60w_193-AIKO-A-MCE60Dw_530-550W-1954x1134x30mm_202601_V3.1_EN.pdf> |
| Amerisolar AS-7M120N-HC 500W Full Black (500 Wp) | `amerisolar-as-7m120n-hc-500w.pdf` | <https://www.civisol.fr/index.php?controller=attachment&id_attachment=1267> (official Amerisolar EN-V2.0-2023 doc, 500–520 W range) |
| Trina Vertex S+ TSM-450NEG9R.28 (450 Wp) | `trina-vertex-s-neg9r28-430-460.pdf` | <https://vertexsplus.trinasolar.com/wp-content/uploads/2024/09/240831_Datasheet_Vertex-S_NEG9R.28_EN_2024_C_web.pdf> |
| Trina Vertex S+ TSM-475NEG9R.28 (475 Wp) | `trina-vertex-s-neg9r28-450-475.pdf` | <https://solar-distribution.baywa-re.de/out/media/22-Vertex_S_plus_NEG9R.28_eu-260224-datasheet-vertex-s-neg9r.28-en-2026-a-web.pdf> (official Trina doc, via BayWa r.e.) |
| DualSun Flash DS415-108M10-02 Half-Cut (415 Wp) | `dualsun-flash-ds415-108m10-02.pdf` | <https://dualsun.com/wp-content/uploads/dualsun-en-datasheet-flash-flash-415-half-cut-white.pdf> |
| DualSun Flash 500 TOPCon 2.0 DS500-108M10RTB-07 (500 Wp, bifacial) | `dualsun-flash-500-topcon-20-500w.pdf` | <https://cdn.myshop-solaire.com/myshop_images/divers/fiche_technique_flash_500_glass-glass_topcon_2.0_-_dualsun.pdf> (official DualSun V1.1 fiche; Vmp/Voc 85.8 % — needs the 86 % rule) |
| Voltec Tarka 110 VSMP 445W (445 Wp) | `voltec-tarka-110-vsmp-435-460.pdf` | <https://voltec-solar.com/wp-content/uploads/2026/07/Fiche_Technique_TARKA_110_VSMP_435-460-W-1.pdf> |
| SunPower Performance 6 SPR-P6-410-BLK (410 Wp) | `sunpower-performance-6-spr-p6-410-blk.pdf` | <https://cdn.prod.website-files.com/65ae7d5dd4abfa970b1c838d/65c6356823085b6ab027598b_SunPower-Performance-6-Datasheet-SPR-P6-410-BLK.pdf> |
| Jinko Tiger Neo JKM515N-54HL4M-BDV (515 Wp) | `jinko-tiger-neo-54hl4m-bdv-495-520.pdf` | <https://jinkosolarcdn.shwebspace.com/uploads/JKM495-520N-54HL4M-BDV-F1-EN%202.pdf> |

## Inverters (`inverters/`)

| Catalogue entry | File | Source |
|---|---|---|
| Enphase IQ8AC (360 W) · Enphase IQ8HC (380 W) | `enphase-iq8ac-iq8hc-360-380.pdf` | <https://www.smartcommercialenergy.com.au/hubfs/Spec%20Sheet%20Library/Enphase%20IQ8AC%20360W.pdf> (official Enphase AU datasheet, via Smart Commercial Energy) |
| Enphase IQ8X (380 W, high-voltage modules) | `enphase-iq8x-80-m-int.pdf` | <https://pvkomplett.com/cdn/shop/files/Enphase_IQ8X_Datasheet_EN-IE_DSH-00495-2.0.pdf?v=111995225890101234> (official Enphase INT datasheet, via pvkomplett) |
| Enphase IQ8P (475 W) | `enphase-iq8p-72-m-int.pdf` | <https://uesphil.com/assets/img/portfolio/13_SOLAR_SOLUTIONS/ENPHASE_IQ8P_Microinverter.pdf> (official Enphase INT datasheet, via UES Phil) |
| Hoymiles HMS-400/450/500-1T · HMS-800/900/1000-2T (6 entries) | `hoymiles-hms-brochure-1t-2t.pdf` | <https://www.hoymiles.com/uploadfile/1/202507/ca99d2e41e.pdf> (EU product brochure, covers both families) |
| APsystems DS3-L (730 W) · DS3 (880 W) · DS3-H (960 W) | `apsystems-ds3-ds3l-ds3h-emea.pdf` | <https://139708663.fs1.hubspotusercontent-eu1.net/hubfs/139708663/Fiches%20techniques/APSystems/ENECSOL%20-%20FICHE%20TECHNIQUE%20DS3%20DS3-L%20DS3-H.pdf> (official APsystems EMEA doc) |
| APsystems EZ1-SPE (500 W, plug-in) | `apsystems-ez1-spe-500.pdf` | <https://file.apsystemsema.com:8083/apsystems/apeasypower/resource/APsystems%20Microinverter%20EZ1-SPE%20For%20EMEA%20Datasheet.pdf> (official APsystems file server) |
| APsystems EZ1-M (800 W, plug-in) | `apsystems-ez1-m-ez1-h-emea.pdf` | <https://global.apsystems.com/wp-content/uploads/2025/04/4306626202_APsystems-Microinverter-EZ1-M-EZ1-H-For-EMEA-Datasheet_-Rev1.1_2024-12-09-BC01.pdf> |
| TSUN TSOL-MX500 (500 W, 1 module) | `tsun-tsol-mx500-gen3.pdf` | <https://www.tsun-ess.com/files/datasheet-balcony-microinverter-tsol-balcony-ms300ms350ms400m-400m-450m-500.pdf> |
| SOSSEN 1000 (1000 W, 2 modules) | `sossen-micro-600-800-1000-fr.pdf` | <https://www.upwatt.com/mpattachment/file/download/id/738/> (official SOSSEN French datasheet, 600/800/1000 series) |
| Huawei SUN2000-5/6/8/10K-MAP0 (4 entries) | `huawei-sun2000-map0-5-12k.pdf` | <https://solar.huawei.com/dam/asset/view/1895ef0ef0a64bd5ae353e422fbd4af4.pdf> |
| SMA Sunny Boy 5.0 (SB5.0-1AV-41, 5 kW, 1-phase) | `sma-sunny-boy-3-6.pdf` | <https://files.sma.de/downloads/SB30-60-DS-en-61.pdf> (covers SB 3.0–6.0) |
| Sungrow SH5.0RS · SH6.0RS | `sungrow-sh-rs-3-6kw.pdf` | <https://info-support.sungrowpower.com/application/pdf/2025/06/30/DS_20240320_SH3.0_3.6_4.0_5.0_6.0RS_Datasheet_V18_EN.pdf> |

## Batteries (`batteries/`)

Battery presets model catalogue values as AC-coupled storage; only
capacity/power/warranty come from the sheets below. SoC limits,
efficiencies, life and fade are `// estimate` in `catalog.ts`.

| Catalogue entry | File | Source |
|---|---|---|
| Jackery SolarVault 3 Pro 2.52 kWh (1.2 kW max) | `jackery-solarvault-3-pro-2.52kwh.pdf` | <https://flexisolar.de/cdn/shop/files/Datenblatt-Jackery-SolarVault-3-Pro.pdf?v=8472798314531670839> |
| Anker SOLIX Solarbank 2 E1600 AC 1.6 kWh (1.0 kW) | `anker-solix-solarbank-2-e1600-ac.pdf` | <https://b2b.offgridtec.com/media/product_attachements/Anker_Solarbank-2_E1600AC_Datasheet.pdf> |
| Anker SOLIX Solarbank Max AC 7 kWh (3.5 kW max) | `anker-solix-solarbank-max-ac-7kwh-fr.pdf` | <https://www.sunethic.fr/wp-content/uploads/2026/05/ANKER-7-KWH-DATASHEET-.pdf> (French version) |
| Marstek Venus E 3.0 5.12 kWh (2.5 kW max) | `marstek-venus-e-5.12kwh.pdf` | <https://www.marstek.nl/wp-content/uploads/2025/06/ac-couple-newest-datasheet-and-catalogue-5k.pdf> |
| Zendure SolarFlow 2400 AC + 1×/2× AB3000X (2 presets) | `zendure-solarflow-2400ac-ab3000x.pdf` | <https://aboutwatt.com/cdn/shop/files/Datasheet_Zendure_AC2400.pdf?v=15874058820617516465> (combined hub + AB3000X sheet) |
| Hoymiles HiBattery 4020 AC (4.02 kWh, 2.5 kW max) | `hoymiles-hibattery-4020-ac-fr.pdf` | <https://cdn.myshop-solaire.com/myshop_images/divers/hoymiles_datasheet_hb-4020-ac_global_fr_rev1.2.pdf> (official Hoymiles global datasheet, French) |
| EcoFlow STREAM AC 5000 (5.02 kWh, 2.5 kW max) | `ecoflow-stream-ac-5000-en.pdf` | <https://pimassetsprdst.blob.core.windows.net/assets/apc_Original/58/79/147185879.pdf> (official EcoFlow spec sheet) |
| Zendure SolarFlow 4000 Mix Pro (8.04 kWh, 4 kW max) | `zendure-solarflow-4000-mix-pro-nl.pdf` | <https://stekker-batterij.nl/wp-content/uploads/2026/11/Datasheet_Zendure_SolarFlow_4000_Mix_Pro_NL.pdf> (official Zendure datasheet, Dutch) |
