# Rendering Engine, Logarithmic Scale Architecture & Custom GLSL Shaders

Lighthouse renders over **20 orders of magnitude of physical distance**—from kilometer-scale planetary orbits (`10^-9.6 ly`) to the observable cosmic horizon (`4.65 × 10^10 ly`, `log10(D) = 11.2`)—in a single continuous 3D WebGL2 scene without precision jitter or clipping seams.

Primary source files:
- `src/engine/UniverseEngine.ts`
- `src/engine/shaders.ts`
- `src/engine/proceduralTextures.ts`

---

## 1. Logarithmic Floating-Origin Scale Engine

Standard 32-bit WebGL floating-point coordinates break down whenever geometry spans more than ~6 orders of magnitude. Lighthouse solves this via a **dual floating-origin + layer-normalized scale transform**:

1. **Logarithmic Camera Scale (`logD`)**: The user's zoom position is parameterized by `logD = log10(D)` where `D` is the current view radius in light-years (`MIN_LOG_D = -9.6`, `MAX_LOG_D = 11.2`).
2. **Camera Distance Constant (`CAMERA_K = 3.0`)**: The perspective camera (`FOV = 48°`, `near = 0.015`, `far = 16000`) always sits at constant orbital radius `CAMERA_K = 3.0` scene units from the origin, looking at `[0, 0, 0]`.
3. **Six Scale-Normalized Layers**:
   Each `ScaleLayer` defines its own internal coordinate `unit` (in light-years) and visibility crossfade window `[fadeInStart, fullStart, fullEnd, fadeOutEnd]` in `logD`:

| Layer | Internal `unit` | Visibility `range` (`logD`) | Content & Provenance |
| :--- | :--- | :--- | :--- |
| `solarLayer` | `AU_IN_LY` (`1.58125e-5 ly`) | `[-9.6, -9.2, -1.6, -0.7]` | Sol, planets, moons, minor bodies, Kepler/Verlet orbits, habitable zone, ecliptic grid |
| `exoLayer` | `AU_IN_LY` (floating per system) | `[-9.6, -9.0, 2.2, 3.0]` | Confirmed exoplanet systems (`TRAPPIST-1`, `51 Pegasi`, NASA TAP imports) rendered at true AU scale around each host star |
| `starsLayer` | `1.0 ly` | `[-2.8, -1.7, 3.3, 4.1]` | Real nearby stars (Gaia/Hipparcos J2000 coords) + procedural local galactic field |
| `exoticLayer` | `1.0 ly` (`free: true`) | `[-9.6, -9.0, 11.8, 12.6]` | Black holes, quasars, true 3D raymarched volumetric nebulae, molecular gas clouds, pulsars, and supernova remnants across all scales |
| `milkyWayLayer` | `1.0 ly` | `[2.4, 3.3, 6.2, 7.1]` | 4-arm barred spiral Milky Way galaxy, galactic bulge, dust lanes, and globular halo |
| `cosmicWebLayer` | `1.0 ly` | `[5.4, 6.4, 11.4, 12.0]` | Local Group, Virgo & Laniakea Superclusters, cosmic filaments, and observable horizon shell |

Every frame, each layer scales by `layer.unit / D` and translates by `-focusCurrent / layer.unit` (for floating-origin subtraction), keeping the focused body strictly at `[0, 0, 0]` with full 32-bit mantissa precision.

---

## 2. True 1:1 Physical Scaling & Dynamic Safe Zoom Floors

- **True Physical Radii**: Every Sol System body renders at its true physical radius in AU (`getObjectRadiusAu()` in `src/data/seedCatalog.ts`), where `Sol = 696,340 km` (`109.3× Earth`).
- **Beacon-to-Mesh Crossfade**: When a body's projected screen radius drops below ~2.5 pixels, its 3D mesh smoothly hands off to a soft Gaussian GPU beacon sprite (`createCosmicPointMaterial`) so planets and exotic objects stay discoverable across vast distances without inflating their true close-up scale.
- **Dynamic Safe Orbital Zoom Floor (`getMinSafeLogD()`)**:
  - Prevents the camera from ever clipping inside Sol, any planet, moon, exoplanet host star, or black hole event horizon.
  - **Sol (`sol-sun`)**: Strictly clamped at `logD >= -6.4` (`10^-6.4 ly` ≈ 3.76M km safe solar corona viewing orbit).
  - **Planets, Moons & Stars**: Dynamically computed from `trueRadiusLy` so the camera always halts at a clean orbital standoff outside the surface/atmosphere.
  - **Exotic Phenomena**: Black holes, quasars, pulsars, nebulae, and gas fields compute a per-object safe floor from `getExoticRenderRadiusLy(obj)` so event horizons remain crisp and unclipped while nebulae can be orbited smoothly.

---

## 3. WebGL2 Renderer & Post-Processing Pipeline

- **Renderer**: `THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })` with `ACESFilmicToneMapping` (`toneMappingExposure = 1.06`), `SRGBColorSpace`, and `RoomEnvironment` PMREM reflections for physically believable planetary surfaces.
- **Bloom Composer**: `EffectComposer` → `RenderPass` → `UnrealBloomPass` (calibrated subtle glow: `strength = 0.43`, `radius = 0.56`, `threshold = 0.25`) → `OutputPass`.
- **Context Loss Resilience**: Listens to `webglcontextlost` and `webglcontextrestored` events and surfaces a clean recovery overlay via `onContextLost`.

---

## 4. Procedural PBR Canvas Textures (`src/engine/proceduralTextures.ts`)

Zero external texture assets are required for Sol System or exoplanet surfaces. `createPlanetAlbedoTexture()` and `createCloudDeckTexture()` deterministically synthesize `512 × 256` equirectangular `SRGBColorSpace` canvas textures with up to `8×` anisotropic filtering across 8 visual archetypes:
- `terrestrial`: Deep ocean latitude gradients, procedural continents, arid belts, polar ice caps, plus a separate rotating `createCloudDeckTexture()` shell.
- `jovian`: Multi-band zonal atmospheric belts, turbulent eddy wisps, and a procedural Great Red Spot vortex.
- `saturnian`: Pale gold/ochre smooth atmospheric bands.
- `martian`: Iron-oxide regolith with dark basaltic albedo regions and polar caps.
- `venusian`: Dense sulfuric super-rotating cloud streaks.
- `ice_giant`: Methane-cyan/azure atmospheric gradients with high-altitude cirrus bands.
- `icy`: Fractured cryovolcanic tectonic lineae (Europa, Pluto, TNOs).
- `rocky`: Multi-scale shaded impact crater fields (Mercury, Luna, Callisto, asteroids).

---

## 5. Complete Custom GLSL Shader Reference (`src/engine/shaders.ts`)

Lighthouse implements **10 custom GLSL `ShaderMaterial` factories**:

### 1. `createCosmicPointMaterial(baseSize, options)`
- **Purpose**: Airy-disk / Gaussian star cores and distant beacons with soft chromatic halos.
- **Key Innovation**: GPU vertex-stage near/far depth fade (`smoothstep(0.08, 1.25, viewDist)` and `1.0 - smoothstep(9500.0, 15200.0, viewDist)`) eliminates abrupt star popping around the Milky Way and camera clip planes. Tuned with gentle glare (`halo * 0.538`, `core * 0.41`).

### 2. `createStarPhotosphereMaterial(coreHex, rimHex)`
- **Purpose**: Boiling 3D convective plasma granulation on Sol and exoplanet host stars.
- **Algorithm**: Domain-warped 4-octave 3D fractional Brownian motion (`fbm(p + fbm(p * 1.6))`) advected by `uTime`, combined with physical Eddington-inspired limb darkening (`pow(ndotv, 0.55)`).

### 3. `createCoronaHaloMaterial(colorHex)`
- **Purpose**: Camera-facing additive radial stellar corona and galactic nucleus glow.
- **Algorithm**: Gaussian core (`exp(-r*r*9.5)`) plus animated angular coronal streamers (`sin(angle*8 + uTime*0.6) * cos(angle*5 - uTime*0.4)`).

### 4. `createAtmosphereMaterial(colorHex, intensity)`
- **Purpose**: Rayleigh Fresnel scattering rim shell around Earth, Venus, Mars, Titan, and gas giants.
- **Algorithm**: View-dependent Fresnel power law `pow(1.0 - dot(vNormal, vViewDir), 2.8)`.

### 5. `createPlanetaryRingMaterial(innerHex, outerHex, isSaturn)`
- **Purpose**: Concentric procedural planetary ring bands for Saturn and Uranus.
- **Algorithm**: Multi-frequency radial wave interference (`sin(t * 72.0) * cos(t * 23.0)` + fine `190.0` ripples) with explicit optical gaps for Saturn's **Cassini Division** (`t ≈ 0.62`) and **Encke Gap** (`t ≈ 0.84`).

### 6. `createAccretionDiskMaterial(primaryHex, secondaryHex)`
- **Purpose**: Relativistic turbulent plasma disk for black holes and quasars.
- **Algorithm**:
  - Differential Keplerian shear: `swirl = angle + 4.8 / (t + 0.28) - uTime * (1.8 / (t + 0.35))` (innermost stable circular orbit spins fastest).
  - 4-octave 2D FBM spiral turbulence + ISCO thermal peak (`exp(-t * 5.5) * 1.35`).
  - **Relativistic Doppler beaming**: Approaching limb (`cos(angle + 0.65)`) brightens and blue-shifts toward `vec3(0.75, 0.92, 1.0)`.

### 7. `createEinsteinLensingRingMaterial(primaryHex)`
- **Purpose**: Camera-aligned gravitational lensing halo and razor-sharp Event Horizon Telescope-inspired photon ring.
- **Algorithm**: NaN-safe squared-distance Gaussian photon sphere (`dRing = (r - 0.355) / 0.032; exp(-(dRing * dRing))`), warped secondary lensed accretion halo (`r = 0.45`), asymmetric Doppler brightening, and a strict interior shadow mask (`smoothstep(0.295, 0.335, r)`) keeping the black hole shadow pitch-black across all WebGL2/ANGLE/Metal drivers.

### 8. `createRelativisticJetMaterial(colorHex)`
- **Purpose**: Twin collimated bipolar synchrotron plasma jets for quasars (`3C 273`, `3C 48`, `J0313-1806`) and active SMBHs (`M87*`, `Cygnus X-1`, `TON 618`).
- **Algorithm**: Dual-cone additive shader with cylindrical Fresnel edge softening (`pow(abs(dot(vNormal, vViewDir)), 0.75)`) and outward-propagating relativistic plasma knots (`sin(along * 26.0 - uTime * 3.8) * cos(along * 11.0 - uTime * 2.1)`).

### 9. `createVolumetricNebulaMaterial(primaryHex, secondaryHex, mode, seed)`
- **Purpose**: **True 3D Volumetric Raymarched Cloud Shader** across 3 astrophysical radiative-transfer modes (`'nebula'`, `'gas_cloud'`, `'snr'`), rendered on a single unit bounding `SphereGeometry` with `side: THREE.BackSide` and `THREE.NormalBlending` front-to-back compositing.
- **Algorithm**:
  - Each frame, `UniverseEngine` computes the exact object-local camera coordinate `uCameraLocal = (Q^{-1} * cameraWorld - groupPos) / scaleWorld` in 64-bit precision with zero GC allocations.
  - The fragment shader analytically intersects the ray with the unit sphere (`tNear = max(0.0, -b - sqrt(disc))`), marching **24 screen-space jittered volumetric steps** through contrast-stretched, domain-warped 4-octave 3D FBM density fields.
  - Because `tNear` clamps cleanly at `0.0` on a `BackSide` sphere, orbiting right up to or inside the outer nebula wisps produces **zero clipping, zero flat card seams, and true 360° 3D parallax**.
- **Modes**:
  - `mode = 0` (`nebula`): Luminous ionized H-II / [O III] gas tendrils and glowing star-forming core (`Orion`, `Eagle`, `Carina`, `Ring`, `Helix`).
  - `mode = 1` (`gas_cloud`): Radiative-transfer dark dust pillars that physically absorb background starlight while glowing warmly along backlit ionization fronts (`Horsehead`, `Sagittarius B2`, `Perseus`).
  - `mode = 2` (`snr`): Filamentary expanding 3D spherical supernova shockwave shell (`r ≈ 0.68`, NaN-safe squared Gaussian) wrapping a glowing synchrotron pulsar wind interior (`Crab`, `Veil`, `Cassiopeia A`).

### 10. `createPulsarBeamMaterial(colorHex)`
- **Purpose**: Rapidly sweeping magnetic lighthouse beams tilted relative to the neutron star's spin axis (`Vela Pulsar`, `PSR J0437-4715`, `Crab Pulsar`).
- **Algorithm**: Fresnel-softened volumetric twin cones with high-frequency outward synchrotron pulse waves (`sin(along * 18.0 - uTime * 9.0)`) attached to an animated `spinPivot`.

<!-- LIGHTHOUSE_AUTO_DOCS_RENDERING_AND_SHADERS_MD_START -->
## Auto-Synced Coverage Notes (2026-12-14)

- **createCosmicWarpSkyMaterial** (`undocumented_shader`): Custom WebGL2 shader factory "createCosmicWarpSkyMaterial" is missing from docs/RENDERING_AND_SHADERS.md.
- **src/engine/UniverseEngine.ts** (`stale_doc`): Source file "src/engine/UniverseEngine.ts" changed since v1.0.1; verify or auto-sync docs/RENDERING_AND_SHADERS.md.
- **src/engine/shaders.ts** (`stale_doc`): Source file "src/engine/shaders.ts" changed since v1.0.1; verify or auto-sync docs/RENDERING_AND_SHADERS.md.
<!-- LIGHTHOUSE_AUTO_DOCS_RENDERING_AND_SHADERS_MD_END -->
