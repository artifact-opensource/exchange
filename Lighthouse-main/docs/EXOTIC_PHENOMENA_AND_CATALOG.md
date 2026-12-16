# Lighthouse — Exotic Cosmic Phenomena & Seed Catalog

> **Module ownership**: `src/data/seedCatalog.ts`, `src/types/astronomy.ts`, `src/engine/UniverseEngine.ts`, `src/engine/shaders.ts`  
> **Primary Innovations**: Dedicated 3D relativistic and true 3D raymarched volumetric phenomena layer covering Black Holes, Quasars & AGN, Volumetric Emission & Planetary Nebulae, Dark Molecular Gas Fields, Pulsars, and Supernova Remnants.

---

## 1. Taxonomy & Catalog Schema (`CatalogCategory`)

Every object stored in Lighthouse's IndexedDB catalog conforms to the typed `CatalogObject` schema in `src/types/astronomy.ts`. Exotic phenomena extend the catalog with six specialized categories identified by `isExoticPhenomenonCategory()`:

| Category | 3D Visual Assembly | Key Physical Attributes |
| --- | --- | --- |
| `black_hole` | Pitch-black event horizon shadow sphere + camera-aligned Einstein gravitational lensing photon ring + Keplerian Doppler-beamed accretion disk + optional bipolar synchrotron jets (`hasJet`) | `schwarzschildRadiusKm`, `massValue`, `redshift`, `hasJet` |
| `quasar` | Compact event horizon + intense photon ring + luminous accretion disk + towering twin collimated relativistic synchrotron jets (`3.5×` radius) | `redshift`, `schwarzschildRadiusKm`, `hasJet: true` |
| `nebula` | True 3D raymarched volumetric dual-band H-II / [O III] emission cloud + 42 embedded O/B newborn stars & ionization knots | `radiusValue` (ly), `temperatureK`, `primaryColor`, `secondaryColor` |
| `gas_field` | True 3D raymarched volumetric radiative-transfer molecular cloud with dark light-absorbing dust pillars + backlit luminous ionization fronts + 28 protostellar cores | `radiusValue` (ly), `temperatureK` (15–40 K), `massValue` |
| `pulsar` | Compact white-blue neutron star core + radial corona halo + tilted magnetic dipole lighthouse beams rotating at spin-calibrated angular velocity | `spinPeriodMs`, `massValue`, `temperatureK` |
| `supernova_remnant` | True 3D raymarched filamentary expanding spherical shockwave shell + synchrotron inner wind + optional embedded central spinning pulsar (`Crab Nebula M1`) | `radiusValue` (ly), `spinPeriodMs`, `discoveryYear` |

---

## 2. Seeded Exotic Phenomena Inventory (19 Curated Landmarks)

Lighthouse boots with 19 physically grounded, sky-positioned exotic objects spanning from `510 ly` to `13.03 Gly`:

### Black Holes
1. **Sagittarius A\*** (`dso-sgr-a`) — `4.297e6 M☉`, $R_s = 1.27\times 10^7$ km, Galactic Center (`26,670 ly`).
2. **Cygnus X-1** (`bh-cygnus-x1`) — `21.2 M☉` Galactic stellar-mass microquasar (`7,200 ly`, `hasJet: true`).
3. **M87\*** (`bh-m87-star`) — `6.5e9 M☉` EHT-imaged supermassive black hole in Virgo (`53.5 Mly`, `z = 0.00428`, `hasJet: true`).
4. **TON 618** (`bh-ton-618`) — `4.0e10 M☉` ultramassive hyperluminous black hole (`10.4 Gly`, `z = 2.219`, `hasJet: true`).

### Quasars & Active Galactic Nuclei
5. **3C 273** (`qso-3c-273`) — First identified quasar (`2.44 Gly`, `z = 0.1583`).
6. **3C 48** (`qso-3c-48`) — Compact steep-spectrum radio quasar (`4.5 Gly`, `z = 0.367`).
7. **J0313-1806** (`qso-j0313-1806`) — Reionization-era quasar at `z = 7.642` (`13.03 Gly`).

### Volumetric Emission & Planetary Nebulae
8. **Orion Nebula (M42)** (`dso-orion-nebula`) — Nearest massive H-II star-forming region (`1,344 ly`, `12 ly` radius).
9. **Eagle Nebula (M16 · Pillars of Creation)** (`neb-eagle-m16`) — Iconic ionized star-forming pillars (`5,700 ly`, `35 ly` radius).
10. **Carina Nebula (NGC 3372)** (`neb-carina`) — Colossal southern H-II complex (`8,500 ly`, `115 ly` radius).
11. **Ring Nebula (M57)** (`neb-ring-m57`) — Doubly ionized [O III] / H-α bipolar planetary nebula (`2,567 ly`, `1.3 ly` radius).
12. **Helix Nebula (NGC 7293)** (`neb-helix`) — Nearby planetary nebula with cometary knots (`655 ly`, `2.87 ly` radius).

### Interstellar Molecular Gas Fields
13. **Horsehead Molecular Cloud (Barnard 33)** (`gas-horsehead`) — Cold 20 K dark dust column silhouetted against IC 434 (`1,375 ly`, `3.5 ly` radius).
14. **Sagittarius B2 Molecular Cloud** (`gas-sgr-b2`) — 3-million-solar-mass giant molecular cloud near Sgr A\* (`26,400 ly`, `73 ly` radius).
15. **Perseus Molecular Cloud** (`gas-perseus-mol`) — Filamentary 15 K star-forming gas field (`980 ly`, `65 ly` radius).

### Pulsars & Supernova Remnants
16. **Crab Nebula & Pulsar (M1)** (`dso-crab-nebula`) — SN 1054 AD pulsar-wind SNR with embedded 33.1 ms rotating pulsar beams (`6,500 ly`, `5.5 ly` radius).
17. **Vela Pulsar (PSR B0833-45)** (`psr-vela`) — 89.3 ms magnetized gamma-ray pulsar (`936 ly`).
18. **PSR J0437-4715** (`psr-j0437`) — Nearest bright 5.757 ms millisecond pulsar (`510 ly`).
19. **Veil Nebula (Cygnus Loop)** (`snr-veil`) — 130-light-year ionized supernova shockwave (`2,400 ly`, `65 ly` radius).
20. **Cassiopeia A** (`snr-cas-a`) — Youngest confirmed Galactic core-collapse SNR (`11,000 ly`, `5.5 ly` radius).

---

## 3. Baseline Sol System, Exoplanets & Extragalactic Landmarks

Alongside the exotic suite, `buildSeedCatalog()` seeds:
- **Sol System (16 bodies)**: Sol, Mercury, Venus, Earth, Luna, Mars, Jupiter, Io, Europa, Ganymede, Callisto, Saturn, Titan, Uranus, Neptune, Pluto, and Charon with J2000 3D orbital elements.
- **32 Nearby Stars & 5 Confirmed Exoplanet Systems (11 exoplanets)**: TRAPPIST-1 (`b`–`h`), Proxima Centauri `b`, 51 Pegasi `b`, 55 Cancri `e`, and HD 209458 `b`.
- **Extragalactic Landmarks**: Large Magellanic Cloud, Andromeda Galaxy (M31), Virgo Supercluster Core, and Coma Supercluster.

---

## 4. Visual Scale Calibration (`getExoticRenderRadiusLy`)

Because a stellar-mass black hole's event horizon ($R_s \approx 62$ km for Cygnus X-1) is microscopically tiny compared to its observable accretion environment, `getExoticRenderRadiusLy()` resolves a physically anchored visual radius in light-years:
- Explicit `ly`, `R_sun`, or `km` catalog radii take priority.
- For ingested black holes with `schwarzschildRadiusKm` only, defaults to $12\,R_s$ (accretion disk extent) with a safe lower floor (`2e-5 ly`).
- `exoticLayer` spans `logD ∈ [-9.6, 12.6]`, crossfading smoothly from a distant Airy-disk beacon (`pxRad < 14 px`) into the full 3D volumetric/relativistic assembly (`pxRad > 1.5 px`).
