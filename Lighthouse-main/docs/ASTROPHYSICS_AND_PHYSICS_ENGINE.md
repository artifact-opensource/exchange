# Lighthouse — Astrophysics & Physics Engine

> **Module ownership**: `src/physics/orbitalPhysics.ts`, `src/data/seedCatalog.ts`  
> **Primary Innovations**: Dual-mode 3D Keplerian + Symplectic Velocity-Verlet N-body gravitational integrator, 1PN General Relativistic perihelion precession, exact 1:1 physical radii across 20+ orders of magnitude, and live Jupiter mass perturbation laboratory.

---

## 1. Fundamental Constants & Coordinate Frames

Lighthouse defines all canonical astronomical constants in `src/data/seedCatalog.ts` and `src/physics/orbitalPhysics.ts`:

| Constant | Value | Meaning |
| --- | --- | --- |
| `AU_IN_LY` | `1.58125e-5` | Light-years per Astronomical Unit |
| `KM_IN_AU` | `1 / 149,597,870.7` | AU per kilometer (IAU 2012 exact AU) |
| `EARTH_RADIUS_KM` | `6,371` km | Mean Earth radius |
| `SOLAR_RADIUS_KM` | `696,340` km | Nominal IAU radius of **Sol** (109.3 × Earth) |
| `GM_SUN` | `4 * π²` AU³/yr² | Standard gravitational parameter $G M_\odot$ |
| `C_AU_YR` | `63,241.077` AU/yr | Speed of light $c$ in AU per Julian year |
| `AU_YR_TO_KM_S` | `4.74047` km/s | Conversion factor from AU/yr to km/s |

### 1.1 Coordinate Systems
1. **Heliocentric Ecliptic → Three.js Right-Handed Space**:
   - Orbital computations run in classical ecliptic coordinates $(x_{\text{ecl}}, y_{\text{ecl}}, z_{\text{ecl}})$ with the ecliptic plane on $(x, y)$ and north ecliptic pole on $+z$.
   - Mapped to Three.js world space as $(X, Y, Z) = (x_{\text{ecl}}, +z_{\text{ecl}}, -y_{\text{ecl}})$ so the ecliptic plane lies cleanly on XZ and ecliptic north points along $+Y$.
2. **Equatorial J2000 → Three.js Light-Year Space (`equatorialToThree` / `coordsToThree`)**:
   - Given Right Ascension $\alpha = \text{RA}_{\text{hours}} \cdot 15^\circ$, Declination $\delta$, and distance $d$ (ly):
     $$X = d \cos\delta \cos\alpha,\quad Y = d \sin\delta,\quad Z = -d \cos\delta \sin\alpha$$
3. **Galactic Cartesian → Three.js (`galacticToThree`)**:
   - Applies the exact J2000 Galactic-to-Equatorial $3\times 3$ rotation matrix (`GAL_MATRIX`) so the 65,000-star procedural Milky Way barred spiral aligns accurately with the real sky coordinates of **Sagittarius A\*** (`RA 17.761h, Dec -29.008°, 26,670 ly`) and nearby H-II complexes.

---

## 2. Exact 1:1 Physical Scaling & Safe Zoom Floor

Every star, planet, dwarf planet, moon, and exoplanet uses its real physical mean radius via `getObjectRadiusAu(obj)`:
- **Sol**: `696,340 km` (`0.004655 AU`) — **109.3×** Earth's diameter and **10×** Jupiter's diameter.
- **Jupiter**: `69,911 km` — **10.97×** Earth.
- **Earth**: `6,371 km` (`4.259e-5 AU`); **Luna**: `1,737.4 km` (`0.273 ×` Earth).

To prevent camera clipping into photospheres, atmospheres, or planetary rings, `UniverseEngine.getMinSafeLogD()` enforces a dynamic per-object safe zoom perimeter:
- **Sol (`sol-sun`)**: Clamped at **`10^-6.4 ly`** ($\approx 5.41\,R_\odot$), cleanly framing Sol's boiling photosphere and radial corona without ever penetrating the star.
- **Planets / Moons / Exoplanets**: $3.5\times$ physical radius (or $6.2\times$ for ringed worlds like Saturn and Uranus).
- **Exotic Phenomena**: $2.15\times$ visual assembly radius for Black Holes/Quasars, $2.4\times$ for Pulsars, and $1.35\times$ for Volumetric Nebulae, Molecular Gas Fields, and Supernova Remnants.

---

## 3. Dual-Mode Orbital Physics Engine (`SolarSystemPhysicsEngine`)

### 3.1 Mode A — Exact 3D Keplerian Analytical Solver (`kepler3d`)
- Solves Kepler's equation $M = E - e \sin E$ via an 8-iteration Newton-Raphson solver (`solveEccentricAnomaly`) to $< 10^{-10}$ rad precision.
- Transforms perifocal position $(x_p, y_p)$ and velocity $(v_{xp}, v_{yp})$ into full 3D inclined space using longitude of ascending node $\Omega$, inclination $i$, and argument of periapsis $\omega$.
- Used for Sol System baseline mode, all planetary moons (`Luna`, `Io`, `Europa`, `Ganymede`, `Callisto`, `Titan`, `Charon`), and all confirmed exoplanet systems (`TRAPPIST-1`, `Proxima Centauri`, `51 Pegasi`, `55 Cancri`, `HD 209458`, plus NASA TAP ingested systems).

### 3.2 Mode B — Symplectic Velocity-Verlet N-Body Integrator (`nbody_verlet`)
- Integrates mutual Newtonian gravitational accelerations among Sol and all heliocentric bodies in the center-of-momentum frame (including Sol's gravitational reflex velocity):
  $$\mathbf{a}_i = \sum_{j \neq i} \frac{G M_j (\mathbf{r}_j - \mathbf{r}_i)}{\left(|\mathbf{r}_j - \mathbf{r}_i|^2 + \epsilon^2\right)^{3/2}}$$
- **Adaptive Sub-Stepping**: Clamps maximum sub-step to `0.0025 yr` ($\approx 0.91$ days, up to 40 sub-steps per frame) so inner Mercury ($P = 0.2408$ yr) remains unconditionally symplectic and energy-conserving.
- **1PN General Relativistic Correction (`relativity1PN`)**: For inner orbits ($r < 2.0$ AU) relative to Sol, adds the Einstein–Infeld–Hoffmann first post-Newtonian acceleration term:
  $$\mathbf{a}_{\text{1PN}} = \frac{G M_\odot}{c^2 r^3}\left[\left(\frac{4 G M_\odot}{r} - v^2\right)\mathbf{r} + 4(\mathbf{r}\cdot\mathbf{v})\mathbf{v}\right]$$
  reproducing Mercury's relativistic perihelion advance.
- **Live Jupiter Perturbation Lab**: `setJupiterMassMultiplier(mult)` lets researchers scale Jupiter's mass from `0.1×` to `25×` in real time to observe orbital resonances, eccentricity pumping, and system-wide energy diagnostics (`energyDriftPct`).

---

## 4. Habitable Zone & Per-Body Telemetry

- **Conservative Habitable Zone (`computeHabitableZoneAu`)**: Computes circumstellar inner and outer liquid-water boundaries from bolometric luminosity $L / L_\odot$:
  $$r_{\text{in}} = \sqrt{\frac{L}{1.1}}\text{ AU},\qquad r_{\text{out}} = \sqrt{\frac{L}{0.53}}\text{ AU}$$
  Rendered as subtle emerald translucent rings around Sol and every exoplanet host star.
- **Live Orbital Telemetry (`getTelemetry`)**: Streams instantaneous heliocentric distance $r$ (AU), orbital velocity $v$ (km/s), specific orbital energy $\varepsilon = \tfrac{1}{2}v^2 - GM_\odot/r$, specific angular momentum $|\mathbf{L}| = |\mathbf{r}\times\mathbf{v}|$, and local solar escape velocity $v_{\text{esc}} = \sqrt{2 G M_\odot / r}$ to the HUD at ~12 Hz.
