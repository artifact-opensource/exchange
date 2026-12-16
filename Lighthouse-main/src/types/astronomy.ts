export type CatalogCategory =
  | 'star_solar'
  | 'planet'
  | 'dwarf_planet'
  | 'moon'
  | 'minor_body'
  | 'nearby_star'
  | 'exoplanet_host'
  | 'exoplanet'
  | 'black_hole'
  | 'quasar'
  | 'nebula'
  | 'gas_field'
  | 'pulsar'
  | 'supernova_remnant'
  | 'deep_sky'
  | 'extragalactic';

export type DataProvenance = 'observed' | 'ingested_api' | 'gemini_agent' | 'user_upload';

export type PhysicsSolverMode = 'kepler3d' | 'nbody_verlet';

export type SimilarityMode = 'hybrid' | 'semantic' | 'physical';

export interface OrbitalElements {
  /** Semi-major axis in AU (for planets/minor bodies/exoplanets) or km (for moons) */
  semiMajorAxisAu: number;
  /** Orbital eccentricity (0 = circular, <1 = elliptical) */
  eccentricity: number;
  /** Orbital period in Earth years (for heliocentric) or Earth days (for moons/exoplanets when periodDays set) */
  periodYears: number;
  periodDays?: number;
  /** Orbital inclination to ecliptic in degrees */
  inclinationDeg: number;
  /** Longitude of ascending node (Omega) in degrees */
  ascendingNodeDeg: number;
  /** Argument of periapsis (omega) in degrees */
  argPeriapsisDeg: number;
  /** Initial mean anomaly at J2000 epoch in radians */
  meanAnomalyRad: number;
}

export interface EquatorialCoords {
  /** Right Ascension in hours (0..24) */
  raHours: number;
  /** Declination in degrees (-90..+90) */
  decDeg: number;
  /** Distance from Sol in light-years */
  distanceLy: number;
}

export interface CatalogObject {
  id: string;
  name: string;
  category: CatalogCategory;
  parentId?: string;
  /** Hex display color */
  color: string;
  /** Spectral class for stars (O, B, A, F, G, K, M, R, D, L, T) */
  spectralClass?: string;
  /** Equatorial position relative to Sun (for stars, exoplanet hosts, deep sky, extragalactic) */
  coords?: EquatorialCoords;
  /** 3D orbital elements relative to parent (Sun, planet, or exoplanet host star) */
  orbit?: OrbitalElements;
  /** Mass in Earth masses (planets/moons) or Solar masses (stars/galaxies — see massUnit) */
  massValue?: number;
  massUnit?: 'M_earth' | 'M_sun' | 'M_jup';
  /** Mean radius in km (planets/moons) or Solar radii (stars) or light-years (nebulae/galaxies) */
  radiusValue?: number;
  radiusUnit?: 'km' | 'R_earth' | 'R_sun' | 'ly';
  /** Surface or effective equilibrium temperature in Kelvin */
  temperatureK?: number;
  /** Bolometric luminosity in Solar luminosities (stars) */
  luminositySolar?: number;
  /** Planet or cosmic phenomenon visual archetype for procedural shader */
  visualStyle?:
    | 'sun'
    | 'rocky'
    | 'venusian'
    | 'terrestrial'
    | 'martian'
    | 'jovian'
    | 'saturnian'
    | 'ice_giant'
    | 'icy'
    | 'star'
    | 'black_hole'
    | 'quasar'
    | 'nebula'
    | 'gas_cloud'
    | 'snr'
    | 'galaxy'
    | 'pulsar';
  /** Secondary emission or dust color hex for multi-band volumetric shaders */
  secondaryColor?: string;
  /** Has planetary ring system */
  hasRings?: boolean;
  /** Has relativistic bipolar synchrotron jets (M87*, quasars, AGN) */
  hasJet?: boolean;
  /** Cosmological redshift z (quasars, AGN, distant galaxies) */
  redshift?: number;
  /** Surface gravity in m/s^2 (planets, moons, dwarf planets) */
  gravityMs2?: number;
  /** Mean bulk density in g/cm^3 */
  densityGcm3?: number;
  /** Surface escape velocity in km/s */
  escapeVelocityKmS?: number;
  /** Axial obliquity / tilt in degrees */
  axialTiltDeg?: number;
  /** Pulsar rotation period in milliseconds */
  spinPeriodMs?: number;
  /** Event horizon Schwarzschild radius in km (black holes, quasars) */
  schwarzschildRadiusKm?: number;
  /** Apparent magnitude (Gaia G / optical V) */
  apparentMag?: number;
  /** Heliocentric / barycentric radial velocity in km/s */
  radialVelKmS?: number;
  /** Discovery year (optional) */
  discoveryYear?: number;
  /** Rich scientific summary for RAG indexing */
  summary: string;
  /** Scientific tags for multi-faceted search */
  tags: string[];
  /** Provenance & source tracking */
  provenance: DataProvenance;
  source: string;
  ingestedAt: string;
}

export interface DossierMediaItem {
  title: string;
  thumbUrl: string;
  credit?: string;
  dateCreated?: string;
  description?: string;
}

export interface SurveyCutoutItem {
  survey: string;
  band: 'Optical' | 'Infrared' | 'Near-Infrared' | 'X-Ray' | 'Radio';
  imageUrl: string;
  fovDeg: number;
  source: string;
}

export interface SolarWeatherSnapshot {
  latestFlareClass?: string;
  latestFlareTime?: string;
  activeRegionsCount?: number;
  maxSpotClass?: string;
  observedDate?: string;
}

export interface ObjectDossier {
  id: string;
  objectName: string;
  wikipediaTitle?: string;
  wikipediaUrl?: string;
  wikipediaExtract?: string;
  thumbnailUrl?: string;
  nasaImages: DossierMediaItem[];
  surveyCutouts?: SurveyCutoutItem[];
  solarWeather?: SolarWeatherSnapshot;
  physicalSpecs?: {
    gravityMs2?: number;
    densityGcm3?: number;
    escapeVelocityKmS?: number;
    axialTiltDeg?: number;
    sideralOrbitDays?: number;
    sideralRotationHours?: number;
    discoveredBy?: string;
    discoveryDate?: string;
    moonsCount?: number;
    objectType?: string;
    spectralType?: string;
    redshift?: number;
    nedType?: string;
    nedVelocityKmS?: number;
    horizonsEpoch?: string;
  };
  sources: string[];
  fetchedAt: string;
}

export interface VectorRecord {
  id: string;
  /** Dense semantic embedding from gemini-embedding-2 (or null if pending) */
  semanticVector: number[] | null;
  /** Deterministic 14-dimensional normalized astrophysical parameter vector */
  physicalVector: number[];
  /** Timestamp of last embedding generation */
  updatedAt: string;
  embeddingModel?: string;
}

export interface KnowledgeCompleteness {
  scorePct: number;
  filledCount: number;
  totalChecks: number;
  missingLabels: string[];
  hasDossier: boolean;
  hasImagery: boolean;
}

export type KnowledgeMapMode = 'hr_diagram' | 'sky_coverage' | 'concept_graph';

export interface SimilarityNeighbor {
  object: CatalogObject;
  score: number;
  semanticScore: number | null;
  physicalScore: number;
  sharedConcepts: string[];
  physicalBasis: string;
}

export interface SimilarityPoint2D {
  id: string;
  name: string;
  category: CatalogCategory;
  color: string;
  x: number;
  y: number;
  provenance: DataProvenance;
}

export type PropulsionProfileId =
  | 'ion_probe'
  | 'laser_sail'
  | 'fusion_torch_1g'
  | 'alcubierre_survey';

export interface TravelLeg {
  index: number;
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  distanceLy: number;
  distanceAu: number;
  shipTimeYears: number;
  earthTimeYears: number;
  peakBetaC: number;
  bearingRaHours: number;
  bearingDecDeg: number;
}

export interface TravelItinerary {
  originId: string;
  originName: string;
  destinationId: string;
  destinationName: string;
  profileId: PropulsionProfileId;
  profileLabel: string;
  directDistanceLy: number;
  totalPathDistanceLy: number;
  totalShipTimeYears: number;
  totalEarthTimeYears: number;
  lightTimeYears: number;
  peakBetaC: number;
  legs: TravelLeg[];
  waypointIds: string[];
  usesSteppingStones: boolean;
}

export interface RagQueryResponse {
  answer: string;
  citations: Array<{
    id: string;
    name: string;
    score: number;
    category: CatalogCategory;
  }>;
  model: string;
}

export interface PhysicsBodyTelemetry {
  id: string;
  name: string;
  /** Heliocentric distance in AU */
  distanceAu: number;
  /** Instantaneous orbital speed in km/s */
  speedKmS: number;
  /** Specific orbital energy in AU^2 / yr^2 */
  specificEnergy: number;
  /** Specific angular momentum magnitude in AU^2 / yr */
  angularMomentum: number;
  /** Escape velocity from Sun at current r in km/s */
  escapeVelocityKmS: number;
  /** Current 3D heliocentric position in AU */
  positionAu: [number, number, number];
  /** Current 3D velocity in AU/yr */
  velocityAuYr: [number, number, number];
}

export interface SystemPhysicsDiagnostics {
  solverMode: PhysicsSolverMode;
  simTimeYears: number;
  totalEnergy: number;
  energyDriftPct: number;
  jupiterMassMultiplier: number;
  relativity1PN: boolean;
  mercury1PNRateArcsecCy: number;
  bodyCount: number;
}

export interface IngestionLogEntry {
  id: string;
  timestamp: string;
  source: string;
  addedCount: number;
  updatedCount: number;
  status: 'success' | 'error';
  message: string;
}

export type AgentFocusDomain =
  | 'auto_balance'
  | 'habitable_exoplanets'
  | 'black_holes_quasars'
  | 'nebulae_pulsars'
  | 'deep_sky_nebulae'
  | 'extragalactic_clusters'
  | 'solar_minor_bodies';

export interface CronRunRecord {
  id: string;
  timestamp: string;
  trigger: 'scheduled' | 'manual';
  domain: AgentFocusDomain;
  addedCount: number;
  addedNames: string[];
  status: 'success' | 'error';
  error?: string;
  durationMs: number;
}

export interface CronAgentStatus {
  enabled: boolean;
  intervalHours: number;
  focusDomain: AgentFocusDomain;
  isRunning: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  totalCycles: number;
  totalDiscovered: number;
  recentRuns: CronRunRecord[];
}

export type HarvesterSourceId =
  | 'gaia_dr3'
  | 'simbad_exotic'
  | 'sdss_dr18'
  | 'openngc_deepsky'
  | 'nasa_exoplanets'
  | 'jpl_sbdb'
  | 'jpl_cneos'
  | 'jpl_horizons'
  | 'wikidata_sol'
  | 'noaa_swpc'
  | 'body_enrichment';

export interface HarvesterSourceProgress {
  id: HarvesterSourceId;
  label: string;
  description: string;
  enabled: boolean;
  cursorLabel: string;
  totalFetched: number;
  totalCycles: number;
  cooldownMinutes: number;
  lastRunAt: string | null;
  nextEligibleAt: string | null;
  lastStatus: 'idle' | 'success' | 'error' | 'exhausted';
  lastMessage?: string;
}

export interface HarvesterCycleRecord {
  id: string;
  timestamp: string;
  trigger: 'scheduled' | 'manual';
  sourceId: HarvesterSourceId | 'multi_batch';
  sourceLabel: string;
  addedCount: number;
  enrichedCount: number;
  dossiersCachedCount: number;
  status: 'success' | 'error';
  message: string;
  durationMs: number;
}

export interface HarvesterStatus {
  enabled: boolean;
  intervalMinutes: number;
  isRunning: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  totalCycles: number;
  totalHarvestedObjects: number;
  totalEnrichedPatches: number;
  totalHarvestedDossiers: number;
  sources: HarvesterSourceProgress[];
  recentCycles: HarvesterCycleRecord[];
}
