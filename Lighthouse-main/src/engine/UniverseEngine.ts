import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type {
  CatalogObject,
  PhysicsBodyTelemetry,
  PhysicsSolverMode,
  SimilarityNeighbor,
  SystemPhysicsDiagnostics,
} from '../types/astronomy';
import {
  AU_IN_LY,
  KM_IN_AU,
  REAL_TIME_DAYS_PER_SEC,
  SOLAR_RADIUS_KM,
  getExoticRenderRadiusLy,
  getObjectRadiusAu,
  isExoticPhenomenonCategory,
} from '../data/seedCatalog';
import {
  computeHabitableZoneAu,
  computeKeplerianState3D,
  computeLunarState3D,
  coordsToThree,
  galacticToThree,
  sampleKeplerianOrbit3D,
  SolarSystemPhysicsEngine,
} from '../physics/orbitalPhysics';
import {
  createAccretionDiskMaterial,
  createAtmosphereMaterial,
  createCoronaHaloMaterial,
  createCosmicPointMaterial,
  createEinsteinLensingRingMaterial,
  createPlanetaryRingMaterial,
  createPulsarBeamMaterial,
  createRelativisticJetMaterial,
  createStarPhotosphereMaterial,
  createVolumetricNebulaMaterial,
} from './shaders';
import { createCloudDeckTexture, createPlanetAlbedoTexture } from './proceduralTextures';

const TAU = Math.PI * 2;
const CAMERA_K = 3.0;
const OBSERVABLE_HORIZON_LY = 4.65e10;
const MIN_LOG_D = -10.2;
const MAX_LOG_D = 11.2;
export const EARTH_TRANSITION_KM = 200_000;
export const EARTH_DISSOLVE_START_KM = 460_000;
const EARTH_MIN_LOG_D = Math.log10(EARTH_TRANSITION_KM * KM_IN_AU * AU_IN_LY);
const EARTH_DISSOLVE_START_LOG_D = Math.log10(EARTH_DISSOLVE_START_KM * KM_IN_AU * AU_IN_LY);
const PIXEL_RADIUS_FACTOR = 0.5 / Math.tan(THREE.MathUtils.degToRad(21));

// Sol's ~60.2 deg Galactic Apex trajectory vector through the Milky Way (XZ ecliptic plane, +Y ecliptic north)
const SOL_APEX_DIR = new THREE.Vector3(0.32, Math.sin(THREE.MathUtils.degToRad(60.2)), 0.37).normalize();
const SOL_APEX_U = new THREE.Vector3(1, 0, 0).cross(SOL_APEX_DIR).normalize();
const SOL_APEX_V = new THREE.Vector3().crossVectors(SOL_APEX_DIR, SOL_APEX_U).normalize();
const SOL_HELIX_SPEED_AU_YR = 7.4;
const HELIX_STEPS_PER_ORBIT = 72;
const HELIX_MAX_STEPS_PER_BODY = 640;
const HELIX_MIN_STEPS_PER_BODY = 144;
const HELIX_APEX_STREAKS = 42;
const HELIX_CORRIDOR_MIN_AU = -210;
const HELIX_CORRIDOR_MAX_AU = 55;
const HELIX_CORRIDOR_LEN_AU = HELIX_CORRIDOR_MAX_AU - HELIX_CORRIDOR_MIN_AU;

function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface LayerVisibilityState {
  id: string;
  name: string;
  color: string;
  provenance: string;
  opacity: number;
}

export interface EngineTelemetryTick {
  logD: number;
  minLogD: number;
  viewRadiusLy: number;
  simTimeYears: number;
  layers: LayerVisibilityState[];
  diagnostics: SystemPhysicsDiagnostics;
  focusedTelemetry: PhysicsBodyTelemetry | null;
}

export interface EngineCallbacks {
  onSelectObject: (id: string) => void;
  onTelemetry: (tick: EngineTelemetryTick) => void;
  onContextLost?: (lost: boolean) => void;
  onEnterEarthSurface?: () => void;
  onEarthDissolveProgress?: (progress: number) => void;
}

interface ScaleLayer {
  id: string;
  name: string;
  unit: number;
  range: [number, number, number, number];
  color: string;
  provenance: string;
  group: THREE.Group;
  free?: boolean;
  opacity: number;
  opacityCallbacks: Array<(op: number) => void>;
}

interface ProjectedLabel {
  id: string;
  layer: ScaleLayer;
  anchor: THREE.Object3D;
  el: HTMLButtonElement;
  lo: number;
  hi: number;
  small?: boolean;
}

interface SolarBodyVisual {
  obj: CatalogObject;
  group: THREE.Group;
  meshGroup: THREE.Group;
  cloudMesh?: THREE.Mesh;
  trueRadiusAu: number;
  beaconMat: THREE.ShaderMaterial;
  moons: Array<{
    obj: CatalogObject;
    group: THREE.Group;
    mesh: THREE.Mesh;
    trueRadiusAu: number;
    beaconMat: THREE.ShaderMaterial;
  }>;
}

interface ExoSystemVisual {
  host: CatalogObject;
  hostPosLy: THREE.Vector3;
  group: THREE.Group;
  hostTrueRadiusAu: number;
  hostBeaconMat: THREE.ShaderMaterial;
  hostPhotosphereMat: THREE.ShaderMaterial;
  hostCoronaBillboard: THREE.Mesh;
  planets: Array<{
    obj: CatalogObject;
    group: THREE.Group;
    mesh: THREE.Mesh;
    trueRadiusAu: number;
    beaconMat: THREE.ShaderMaterial;
  }>;
}

interface ExoticPhenomenonVisual {
  obj: CatalogObject;
  posLy: THREE.Vector3;
  renderRadiusLy: number;
  group: THREE.Group;
  assemblyGroup: THREE.Group;
  beaconMat: THREE.ShaderMaterial;
  timeMaterials: THREE.ShaderMaterial[];
  opacityMaterials: THREE.ShaderMaterial[];
  basicOpacityMaterials: THREE.MeshBasicMaterial[];
  volumetricMaterials: THREE.ShaderMaterial[];
  billboards: THREE.Object3D[];
  spinPivot?: THREE.Object3D;
  spinRateRadSec?: number;
}

// Reusable math scratchpads (zero GC allocations inside render loop)
const _tmpVec = new THREE.Vector3();
const _focusTarget = new THREE.Vector3();
const _focusCurrent = new THREE.Vector3();
const _posA = new THREE.Vector3();
const _posB = new THREE.Vector3();
const _invWorldQuat = new THREE.Quaternion();
const _camInWorld = new THREE.Vector3();

function fadeRange(x: number, r: [number, number, number, number]): number {
  if (x <= r[0] || x >= r[3]) return 0;
  if (x < r[1]) {
    const t = (x - r[0]) / (r[1] - r[0]);
    return t * t * (3 - 2 * t);
  }
  if (x > r[2]) {
    const t = (r[3] - x) / (r[3] - r[2]);
    return t * t * (3 - 2 * t);
  }
  return 1;
}

function createCirclePoints(radius: number, plane: 0 | 1 | 2 = 0, segments = 128): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k < segments; k++) {
    const a = (k / segments) * TAU;
    const c = radius * Math.cos(a);
    const s = radius * Math.sin(a);
    if (plane === 1) pts.push(new THREE.Vector3(c, s, 0));
    else if (plane === 2) pts.push(new THREE.Vector3(0, c, s));
    else pts.push(new THREE.Vector3(c, 0, s));
  }
  return pts;
}

export class UniverseEngine {
  private container: HTMLElement;
  private labelHost: HTMLElement;
  private callbacks: EngineCallbacks;

  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private afterimagePass: AfterimagePass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private world: THREE.Object3D;

  private physics: SolarSystemPhysicsEngine;
  private catalog: CatalogObject[] = [];
  private catalogMap = new Map<string, CatalogObject>();

  private layers: ScaleLayer[] = [];
  private solarLayer!: ScaleLayer;
  private starsLayer!: ScaleLayer;
  private exoLayer!: ScaleLayer;
  private exoticLayer!: ScaleLayer;
  private milkyWayLayer!: ScaleLayer;
  private cosmicWebLayer!: ScaleLayer;

  private solarVisuals: SolarBodyVisual[] = [];
  private exoVisuals: ExoSystemVisual[] = [];
  private exoticVisuals: ExoticPhenomenonVisual[] = [];
  private starAnchors = new Map<string, THREE.Object3D>();
  private labels: ProjectedLabel[] = [];

  // Dynamic visual overlays
  private velocityVectorsLine: THREE.LineSegments | null = null;
  private eclipticGridGroup: THREE.Group | null = null;
  private solarOrbitLines: THREE.LineLoop[] = [];
  private exoOrbitLines: THREE.LineLoop[] = [];
  private habitableZoneRing: THREE.Mesh | null = null;
  private similarityLinksLine: THREE.LineSegments | null = null;
  private similarityNeighbors: SimilarityNeighbor[] = [];
  private navigationRouteLine: THREE.LineSegments | null = null;
  private navigationWaypointIds: string[] = [];
  private sunPhotosphereMat: THREE.ShaderMaterial | null = null;
  private sunCoronaMat: THREE.ShaderMaterial | null = null;
  private sunCoronaBillboard: THREE.Mesh | null = null;
  private sunBeaconMat: THREE.ShaderMaterial | null = null;
  private sunTrueRadiusAu = SOLAR_RADIUS_KM * KM_IN_AU;
  private exoStarLight: THREE.PointLight | null = null;
  private focalStarGroup: THREE.Group | null = null;
  private focalStarPhotosphereMat: THREE.ShaderMaterial | null = null;
  private focalStarCoronaMat: THREE.ShaderMaterial | null = null;
  private focalStarCoronaBillboard: THREE.Mesh | null = null;
  private focalStarActiveId: string | null = null;

  // Interactive camera & simulation state
  public logD = -3.0;
  private targetLogD: number | null = null;
  private focusBlend: {
    startPos: THREE.Vector3;
    targetId: string;
    elapsed: number;
    duration: number;
  } | null = null;
  private solarOriginGroup: THREE.Group | null = null;
  private solarFocusAu = new THREE.Vector3();
  private lastEarthSurfaceTriggerAt = 0;
  private earthSurfaceCooldownUntil = 0;
  private lastEarthDissolveEmitted = 0;
  private flightAnim: {
    startPos: THREE.Vector3;
    targetId: string;
    startLogD: number;
    peakLogD: number;
    endLogD: number;
    elapsed: number;
    duration: number;
  } | null = null;
  private yaw = 0.42;
  private pitch = 0.48;
  private targetYaw = 0.42;
  private targetPitch = 0.48;
  private yawVelocity = 0;
  private pitchVelocity = 0;
  private lastTapTime = 0;
  private lastTapPos: [number, number] = [0, 0];
  private twoFingerTapStart = 0;
  private twoFingerMoved = false;
  private wasMultiTouch = false;
  public timeRateDaysPerSec = REAL_TIME_DAYS_PER_SEC;
  public journeyActive = false;
  private journeyDir = 1;
  public labelsVisible = true;
  public vectorsVisible = false;
  public gridVisible = true;
  public orbitsVisible = true;
  public similarityLinksVisible = true;
  public galacticHelixActive = false;
  private galacticHelixGroup: THREE.Group | null = null;
  private galacticHelixTrailsLine: THREE.LineSegments | null = null;
  private galacticHelixTrailsMat: THREE.LineBasicMaterial | null = null;
  private galacticHelixBodies: Array<{
    sv: SolarBodyVisual;
    tauSpanYears: number;
    steps: number;
    color: THREE.Color;
  }> = [];
  private galacticHelixApexLine: THREE.LineSegments | null = null;
  private galacticHelixApexMat: THREE.LineBasicMaterial | null = null;
  private galacticHelixStreakSeeds: Array<{
    u: number;
    v: number;
    phase: number;
    len: number;
    isCore: boolean;
  }> = [];
  public focusedId = 'sol-sun';
  public scaleFactor = 1.0;
  public expansionRate = 2e6;
  public expansionPaused = false;

  public setMotionBlurIntensity(intensity: number): void {
    const clamped = THREE.MathUtils.clamp(intensity, 0, 0.92);
    if (this.afterimagePass) {
      this.afterimagePass.enabled = clamped > 0.005;
      this.afterimagePass.damp = clamped;
    }
  }

  private width = 1;
  private height = 1;
  private frameId = 0;
  private disposed = false;
  private lastPerfNow = performance.now();
  private lastTelemetryEmit = 0;
  private shaderTime = 0;

  private pointers = new Map<number, [number, number]>();
  private disposableTextures: THREE.Texture[] = [];
  private sharedSphereGeo = new THREE.SphereGeometry(1, 32, 24);
  private sharedLowSphereGeo = new THREE.SphereGeometry(1, 18, 14);
  private sharedPlaneGeo = new THREE.PlaneGeometry(1, 1);

  constructor(
    container: HTMLElement,
    labelHost: HTMLElement,
    initialCatalog: CatalogObject[],
    callbacks: EngineCallbacks
  ) {
    this.container = container;
    this.labelHost = labelHost;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.cursor = 'grab';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.style.userSelect = 'none';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x000000);
    // Natural astronomical telephoto FOV (42 deg) removes wide-angle sphere warping & improves depth precision
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.04, 65000);
    this.camera.position.z = CAMERA_K;

    // Subtle specular reflection env at very low intensity so night hemispheres stay authentically dark
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.042;
    pmrem.dispose();
    this.disposableTextures.push(envTex);

    // High-contrast deep-space fill (lets sunlit planetary crescents pop crisply against dark night sides)
    const hemi = new THREE.HemisphereLight(0x9bc2ff, 0x020408, 0.11);
    this.scene.add(hemi);

    this.world = new THREE.Object3D();
    this.scene.add(this.world);

    // Post-processing Bloom on hardware GPUs (reigned-in glare profile)
    if (!this.isSoftwareGl) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.09, 0.25, 0.94);
      this.composer.addPass(this.bloomPass);
      this.afterimagePass = new AfterimagePass(0);
      this.afterimagePass.enabled = false;
      this.composer.addPass(this.afterimagePass);
      this.composer.addPass(new OutputPass());
    }

    this.physics = new SolarSystemPhysicsEngine(initialCatalog);

    this.initLayers();
    this.buildDecorativeBackdrop();
    this.buildMilkyWayLayer();
    this.buildCosmicWebBackground();
    this.updateCatalog(initialCatalog);
    this.initSimilarityOverlay();
    this.initNavigationRouteOverlay();
    this.initFocalStarAssembly();

    this.bindEvents();
    this.handleResize();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.lastPerfNow = performance.now();
    this.scheduleNextFrame();
  }

  private initLayers(): void {
    this.solarLayer = this.createLayer(
      'solar',
      'Sol System',
      AU_IN_LY,
      [-12.0, -11.5, -0.4, 0.3],
      '#34d399',
      'Observed · 1:1 Physical Scale · 3D Keplerian / N-Body Verlet',
      true
    );
    this.exoLayer = this.createLayer(
      'exo',
      'Exoplanet Systems',
      1,
      [-12.0, -11.5, -0.4, 0.3],
      '#38bdf8',
      'Observed + NASA TAP API · 1:1 Physical Scale orbital systems',
      true
    );
    this.starsLayer = this.createLayer(
      'stars',
      'Nearby Stars & Deep Sky',
      1,
      [-12.0, -11.5, 4.8, 6.2],
      '#34d399',
      'Observed · Gaia DR3 / Messier + Gemini Catalog Expansions'
    );
    this.milkyWayLayer = this.createLayer(
      'milkyway',
      'Milky Way Galaxy',
      1,
      [0.4, 1.4, 6.0, 7.6],
      '#f59e0b',
      'Procedural · 65k-star 4-arm barred log-spiral + bulge'
    );
    this.exoticLayer = this.createLayer(
      'exotic',
      'Exotic Phenomena & Gas Fields',
      1,
      [-12.0, -11.5, 13.0, 14.0],
      '#e879f9',
      'Observed + SIMBAD/SDSS/OpenNGC · Black holes, quasars, volumetric nebulae, gas clouds, pulsars',
      true
    );
    this.cosmicWebLayer = this.createLayer(
      'cosmicweb',
      'Galaxies & Cosmic Web',
      1,
      [4.4, 5.4, 13.0, 14.0],
      '#f59e0b',
      'Procedural filament web (70k nodes) · Real landmarks · Horizon 46.5 Gly'
    );
  }

  private createLayer(
    id: string,
    name: string,
    unit: number,
    range: [number, number, number, number],
    color: string,
    provenance: string,
    free = false
  ): ScaleLayer {
    const group = new THREE.Group();
    this.world.add(group);
    const layer: ScaleLayer = {
      id,
      name,
      unit,
      range,
      color,
      provenance,
      group,
      free,
      opacity: 0,
      opacityCallbacks: [],
    };
    this.layers.push(layer);
    return layer;
  }

  private addPoints(
    layer: ScaleLayer,
    positions: Float32Array,
    colors: Float32Array,
    sizes: Float32Array | null,
    baseSize: number,
    parent?: THREE.Object3D,
    sharpness = 3.6
  ): THREE.Points {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (sizes) {
      geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    } else {
      const ones = new Float32Array(positions.length / 3).fill(1);
      geo.setAttribute('aSize', new THREE.BufferAttribute(ones, 1));
    }
    const mat = createCosmicPointMaterial(baseSize, { opacity: 1, sharpness });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    (parent || layer.group).add(pts);
    layer.opacityCallbacks.push((op) => {
      mat.uniforms.uOpacity.value = op;
    });
    return pts;
  }

  private addOrbitLine(
    layer: ScaleLayer,
    points: THREE.Vector3[],
    colorHex: number,
    baseOpacity: number,
    parent?: THREE.Object3D,
    orbitRegistry?: THREE.LineLoop[]
  ): THREE.LineLoop {
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
      depthTest: false,
    });
    const loop = new THREE.LineLoop(geo, mat);
    loop.frustumCulled = false;
    if (orbitRegistry) {
      loop.visible = this.orbitsVisible;
      orbitRegistry.push(loop);
    }
    (parent || layer.group).add(loop);
    layer.opacityCallbacks.push((op) => {
      mat.opacity = op * baseOpacity;
    });
    return loop;
  }

  private registerLabel(
    id: string,
    layer: ScaleLayer,
    anchor: THREE.Object3D,
    text: string,
    lo: number,
    hi: number,
    small = false
  ): void {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = text;
    btn.className = small
      ? 'absolute left-0 top-0 pointer-events-auto text-[10px] font-medium text-slate-300/85 hover:text-sky-300 active:text-sky-200 transition-colors whitespace-nowrap px-2 py-1.5 -mt-1 rounded cursor-pointer touch-manipulation'
      : 'absolute left-0 top-0 pointer-events-auto text-[11px] font-semibold text-sky-100 hover:text-sky-300 active:text-sky-200 transition-colors whitespace-nowrap px-2 py-1.5 -mt-1 rounded cursor-pointer touch-manipulation';
    btn.style.textShadow = '0 1px 4px rgba(0,0,0,0.95)';
    btn.style.display = 'none';
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onSelectObject(id);
    });
    this.labelHost.appendChild(btn);
    this.labels.push({ id, layer, anchor, el: btn, lo, hi, small });
  }

  private clearDynamicLabels(layerIds: Set<string>): void {
    const remaining: ProjectedLabel[] = [];
    for (const lb of this.labels) {
      if (layerIds.has(lb.layer.id)) {
        lb.el.remove();
      } else {
        remaining.push(lb);
      }
    }
    this.labels = remaining;
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
      child.traverse((node) => {
        if ((node as THREE.Mesh).isMesh || (node as THREE.Points).isPoints || (node as THREE.Line).isLine) {
          const obj = node as THREE.Mesh;
          if (
            obj.geometry &&
            obj.geometry !== this.sharedSphereGeo &&
            obj.geometry !== this.sharedLowSphereGeo &&
            obj.geometry !== this.sharedPlaneGeo
          ) {
            obj.geometry.dispose();
          }
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else if (obj.material) {
            (obj.material as THREE.Material).dispose();
          }
        }
      });
    }
  }

  private buildDecorativeBackdrop(): void {
    const rand = makeRng(20261029);
    const count = 2600;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * TAU;
      const s = Math.sqrt(1 - u * u);
      const r = 62;
      pos.set([r * s * Math.cos(phi), r * u, r * s * Math.sin(phi)], i * 3);
      const b = 0.09 + 0.28 * rand() * rand();
      const tint = rand();
      col.set([b * (0.9 + 0.15 * tint), b * 0.94, b * (1.15 - 0.18 * tint)], i * 3);
      sizes[i] = 0.6 + rand() * 1.1;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const mat = createCosmicPointMaterial(2.1, { opacity: 0.55, sharpness: 5.2 });
    const bg = new THREE.Points(geo, mat);
    bg.frustumCulled = false;
    this.world.add(bg);
  }

  private buildMilkyWayLayer(): void {
    const rand = makeRng(8842101);
    const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(TAU * rand());
    const N = 65000;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const sizes = new Float32Array(N);

    for (let i = 0; i < N; i++) {
      let X: number;
      let Y: number;
      let Z: number;
      let cl: [number, number, number];
      let sz = 1.0;

      if (i < 13000) {
        // Barred galactic central bulge
        const ang = 0.45;
        const bx = gauss() * 3400;
        const by = gauss() * 1600;
        X = bx * Math.cos(ang) - by * Math.sin(ang);
        Y = bx * Math.sin(ang) + by * Math.cos(ang);
        Z = gauss() * 1500;
        cl = [1.0, 0.82, 0.52];
        sz = 1.15 + rand() * 0.9;
      } else if (i < 15500) {
        // Luminous magenta-cyan H-II star-forming knots along spiral arms
        const r = Math.min(46000, 3200 - 7800 * Math.log(rand() + 1e-9));
        const th = (i % 4) * (Math.PI / 2) + 4.7 * Math.log(r / 2500) + gauss() * 0.12;
        X = r * Math.cos(th);
        Y = r * Math.sin(th);
        Z = gauss() * 180;
        cl = rand() > 0.35 ? [0.95, 0.42, 0.72] : [0.45, 0.82, 1.0];
        sz = 1.9 + rand() * 1.6;
      } else {
        // 4 logarithmic spiral arms + halo
        const r = Math.min(54000, 2400 - 7800 * Math.log(rand() + 1e-9));
        const th = (i % 4) * (Math.PI / 2) + 4.7 * Math.log(r / 2500) + gauss() * 0.24;
        X = r * Math.cos(th);
        Y = r * Math.sin(th);
        Z = gauss() * (240 + r * 0.012);
        const y = Math.min(1, r / 26000);
        cl = [0.52 + 0.4 * (1 - y), 0.66 + 0.16 * (1 - y), 1.0 - 0.18 * (1 - y)];
        sz = 0.75 + rand() * 1.1;
      }

      const v = galacticToThree(X + 26670, Y, Z);
      const b = 0.32 + 0.55 * rand();
      pos.set(v, i * 3);
      col.set([cl[0] * b, cl[1] * b, cl[2] * b], i * 3);
      sizes[i] = sz;
    }

    this.addPoints(this.milkyWayLayer, pos, col, sizes, 3.1, undefined, 2.8);

    // Galactic Center bright anchor
    const gcPos = galacticToThree(26670, 0, 0);
    const gcMarker = new THREE.Object3D();
    gcMarker.position.set(gcPos[0], gcPos[1], gcPos[2]);
    this.milkyWayLayer.group.add(gcMarker);
    this.registerLabel('dso-sgr-a', this.milkyWayLayer, gcMarker, 'Galactic Centre (Sgr A*)', 3e3, 1.5e7);
  }

  private buildCosmicWebBackground(): void {
    const rand = makeRng(4419023);
    const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(TAU * rand());
    const N = 70000;
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const sizes = new Float32Array(N);
    const nodes: Array<[number, number, number]> = [];

    for (let i = 0; i < 240; i++) {
      const r = 4.25e10 * Math.cbrt(rand());
      const u = rand() * 2 - 1;
      const phi = rand() * TAU;
      const s = Math.sqrt(1 - u * u);
      nodes.push([r * s * Math.cos(phi), r * u, r * s * Math.sin(phi)]);
    }

    const dist = (a: [number, number, number], b: [number, number, number]) =>
      Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

    for (let i = 0; i < N; i++) {
      const a = nodes[(rand() * nodes.length) | 0];
      let x: number;
      let y: number;
      let z: number;

      if (rand() < 0.38) {
        // Supercluster nodes
        x = a[0] + gauss() * 5.8e8;
        y = a[1] + gauss() * 5.8e8;
        z = a[2] + gauss() * 5.8e8;
        sizes[i] = 1.2 + rand() * 1.1;
      } else {
        // Dark-matter filamentary bridges
        let b = nodes[(rand() * nodes.length) | 0];
        let tries = 0;
        while (tries++ < 25 && dist(a, b) > 1.9e10) {
          b = nodes[(rand() * nodes.length) | 0];
        }
        if (dist(a, b) > 1.9e10) b = a;
        const u = rand();
        x = a[0] + (b[0] - a[0]) * u + gauss() * 2.8e8;
        y = a[1] + (b[1] - a[1]) * u + gauss() * 2.8e8;
        z = a[2] + (b[2] - a[2]) * u + gauss() * 2.8e8;
        sizes[i] = 0.75 + rand() * 0.85;
      }

      pos.set([x, y, z], i * 3);
      const radialFrac = Math.min(1, Math.hypot(x, y, z) / OBSERVABLE_HORIZON_LY);
      const k = 0.34 + 0.54 * rand();
      // Subtle cosmological redshift gradient toward horizon
      col.set([k * (0.58 + 0.38 * radialFrac), k * (0.72 - 0.16 * radialFrac), k * (1.0 - 0.35 * radialFrac)], i * 3);
    }

    this.addPoints(this.cosmicWebLayer, pos, col, sizes, 3.0, undefined, 2.9);

    // 46.5 Gly Comoving Horizon Sphere Graticule
    ([0, 1, 2] as const).forEach((plane) => {
      this.addOrbitLine(this.cosmicWebLayer, createCirclePoints(OBSERVABLE_HORIZON_LY, plane, 160), 0x3b65a8, 0.55);
    });
    const edgeAnchor = new THREE.Object3D();
    edgeAnchor.position.set(OBSERVABLE_HORIZON_LY, 0, 0);
    this.cosmicWebLayer.group.add(edgeAnchor);
    this.registerLabel(
      'gal-coma',
      this.cosmicWebLayer,
      edgeAnchor,
      'Observable Universe Horizon (46.5 Gly comoving)',
      2e9,
      1e12
    );
  }

  public updateCatalog(newCatalog: CatalogObject[]): void {
    this.catalog = newCatalog;
    this.catalogMap.clear();
    for (const item of newCatalog) {
      this.catalogMap.set(item.id, item);
    }
    this.physics.syncCatalog(newCatalog);

    // Rebuild dynamic catalog-backed layers cleanly
    this.clearDynamicLabels(new Set(['solar', 'stars', 'exo', 'exotic']));
    this.rebuildSolarSystemLayer();
    this.rebuildNearbyStarsAndExtragalactic();
    this.rebuildExoplanetSystems();
    this.rebuildExoticPhenomenaLayer();
    this.rebuildSimilarityGeometry();
  }

  private rebuildSolarSystemLayer(): void {
    this.clearGroup(this.solarLayer.group);
    this.solarLayer.opacityCallbacks = [];
    this.solarVisuals = [];
    this.solarOrbitLines = [];

    this.solarOriginGroup = new THREE.Group();
    this.solarLayer.group.add(this.solarOriginGroup);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // 1. High-Fidelity Animated Sol at Exact 1:1 Physical Scale (R_sol = 696,340 km = 0.004655 AU)
    const solObj = this.catalogMap.get('sol-sun');
    this.sunTrueRadiusAu = solObj ? getObjectRadiusAu(solObj) : SOLAR_RADIUS_KM * KM_IN_AU;

    const sunGroup = new THREE.Group();
    this.solarOriginGroup.add(sunGroup);

    this.sunPhotosphereMat = createStarPhotosphereMaterial('#fff6d1', '#ff7b1c');
    const sunMesh = new THREE.Mesh(this.sharedSphereGeo, this.sunPhotosphereMat);
    sunMesh.scale.setScalar(this.sunTrueRadiusAu);
    sunGroup.add(sunMesh);

    this.sunCoronaMat = createCoronaHaloMaterial('#ffb347');
    this.sunCoronaBillboard = new THREE.Mesh(this.sharedPlaneGeo, this.sunCoronaMat);
    this.sunCoronaBillboard.scale.setScalar(this.sunTrueRadiusAu * 5.6);
    sunGroup.add(this.sunCoronaBillboard);

    // Distant Airy-disk beacon for Sol that smoothly crossfades out once Sol's true photosphere resolves
    const solBeaconGeo = new THREE.BufferGeometry();
    solBeaconGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
    solBeaconGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1.0, 0.92, 0.68]), 3));
    solBeaconGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array([1.0]), 1));
    this.sunBeaconMat = createCosmicPointMaterial(14.5, { opacity: 1, sharpness: 2.4 });
    const solBeaconPts = new THREE.Points(solBeaconGeo, this.sunBeaconMat);
    solBeaconPts.frustumCulled = false;
    sunGroup.add(solBeaconPts);

    // Zero-decay high-contrast solar point light so planets receive crisp day/night terminator lighting at any zoom scale
    const sunLight = new THREE.PointLight(0xfff6e5, 2.75, 0, 0);
    sunGroup.add(sunLight);

    this.solarLayer.opacityCallbacks.push((op) => {
      if (this.sunPhotosphereMat) this.sunPhotosphereMat.uniforms.uOpacity.value = op;
      if (this.sunCoronaMat) this.sunCoronaMat.uniforms.uOpacity.value = op * 0.48;
    });

    this.registerLabel('sol-sun', this.solarLayer, sunGroup, 'Sol', 0, 3.2e-3);

    // 2. Solar Habitable Zone Ring (0.95 - 1.67 AU)
    const hz = computeHabitableZoneAu(1.0);
    const hzGeo = new THREE.RingGeometry(hz.innerAu, hz.outerAu, 128);
    const hzMat = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.08,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.habitableZoneRing = new THREE.Mesh(hzGeo, hzMat);
    this.habitableZoneRing.rotation.x = -Math.PI / 2;
    this.solarOriginGroup.add(this.habitableZoneRing);
    this.solarLayer.opacityCallbacks.push((op) => {
      hzMat.opacity = this.gridVisible ? op * 0.075 : 0;
    });

    // 3. Ecliptic Polar Calibration Grid (1, 5, 10, 20, 30, 40 AU)
    this.eclipticGridGroup = new THREE.Group();
    this.solarOriginGroup.add(this.eclipticGridGroup);
    [1, 5, 10, 20, 30, 40].forEach((r) => {
      this.addOrbitLine(this.solarLayer, createCirclePoints(r, 0, 128), 0x1e293b, 0.35, this.eclipticGridGroup!);
    });
    this.eclipticGridGroup.visible = this.gridVisible;

    // 4. Planets, Dwarf Planets, and Minor Bodies (with full 3D inclined Keplerian orbits & PBR assemblies)
    const heliocentricBodies = this.catalog.filter(
      (obj) =>
        obj.parentId === 'sol-sun' &&
        (obj.category === 'planet' || obj.category === 'dwarf_planet' || obj.category === 'minor_body') &&
        obj.orbit
    );

    const cloudTex = createCloudDeckTexture(maxAniso);
    this.disposableTextures.push(cloudTex);
    const minorTexPool = new Map<string, THREE.CanvasTexture>();
    let minorBodyOrbitCount = 0;

    heliocentricBodies.forEach((obj, idx) => {
      if (!obj.orbit) return;
      const bodyGroup = new THREE.Group();
      this.solarLayer.group.add(bodyGroup);

      // 3D inclined orbit track (dim secondary tracks beyond first 24 minor bodies so inner Solar System stays clean)
      const isMinor = obj.category === 'minor_body';
      if (isMinor) minorBodyOrbitCount++;
      const orbitPts = sampleKeplerianOrbit3D(obj.orbit, isMinor ? 96 : 160).map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const orbitColor = isMinor ? 0x64748b : 0x3b4d6e;
      const orbitOp = isMinor ? (minorBodyOrbitCount > 24 ? 0.16 : 0.34) : 0.62;
      this.addOrbitLine(this.solarLayer, orbitPts, orbitColor, orbitOp, this.solarOriginGroup!, this.solarOrbitLines);

      // Composite Multi-Part 3D Planetary Assembly
      const meshGroup = new THREE.Group();
      bodyGroup.add(meshGroup);

      let tex: THREE.CanvasTexture;
      if (isMinor) {
        const poolKey = `${obj.visualStyle || 'rocky'}-${idx % 6}`;
        const cached = minorTexPool.get(poolKey);
        if (cached) {
          tex = cached;
        } else {
          tex = createPlanetAlbedoTexture(obj.visualStyle || 'rocky', obj.color, (idx % 6) * 7919 + 13, maxAniso);
          minorTexPool.set(poolKey, tex);
          this.disposableTextures.push(tex);
        }
      } else {
        tex = createPlanetAlbedoTexture(obj.visualStyle || 'rocky', obj.color, idx * 7919 + 13, maxAniso);
        this.disposableTextures.push(tex);
      }

      const isGasOrIceGiant =
        obj.visualStyle === 'jovian' || obj.visualStyle === 'saturnian' || obj.visualStyle === 'ice_giant';
      const surfaceMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness:
          obj.visualStyle === 'icy'
            ? 0.32
            : obj.visualStyle === 'terrestrial'
            ? 0.58
            : isGasOrIceGiant
            ? 0.72
            : 0.88,
        metalness: obj.visualStyle === 'icy' ? 0.04 : 0.0,
        transparent: false,
      });
      const surfaceMesh = new THREE.Mesh(this.sharedSphereGeo, surfaceMat);
      meshGroup.add(surfaceMesh);

      let cloudMesh: THREE.Mesh | undefined;
      if (obj.visualStyle === 'terrestrial') {
        const cloudMat = new THREE.MeshStandardMaterial({
          map: cloudTex,
          transparent: true,
          opacity: 0.75,
          depthWrite: false,
          roughness: 0.95,
          metalness: 0.0,
        });
        cloudMesh = new THREE.Mesh(this.sharedSphereGeo, cloudMat);
        cloudMesh.scale.setScalar(1.022);
        meshGroup.add(cloudMesh);
        this.solarLayer.opacityCallbacks.push((op) => {
          cloudMat.opacity = op * 0.75;
        });
      }

      // Rayleigh Atmospheric Rim Shell
      if (
        obj.visualStyle === 'terrestrial' ||
        obj.visualStyle === 'venusian' ||
        obj.visualStyle === 'jovian' ||
        obj.visualStyle === 'saturnian' ||
        obj.visualStyle === 'ice_giant' ||
        obj.visualStyle === 'martian'
      ) {
        const atmoColor =
          obj.visualStyle === 'terrestrial'
            ? '#60a5fa'
            : obj.visualStyle === 'martian'
            ? '#f97316'
            : obj.visualStyle === 'venusian'
            ? '#fde68a'
            : obj.color;
        const atmoMat = createAtmosphereMaterial(atmoColor, obj.visualStyle === 'terrestrial' ? 0.9 : 0.55);
        const atmoMesh = new THREE.Mesh(this.sharedSphereGeo, atmoMat);
        atmoMesh.scale.setScalar(1.08);
        meshGroup.add(atmoMesh);
        this.solarLayer.opacityCallbacks.push((op) => {
          atmoMat.uniforms.uOpacity.value = op;
        });
      }

      // Procedural Ring System (Saturn / Uranus)
      if (obj.hasRings) {
        const ringGeo = new THREE.RingGeometry(1.32, 2.42, 96);
        const isSaturn = obj.id === 'sol-saturn';
        const ringMat = createPlanetaryRingMaterial(isSaturn ? '#e6d3a7' : '#9edbe6', isSaturn ? '#b59d72' : '#5e96a8', isSaturn);
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2 - (isSaturn ? 0.46 : 1.45);
        meshGroup.add(ringMesh);
        this.solarLayer.opacityCallbacks.push((op) => {
          ringMat.uniforms.uOpacity.value = op * (isSaturn ? 0.88 : 0.45);
        });
      }

      // Exact 1:1 physical planetary radius in AU (Sol is 109.3x wider than Earth, Jupiter is 11x Earth)
      const trueRadiusAu = getObjectRadiusAu(obj);
      meshGroup.scale.setScalar(trueRadiusAu);

      // Bright beacon point so planet remains crisp at large AU distances; crossfades out when globe resolves
      const beaconCol = new THREE.Color(obj.color);
      const beaconGeo = new THREE.BufferGeometry();
      beaconGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
      beaconGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([beaconCol.r, beaconCol.g, beaconCol.b]), 3));
      beaconGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array([1]), 1));
      const beaconMat = createCosmicPointMaterial(obj.category === 'minor_body' ? 4.4 : 6.8, { opacity: 1, sharpness: 4.0 });
      const beaconPts = new THREE.Points(beaconGeo, beaconMat);
      beaconPts.frustumCulled = false;
      bodyGroup.add(beaconPts);

      this.registerLabel(
        obj.id,
        this.solarLayer,
        bodyGroup,
        obj.name,
        0,
        isMinor
          ? Math.max(obj.orbit.semiMajorAxisAu * AU_IN_LY * 12, 5e-5)
          : Math.max(obj.orbit.semiMajorAxisAu * AU_IN_LY * 90, 3.2e-3),
        obj.category === 'minor_body'
      );

      // Moons orbiting this planet at exact 1:1 physical scale
      const childMoons = this.catalog.filter((m) => m.category === 'moon' && m.parentId === obj.id && m.orbit);
      const moonVisuals = childMoons.map((m, mIdx) => {
        const mg = new THREE.Group();
        bodyGroup.add(mg);
        const mTex = createPlanetAlbedoTexture(m.visualStyle || 'rocky', m.color, (idx + 1) * 997 + mIdx * 31, maxAniso);
        this.disposableTextures.push(mTex);
        const mMat = new THREE.MeshStandardMaterial({
          map: mTex,
          roughness: m.visualStyle === 'icy' ? 0.36 : 0.88,
          metalness: 0.0,
          transparent: false,
        });
        const mMesh = new THREE.Mesh(this.sharedLowSphereGeo, mMat);
        const moonRadiusAu = getObjectRadiusAu(m);
        mMesh.scale.setScalar(moonRadiusAu);
        mg.add(mMesh);

        const mc = new THREE.Color(m.color);
        const mBeaconGeo = new THREE.BufferGeometry();
        mBeaconGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
        mBeaconGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([mc.r, mc.g, mc.b]), 3));
        mBeaconGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array([1]), 1));
        const mBeaconMat = createCosmicPointMaterial(3.8, { opacity: 1, sharpness: 3.8 });
        const mBeaconPts = new THREE.Points(mBeaconGeo, mBeaconMat);
        mBeaconPts.frustumCulled = false;
        mg.add(mBeaconPts);

        const mOrbitPts = sampleKeplerianOrbit3D(m.orbit!, 96).map(([x, y, z]) => new THREE.Vector3(x, y, z));
        this.addOrbitLine(this.solarLayer, mOrbitPts, 0x475569, 0.55, bodyGroup, this.solarOrbitLines);
        this.registerLabel(m.id, this.solarLayer, mg, m.name, 0, m.orbit!.semiMajorAxisAu * AU_IN_LY * 14, true);

        return { obj: m, group: mg, mesh: mMesh, trueRadiusAu: moonRadiusAu, beaconMat: mBeaconMat };
      });

      this.solarVisuals.push({
        obj,
        group: bodyGroup,
        meshGroup,
        cloudMesh,
        trueRadiusAu,
        beaconMat,
        moons: moonVisuals,
      });
    });

    // 5. Orbital Velocity Vector Overlay (LineSegments updated per frame)
    const vecPos = new Float32Array(Math.max(1, heliocentricBodies.length) * 6);
    const vecCol = new Float32Array(Math.max(1, heliocentricBodies.length) * 6);
    const vecGeo = new THREE.BufferGeometry();
    vecGeo.setAttribute('position', new THREE.BufferAttribute(vecPos, 3));
    vecGeo.setAttribute('color', new THREE.BufferAttribute(vecCol, 3));
    const vecMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    this.velocityVectorsLine = new THREE.LineSegments(vecGeo, vecMat);
    this.velocityVectorsLine.frustumCulled = false;
    this.velocityVectorsLine.visible = this.vectorsVisible;
    this.solarOriginGroup.add(this.velocityVectorsLine);
    this.solarLayer.opacityCallbacks.push((op) => {
      vecMat.opacity = op * 0.85;
    });

    // 6. Procedural Main Asteroid Belt & Kuiper Belt (GPU Point Sprites)
    const beltRng = makeRng(2026991);
    const beltGauss = () => Math.sqrt(-2 * Math.log(beltRng() + 1e-12)) * Math.cos(TAU * beltRng());
    [
      [2.15, 3.25, 4200, 0.44],
      [39.0, 52.0, 4800, 0.34],
    ].forEach(([rMin, rMax, count, brightness]) => {
      const p = new Float32Array(count * 3);
      const c = new Float32Array(count * 3);
      const sz = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const r = rMin + (rMax - rMin) * beltRng();
        const th = TAU * beltRng();
        p.set([r * Math.cos(th), beltGauss() * r * 0.032, r * Math.sin(th)], i * 3);
        const k = brightness * (0.65 + 0.6 * beltRng());
        c.set([k * 0.95, k * 0.9, k * 0.85], i * 3);
        sz[i] = 0.7 + beltRng() * 0.8;
      }
      this.addPoints(this.solarLayer, p, c, sz, 2.2, this.solarOriginGroup!, 4.0);
    });

    // 7. Moving-Sol Galactic Helix Overlay (3D corkscrew planet trails & solar apex streaks)
    this.galacticHelixGroup = new THREE.Group();
    this.galacticHelixGroup.visible = this.galacticHelixActive;
    this.solarOriginGroup.add(this.galacticHelixGroup);

    const helixCandidates = this.solarVisuals.filter(
      (sv) => (sv.obj.category === 'planet' || sv.obj.id === 'sol-pluto') && sv.obj.orbit
    );
    this.galacticHelixBodies = helixCandidates.map((sv) => {
      const period = Math.max(sv.obj.orbit!.periodYears || 1, 0.2);
      const tauSpanYears = Math.min(Math.max(period * 2.2, 2.0), 34.0);
      const orbitsSpanned = tauSpanYears / period;
      const steps = Math.min(
        HELIX_MAX_STEPS_PER_BODY,
        Math.max(HELIX_MIN_STEPS_PER_BODY, Math.ceil(orbitsSpanned * HELIX_STEPS_PER_ORBIT))
      );
      return {
        sv,
        tauSpanYears,
        steps,
        color: new THREE.Color(sv.obj.color || '#38bdf8'),
      };
    });

    const totalHelixSteps = this.galacticHelixBodies.reduce((acc, b) => acc + b.steps, 0);
    const trailVertexCount = Math.max(2, totalHelixSteps * 2);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(trailVertexCount * 3), 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(trailVertexCount * 3), 3));
    this.galacticHelixTrailsMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.galacticHelixTrailsLine = new THREE.LineSegments(trailGeo, this.galacticHelixTrailsMat);
    this.galacticHelixTrailsLine.frustumCulled = false;
    this.galacticHelixGroup.add(this.galacticHelixTrailsLine);

    const apexRng = makeRng(6022026);
    this.galacticHelixStreakSeeds = [];
    for (let i = 0; i < HELIX_APEX_STREAKS; i++) {
      const isCore = i < 12;
      const rad = isCore ? 0.12 + apexRng() * 0.45 : 2.2 + apexRng() * 34.0;
      const ang = apexRng() * TAU;
      this.galacticHelixStreakSeeds.push({
        u: Math.cos(ang) * rad,
        v: Math.sin(ang) * rad,
        phase: apexRng(),
        len: isCore ? 4.5 + apexRng() * 4.5 : 6.0 + apexRng() * 11.0,
        isCore,
      });
    }

    const apexSegCount = 1 + HELIX_APEX_STREAKS;
    const apexGeo = new THREE.BufferGeometry();
    apexGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(apexSegCount * 6), 3));
    apexGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(apexSegCount * 6), 3));
    this.galacticHelixApexMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.galacticHelixApexLine = new THREE.LineSegments(apexGeo, this.galacticHelixApexMat);
    this.galacticHelixApexLine.frustumCulled = false;
    this.galacticHelixGroup.add(this.galacticHelixApexLine);

    const trailsMat = this.galacticHelixTrailsMat;
    const apexMat = this.galacticHelixApexMat;
    this.solarLayer.opacityCallbacks.push((op) => {
      trailsMat.opacity = op * 0.92;
      apexMat.opacity = op * 0.85;
    });
  }

  private rebuildNearbyStarsAndExtragalactic(): void {
    this.clearGroup(this.starsLayer.group);
    this.starsLayer.opacityCallbacks = [];
    this.starAnchors.clear();

    const stellarObjects = this.catalog.filter(
      (o) => (o.category === 'nearby_star' || o.category === 'exoplanet_host') && o.coords
    );

    const pos = new Float32Array((stellarObjects.length + 1) * 3);
    const col = new Float32Array((stellarObjects.length + 1) * 3);
    const sizes = new Float32Array(stellarObjects.length + 1);

    // Sol at origin
    pos.set([0, 0, 0], 0);
    col.set([1, 0.92, 0.65], 0);
    sizes[0] = 1.4;

    let gaiaLabelCount = 0;
    stellarObjects.forEach((obj, idx) => {
      const v = coordsToThree(obj.coords!);
      const c = new THREE.Color(obj.color);
      pos.set(v, (idx + 1) * 3);
      col.set([c.r, c.g, c.b], (idx + 1) * 3);
      sizes[idx + 1] = obj.category === 'exoplanet_host' ? 1.55 : 1.15;

      const anchor = new THREE.Object3D();
      anchor.position.set(v[0], v[1], v[2]);
      this.starsLayer.group.add(anchor);
      this.starAnchors.set(obj.id, anchor);

      const isGaiaStream = obj.id.startsWith('gaia-');
      if (!isGaiaStream || gaiaLabelCount < 70 || (obj.apparentMag !== undefined && obj.apparentMag < 6.5)) {
        if (isGaiaStream) gaiaLabelCount++;
        const hi = isGaiaStream
          ? Math.min(Math.max(obj.coords!.distanceLy * 2.5, 14), 32)
          : Math.max(obj.coords!.distanceLy * 6.5, 32);
        this.registerLabel(obj.id, this.starsLayer, anchor, obj.name, 0, hi, obj.category !== 'exoplanet_host');
      }
    });

    this.addPoints(this.starsLayer, pos, col, sizes, 7.2, undefined, 3.2);

    // Remove any legacy extragalactic dot group (extragalactic galaxies now render as full 3D assemblies in exoticLayer)
    const existingDynamic = this.cosmicWebLayer.group.getObjectByName('dynamic-extragalactic-group');
    if (existingDynamic) {
      this.cosmicWebLayer.group.remove(existingDynamic);
    }
  }

  private rebuildExoplanetSystems(): void {
    this.clearGroup(this.exoLayer.group);
    this.exoLayer.opacityCallbacks = [];
    this.exoVisuals = [];
    this.exoOrbitLines = [];

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    // Single reusable zero-decay point light placed at the active exoplanet host star
    this.exoStarLight = new THREE.PointLight(0xfff2dc, 2.75, 0, 0);
    this.exoLayer.group.add(this.exoStarLight);

    const hosts = this.catalog.filter((o) => o.category === 'exoplanet_host' && o.coords);
    for (let hIdx = 0; hIdx < hosts.length; hIdx++) {
      const host = hosts[hIdx];
      const childPlanets = this.catalog.filter((p) => p.category === 'exoplanet' && p.parentId === host.id && p.orbit);

      const sysGroup = new THREE.Group();
      this.exoLayer.group.add(sysGroup);

      // Host star animated boiling photosphere & corona at exact 1:1 physical stellar radius in AU
      const hostTrueRadiusAu = getObjectRadiusAu(host);
      const hostColor = new THREE.Color(host.color);
      const hostCore = hostColor.clone().lerp(new THREE.Color(0xffffff), 0.32);
      const hostRim = hostColor.clone().multiplyScalar(0.55);
      const hostPhotosphereMat = createStarPhotosphereMaterial(
        `#${hostCore.getHexString()}`,
        `#${hostRim.getHexString()}`
      );
      const starMesh = new THREE.Mesh(this.sharedSphereGeo, hostPhotosphereMat);
      starMesh.scale.setScalar(hostTrueRadiusAu);
      sysGroup.add(starMesh);

      const hostCoronaMat = createCoronaHaloMaterial(host.color);
      const hostCoronaBillboard = new THREE.Mesh(this.sharedPlaneGeo, hostCoronaMat);
      hostCoronaBillboard.scale.setScalar(hostTrueRadiusAu * 5.0);
      sysGroup.add(hostCoronaBillboard);

      this.exoLayer.opacityCallbacks.push((op) => {
        hostPhotosphereMat.uniforms.uOpacity.value = op;
        hostCoronaMat.uniforms.uOpacity.value = op * 0.54;
      });

      const hostBeaconGeo = new THREE.BufferGeometry();
      hostBeaconGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
      hostBeaconGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([hostColor.r, hostColor.g, hostColor.b]), 3));
      hostBeaconGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array([1.4]), 1));
      const hostBeaconMat = createCosmicPointMaterial(12.0, { opacity: 1, sharpness: 2.5 });
      const hostBeaconPts = new THREE.Points(hostBeaconGeo, hostBeaconMat);
      hostBeaconPts.frustumCulled = false;
      sysGroup.add(hostBeaconPts);

      // Host habitable zone ring
      const hz = computeHabitableZoneAu(host.luminositySolar || 0.05);
      if (hz.innerAu > 0.002 && hz.outerAu < 40) {
        const hzGeo = new THREE.RingGeometry(hz.innerAu, hz.outerAu, 96);
        const hzMat = new THREE.MeshBasicMaterial({
          color: 0x34d399,
          transparent: true,
          opacity: 0.09,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const hzMesh = new THREE.Mesh(hzGeo, hzMat);
        hzMesh.rotation.x = -Math.PI / 2;
        sysGroup.add(hzMesh);
        this.exoLayer.opacityCallbacks.push((op) => {
          hzMat.opacity = op * 0.09;
        });
      }

      this.registerLabel(host.id, this.exoLayer, sysGroup, host.name, 0, 1.5e-4);

      const planetEntries = childPlanets.map((pl, pIdx) => {
        const pg = new THREE.Group();
        sysGroup.add(pg);

        // True 1:1 physical radius 3D PBR exoplanet globe
        const plTrueRadiusAu = getObjectRadiusAu(pl);
        const style =
          pl.visualStyle ||
          ((pl.radiusValue && pl.radiusUnit === 'R_earth' && pl.radiusValue > 4)
            ? 'jovian'
            : (pl.temperatureK && pl.temperatureK > 1000)
            ? 'venusian'
            : (pl.temperatureK && pl.temperatureK < 210)
            ? 'icy'
            : 'terrestrial');
        const plTex = createPlanetAlbedoTexture(style, pl.color, hIdx * 1009 + pIdx * 97 + 19, maxAniso);
        this.disposableTextures.push(plTex);
        const plMat = new THREE.MeshStandardMaterial({
          map: plTex,
          roughness: style === 'icy' ? 0.34 : style === 'terrestrial' ? 0.6 : 0.82,
          metalness: style === 'icy' ? 0.04 : 0.0,
          transparent: false,
        });
        const plMesh = new THREE.Mesh(this.sharedLowSphereGeo, plMat);
        plMesh.scale.setScalar(plTrueRadiusAu);
        pg.add(plMesh);

        const pCol = new THREE.Color(pl.color);
        const pBeaconGeo = new THREE.BufferGeometry();
        pBeaconGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
        pBeaconGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([pCol.r, pCol.g, pCol.b]), 3));
        pBeaconGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array([1.0]), 1));
        const pBeaconMat = createCosmicPointMaterial(6.0, { opacity: 1, sharpness: 3.8 });
        const pBeaconPts = new THREE.Points(pBeaconGeo, pBeaconMat);
        pBeaconPts.frustumCulled = false;
        pg.add(pBeaconPts);

        const pts = sampleKeplerianOrbit3D(pl.orbit!, 112).map(([x, y, z]) => new THREE.Vector3(x, y, z));
        this.addOrbitLine(this.exoLayer, pts, 0x3b607a, 0.72, sysGroup, this.exoOrbitLines);
        this.registerLabel(pl.id, this.exoLayer, pg, pl.name, 0, Math.max(pl.orbit!.semiMajorAxisAu * AU_IN_LY * 18, 1e-6), true);
        return { obj: pl, group: pg, mesh: plMesh, trueRadiusAu: plTrueRadiusAu, beaconMat: pBeaconMat };
      });

      const hostPos = coordsToThree(host.coords!);
      this.exoVisuals.push({
        host,
        hostPosLy: new THREE.Vector3(hostPos[0], hostPos[1], hostPos[2]),
        group: sysGroup,
        hostTrueRadiusAu,
        hostBeaconMat,
        hostPhotosphereMat,
        hostCoronaBillboard,
        planets: planetEntries,
      });
    }
  }

  private rebuildExoticPhenomenaLayer(): void {
    this.clearGroup(this.exoticLayer.group);
    this.exoticLayer.opacityCallbacks = [];
    this.exoticVisuals = [];

    const exoticItems = this.catalog.filter(
      (o) =>
        (isExoticPhenomenonCategory(o.category) || o.category === 'extragalactic' || o.category === 'deep_sky') &&
        o.coords
    );

    exoticItems.forEach((obj, idx) => {
      if (!obj.coords) return;
      const rootGroup = new THREE.Group();
      this.exoticLayer.group.add(rootGroup);

      const assemblyGroup = new THREE.Group();
      rootGroup.add(assemblyGroup);

      const posArr = coordsToThree(obj.coords);
      const posLy = new THREE.Vector3(posArr[0], posArr[1], posArr[2]);
      const renderRadiusLy = getExoticRenderRadiusLy(obj);
      const primaryHex = obj.color || '#e879f9';
      const secondaryHex =
        obj.secondaryColor ||
        (obj.category === 'black_hole'
          ? '#38bdf8'
          : obj.category === 'quasar'
          ? '#c084fc'
          : obj.category === 'gas_field'
          ? '#92400e'
          : '#22d3ee');

      const timeMaterials: THREE.ShaderMaterial[] = [];
      const opacityMaterials: THREE.ShaderMaterial[] = [];
      const basicOpacityMaterials: THREE.MeshBasicMaterial[] = [];
      const volumetricMaterials: THREE.ShaderMaterial[] = [];
      const billboards: THREE.Object3D[] = [];
      let spinPivot: THREE.Object3D | undefined;
      let spinRateRadSec: number | undefined;

      // Distant Airy-disk beacon (visible when object is sub-pixel across Milky Way / Cosmic Web)
      const bCol = new THREE.Color(primaryHex);
      const beaconGeo = new THREE.BufferGeometry();
      beaconGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0]), 3));
      beaconGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array([bCol.r, bCol.g, bCol.b]), 3));
      beaconGeo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array([1.35]), 1));
      const beaconSize = obj.category === 'quasar' || obj.category === 'black_hole' ? 10.5 : 8.5;
      const beaconMat = createCosmicPointMaterial(beaconSize, { opacity: 1, sharpness: 2.7 });
      const beaconPts = new THREE.Points(beaconGeo, beaconMat);
      beaconPts.frustumCulled = false;
      rootGroup.add(beaconPts);

      if (obj.category === 'black_hole' || obj.category === 'quasar') {
        // 1. Pitch-black Event Horizon Shadow Sphere
        const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 1 });
        const shadowMesh = new THREE.Mesh(this.sharedSphereGeo, shadowMat);
        shadowMesh.scale.setScalar(obj.category === 'quasar' ? 0.24 : 0.31);
        shadowMesh.renderOrder = 1;
        shadowMesh.frustumCulled = false;
        assemblyGroup.add(shadowMesh);
        basicOpacityMaterials.push(shadowMat);

        // 2. Camera-aligned Einstein Gravitational Lensing Photon Ring
        const lensMat = createEinsteinLensingRingMaterial(primaryHex);
        const lensBillboard = new THREE.Mesh(this.sharedPlaneGeo, lensMat);
        lensBillboard.scale.setScalar(obj.category === 'quasar' ? 1.9 : 2.2);
        lensBillboard.renderOrder = 2;
        lensBillboard.frustumCulled = false;
        assemblyGroup.add(lensBillboard);
        billboards.push(lensBillboard);
        timeMaterials.push(lensMat);
        opacityMaterials.push(lensMat);

        // 3. Relativistic Doppler-beamed Accretion Disk
        const diskGeo = new THREE.RingGeometry(0.34, 1.0, 96);
        const diskMat = createAccretionDiskMaterial(primaryHex, secondaryHex);
        const diskMesh = new THREE.Mesh(diskGeo, diskMat);
        diskMesh.rotation.x = Math.PI / 2 - 0.28;
        diskMesh.rotation.z = (idx * 0.7) % TAU;
        diskMesh.renderOrder = 2;
        diskMesh.frustumCulled = false;
        assemblyGroup.add(diskMesh);
        timeMaterials.push(diskMat);
        opacityMaterials.push(diskMat);

        // 4. Twin Relativistic Synchrotron Jets (for Quasars & jetted Black Holes like M87*, Cygnus X-1, TON 618)
        if (obj.category === 'quasar' || obj.hasJet) {
          const jetLen = obj.category === 'quasar' ? 3.5 : 2.7;
          const jetColor = obj.category === 'quasar' ? primaryHex : secondaryHex;
          const jetMat = createRelativisticJetMaterial(jetColor);
          const jetPivot = new THREE.Group();
          jetPivot.rotation.x = -0.28;
          jetPivot.rotation.z = (idx * 0.7) % TAU;
          assemblyGroup.add(jetPivot);

          const northGeo = new THREE.CylinderGeometry(0.24, 0.028, jetLen, 24, 1, true);
          northGeo.translate(0, jetLen * 0.5 + 0.16, 0);
          const northJet = new THREE.Mesh(northGeo, jetMat);
          northJet.renderOrder = 2;
          northJet.frustumCulled = false;
          jetPivot.add(northJet);

          const southGeo = new THREE.CylinderGeometry(0.028, 0.24, jetLen, 24, 1, true);
          southGeo.translate(0, -(jetLen * 0.5 + 0.16), 0);
          // Flip V so plasma flows outward along both north and south jets
          const southUv = southGeo.getAttribute('uv') as THREE.BufferAttribute;
          for (let k = 0; k < southUv.count; k++) {
            southUv.setY(k, 1 - southUv.getY(k));
          }
          const southJet = new THREE.Mesh(southGeo, jetMat);
          southJet.renderOrder = 2;
          southJet.frustumCulled = false;
          jetPivot.add(southJet);

          timeMaterials.push(jetMat);
          opacityMaterials.push(jetMat);
        }
      } else if (obj.category === 'pulsar') {
        // 1. Compact magnetized neutron star core + intense corona glow
        const coreMat = new THREE.MeshBasicMaterial({ color: 0xf0f9ff, transparent: true, opacity: 1 });
        const coreMesh = new THREE.Mesh(this.sharedLowSphereGeo, coreMat);
        coreMesh.scale.setScalar(0.075);
        coreMesh.frustumCulled = false;
        assemblyGroup.add(coreMesh);
        basicOpacityMaterials.push(coreMat);

        const haloMat = createCoronaHaloMaterial(primaryHex);
        const haloMesh = new THREE.Mesh(this.sharedPlaneGeo, haloMat);
        haloMesh.scale.setScalar(0.95);
        haloMesh.frustumCulled = false;
        assemblyGroup.add(haloMesh);
        billboards.push(haloMesh);
        timeMaterials.push(haloMat);
        opacityMaterials.push(haloMat);

        // 2. Rotating magnetic dipole lighthouse beams
        const pivot = new THREE.Group();
        assemblyGroup.add(pivot);
        const beamTilted = new THREE.Group();
        beamTilted.rotation.z = 0.52;
        pivot.add(beamTilted);

        const beamMat = createPulsarBeamMaterial(primaryHex);
        const northBeamGeo = new THREE.CylinderGeometry(0.32, 0.015, 2.2, 24, 1, true);
        northBeamGeo.translate(0, 1.15, 0);
        const nbMesh = new THREE.Mesh(northBeamGeo, beamMat);
        nbMesh.frustumCulled = false;
        beamTilted.add(nbMesh);

        const southBeamGeo = new THREE.CylinderGeometry(0.015, 0.32, 2.2, 24, 1, true);
        southBeamGeo.translate(0, -1.15, 0);
        const sUv = southBeamGeo.getAttribute('uv') as THREE.BufferAttribute;
        for (let k = 0; k < sUv.count; k++) sUv.setY(k, 1 - sUv.getY(k));
        const sbMesh = new THREE.Mesh(southBeamGeo, beamMat);
        sbMesh.frustumCulled = false;
        beamTilted.add(sbMesh);

        timeMaterials.push(beamMat);
        opacityMaterials.push(beamMat);
        spinPivot = pivot;
        // Scale visual sweep speed gently so millisecond pulsars look crisp and legible
        const ms = obj.spinPeriodMs || 50;
        spinRateRadSec = THREE.MathUtils.clamp(9.0 / Math.log10(ms + 5), 2.2, 8.5);
      } else if (
        obj.category === 'nebula' ||
        obj.category === 'gas_field' ||
        obj.category === 'supernova_remnant'
      ) {
        // True 3D Raymarched Volumetric Nebula, Molecular Gas Field, or Supernova Remnant
        const mode: 'nebula' | 'gas_cloud' | 'snr' =
          obj.category === 'supernova_remnant' ? 'snr' : obj.category === 'gas_field' ? 'gas_cloud' : 'nebula';

        const volMat = createVolumetricNebulaMaterial(primaryHex, secondaryHex, mode, idx * 2.73 + 1.15);
        const volSphere = new THREE.Mesh(this.sharedSphereGeo, volMat);
        volSphere.frustumCulled = false;
        volSphere.renderOrder = 1;
        assemblyGroup.add(volSphere);
        timeMaterials.push(volMat);
        opacityMaterials.push(volMat);
        volumetricMaterials.push(volMat);

        // Embedded young O/B star-forming cluster + luminous ionization knots inside nebulae & gas fields
        if (mode === 'nebula' || mode === 'gas_cloud') {
          const rng = makeRng(idx * 4099 + 773);
          const starCount = mode === 'nebula' ? 42 : 28;
          const sp = new Float32Array(starCount * 3);
          const sc = new Float32Array(starCount * 3);
          const ssz = new Float32Array(starCount);
          const pCol = new THREE.Color(primaryHex);
          for (let k = 0; k < starCount; k++) {
            const rad = Math.pow(rng(), 0.72) * 0.62;
            const th = rng() * TAU;
            const ph = Math.acos(2 * rng() - 1);
            sp.set([rad * Math.sin(ph) * Math.cos(th), rad * Math.cos(ph), rad * Math.sin(ph) * Math.sin(th)], k * 3);
            const bright = 0.65 + 0.35 * rng();
            const isIonKnot = k % 4 === 0;
            sc.set(
              isIonKnot
                ? [pCol.r * bright, pCol.g * bright, pCol.b * bright]
                : [bright * 0.88, bright * 0.94, bright],
              k * 3
            );
            ssz[k] = isIonKnot ? 1.4 + rng() * 1.4 : 0.7 + rng() * 1.1;
          }
          const starGeo = new THREE.BufferGeometry();
          starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
          starGeo.setAttribute('color', new THREE.BufferAttribute(sc, 3));
          starGeo.setAttribute('aSize', new THREE.BufferAttribute(ssz, 1));
          const starMat = createCosmicPointMaterial(5.0, { opacity: 1, sharpness: 3.1 });
          const starPts = new THREE.Points(starGeo, starMat);
          starPts.frustumCulled = false;
          starPts.renderOrder = 2;
          assemblyGroup.add(starPts);
          opacityMaterials.push(starMat);
        }

        // Embed central spinning pulsar lighthouse inside pulsar-wind SNRs like Crab Nebula (M1)
        if (mode === 'snr' && obj.spinPeriodMs) {
          const pivot = new THREE.Group();
          assemblyGroup.add(pivot);
          const tilted = new THREE.Group();
          tilted.rotation.z = 0.55;
          pivot.add(tilted);

          const beamMat = createPulsarBeamMaterial('#7dd3fc');
          const nGeo = new THREE.CylinderGeometry(0.08, 0.008, 0.65, 18, 1, true);
          nGeo.translate(0, 0.34, 0);
          const nMesh = new THREE.Mesh(nGeo, beamMat);
          nMesh.frustumCulled = false;
          nMesh.renderOrder = 2;
          tilted.add(nMesh);

          const sGeo = new THREE.CylinderGeometry(0.008, 0.08, 0.65, 18, 1, true);
          sGeo.translate(0, -0.34, 0);
          const sUv = sGeo.getAttribute('uv') as THREE.BufferAttribute;
          for (let k = 0; k < sUv.count; k++) sUv.setY(k, 1 - sUv.getY(k));
          const sMesh = new THREE.Mesh(sGeo, beamMat);
          sMesh.frustumCulled = false;
          sMesh.renderOrder = 2;
          tilted.add(sMesh);

          timeMaterials.push(beamMat);
          opacityMaterials.push(beamMat);
          spinPivot = pivot;
          spinRateRadSec = 5.2;
        }
      } else if (obj.category === 'extragalactic') {
        // True 3D Procedural Spiral Galaxy, Irregular Dwarf Galaxy, or Galaxy Supercluster
        const rng = makeRng(idx * 7919 + 4409);
        const gauss = () => Math.sqrt(-2 * Math.log(rng() + 1e-12)) * Math.cos(TAU * rng());
        const descText = `${obj.name} ${obj.summary} ${obj.tags.join(' ')}`;
        const isSupercluster = /cluster|supercluster|abell|aco\s+\d|virgo|coma/i.test(descText);
        const isIrregular = /magellanic|irregular|dwarf|ngc0292|\bsmc\b|\blmc\b/i.test(descText);

        const galPivot = new THREE.Group();
        galPivot.rotation.set(
          (rng() - 0.5) * 1.45,
          rng() * TAU,
          (rng() - 0.5) * 1.1
        );
        assemblyGroup.add(galPivot);

        const count = isSupercluster ? 300 : isIrregular ? 380 : 540;
        const gp = new Float32Array(count * 3);
        const gc = new Float32Array(count * 3);
        const gsz = new Float32Array(count);
        const baseCol = new THREE.Color(primaryHex);

        for (let k = 0; k < count; k++) {
          if (isSupercluster) {
            // 3D filamentary galaxy cluster with dense central cD core
            const r = Math.min(1.0, Math.pow(rng(), 1.35));
            const th = rng() * TAU;
            const ph = Math.acos(2 * rng() - 1);
            const x = r * Math.sin(ph) * Math.cos(th) + gauss() * 0.08;
            const y = r * Math.cos(ph) * 0.72 + gauss() * 0.06;
            const z = r * Math.sin(ph) * Math.sin(th) + gauss() * 0.08;
            gp.set([x, y, z], k * 3);
            const warm = rng() < 0.65;
            const br = 0.55 + 0.45 * (1 - r * 0.65);
            gc.set(
              warm
                ? [br * 1.0, br * 0.84, br * 0.6]
                : [br * 0.68, br * 0.82, br * 1.0],
              k * 3
            );
            gsz[k] = k < 6 ? 2.4 + rng() * 1.1 : 0.9 + rng() * 1.25;
          } else if (isIrregular) {
            // Asymmetric barred irregular dwarf galaxy with bright H-II starburst knots
            const inBar = k < count * 0.35;
            const x = inBar ? (rng() - 0.5) * 1.15 : gauss() * 0.46;
            const y = gauss() * (inBar ? 0.14 : 0.24);
            const z = inBar ? gauss() * 0.22 : gauss() * 0.42;
            gp.set([x, y, z], k * 3);
            const isStarburst = k % 9 === 0;
            const br = 0.5 + 0.5 * rng();
            gc.set(
              isStarburst
                ? [0.98 * br, 0.44 * br, 0.72 * br]
                : [
                    (0.65 + 0.35 * baseCol.r) * br,
                    (0.75 + 0.25 * baseCol.g) * br,
                    (0.95 + 0.05 * baseCol.b) * br,
                  ],
              k * 3
            );
            gsz[k] = isStarburst ? 1.85 + rng() * 1.2 : 0.8 + rng() * 1.1;
          } else {
            // Logarithmic spiral galaxy (golden central bulge + 2-4 winding arms + H-II knots)
            const arms = idx % 2 === 0 ? 2 : 4;
            if (k < count * 0.24) {
              // Central golden bulge
              const bx = gauss() * 0.14;
              const by = gauss() * 0.07;
              const bz = gauss() * 0.14;
              gp.set([bx, by, bz], k * 3);
              const br = 0.72 + 0.28 * rng();
              gc.set([1.0 * br, 0.86 * br, 0.62 * br], k * 3);
              gsz[k] = 1.2 + rng() * 1.1;
            } else {
              const r = Math.min(1.0, 0.1 + Math.pow(rng(), 0.75) * 0.9);
              const arm = k % arms;
              const twist = 3.8 * Math.log(r * 7.5 + 1.0);
              const spread = 0.22 + r * 0.18;
              const ang = (arm / arms) * TAU + twist + gauss() * spread;
              const x = r * Math.cos(ang);
              const z = r * Math.sin(ang);
              const y = gauss() * (0.045 + (1 - r) * 0.035);
              gp.set([x, y, z], k * 3);
              const isH2 = k % 11 === 0 && r > 0.22;
              const br = (0.45 + 0.55 * rng()) * (1 - r * 0.28);
              gc.set(
                isH2
                  ? [0.96 * br, 0.42 * br, 0.74 * br]
                  : [
                      (0.62 + 0.36 * (1 - r)) * br,
                      (0.74 + 0.14 * (1 - r)) * br,
                      (0.98 - 0.14 * (1 - r)) * br,
                    ],
                k * 3
              );
              gsz[k] = isH2 ? 1.7 + rng() * 1.0 : 0.75 + rng() * 1.1;
            }
          }
        }

        const galGeo = new THREE.BufferGeometry();
        galGeo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
        galGeo.setAttribute('color', new THREE.BufferAttribute(gc, 3));
        galGeo.setAttribute('aSize', new THREE.BufferAttribute(gsz, 1));
        const galMat = createCosmicPointMaterial(isSupercluster ? 4.4 : 4.0, { opacity: 1, sharpness: 2.9 });
        const galPts = new THREE.Points(galGeo, galMat);
        galPts.frustumCulled = false;
        galPivot.add(galPts);
        opacityMaterials.push(galMat);

        // Subtle warm galactic nucleus halo
        const coreMat = createCoronaHaloMaterial(isSupercluster ? '#fde68a' : '#ffdf9e');
        const coreBillboard = new THREE.Mesh(this.sharedPlaneGeo, coreMat);
        coreBillboard.scale.setScalar(isSupercluster ? 0.42 : isIrregular ? 0.34 : 0.32);
        coreBillboard.frustumCulled = false;
        assemblyGroup.add(coreBillboard);
        billboards.push(coreBillboard);
        timeMaterials.push(coreMat);
        opacityMaterials.push(coreMat);
      } else if (obj.category === 'deep_sky') {
        // True 3D King-Profile Open / Globular Star Cluster
        const rng = makeRng(idx * 6131 + 1093);
        const isGlobular = /globular|omega|hercules|m13|47 tuc|ngc5139/i.test(`${obj.name} ${obj.summary}`);
        const count = isGlobular ? 300 : 210;
        const cp = new Float32Array(count * 3);
        const cc = new Float32Array(count * 3);
        const csz = new Float32Array(count);

        for (let k = 0; k < count; k++) {
          const r = Math.pow(rng(), isGlobular ? 1.85 : 1.15);
          const th = rng() * TAU;
          const ph = Math.acos(2 * rng() - 1);
          cp.set([r * Math.sin(ph) * Math.cos(th), r * Math.cos(ph), r * Math.sin(ph) * Math.sin(th)], k * 3);
          const br = 0.55 + 0.45 * rng();
          const giant = rng() < (isGlobular ? 0.45 : 0.18);
          cc.set(
            giant
              ? [1.0 * br, 0.82 * br, 0.54 * br]
              : [0.72 * br, 0.88 * br, 1.0 * br],
            k * 3
          );
          csz[k] = giant ? 1.45 + rng() * 1.1 : 0.75 + rng() * 1.0;
        }

        const cluGeo = new THREE.BufferGeometry();
        cluGeo.setAttribute('position', new THREE.BufferAttribute(cp, 3));
        cluGeo.setAttribute('color', new THREE.BufferAttribute(cc, 3));
        cluGeo.setAttribute('aSize', new THREE.BufferAttribute(csz, 1));
        const cluMat = createCosmicPointMaterial(4.6, { opacity: 1, sharpness: 3.3 });
        const cluPts = new THREE.Points(cluGeo, cluMat);
        cluPts.frustumCulled = false;
        assemblyGroup.add(cluPts);
        opacityMaterials.push(cluMat);

        const coreHaloMat = createCoronaHaloMaterial(isGlobular ? '#fde68a' : primaryHex);
        const coreHalo = new THREE.Mesh(this.sharedPlaneGeo, coreHaloMat);
        coreHalo.scale.setScalar(isGlobular ? 0.55 : 0.38);
        coreHalo.frustumCulled = false;
        assemblyGroup.add(coreHalo);
        billboards.push(coreHalo);
        timeMaterials.push(coreHaloMat);
        opacityMaterials.push(coreHaloMat);
      }

      // Label visibility band (prevent overlap with Milky Way's Galactic Centre label on Sgr A*)
      const distLy = obj.coords.distanceLy;
      const hiLabel =
        obj.id === 'dso-sgr-a'
          ? 2800
          : obj.category === 'extragalactic'
          ? Math.max(distLy * 6, 1.5e11)
          : obj.category === 'quasar' || distLy > 1e6
          ? Math.max(distLy * 8, 1e8)
          : Math.max(distLy * 4.5, 4500);
      this.registerLabel(
        obj.id,
        this.exoticLayer,
        rootGroup,
        obj.name,
        0,
        hiLabel,
        obj.category === 'gas_field' || obj.id.startsWith('gal-sdss-')
      );

      this.exoticVisuals.push({
        obj,
        posLy,
        renderRadiusLy,
        group: rootGroup,
        assemblyGroup,
        beaconMat,
        timeMaterials,
        opacityMaterials,
        basicOpacityMaterials,
        volumetricMaterials,
        billboards,
        spinPivot,
        spinRateRadSec,
      });
    });
  }

  private initFocalStarAssembly(): void {
    this.focalStarGroup = new THREE.Group();
    this.focalStarGroup.visible = false;
    this.world.add(this.focalStarGroup);

    this.focalStarPhotosphereMat = createStarPhotosphereMaterial('#fff6d1', '#ff7b1c');
    const sphere = new THREE.Mesh(this.sharedSphereGeo, this.focalStarPhotosphereMat);
    sphere.frustumCulled = false;
    this.focalStarGroup.add(sphere);

    this.focalStarCoronaMat = createCoronaHaloMaterial('#ffb347');
    this.focalStarCoronaBillboard = new THREE.Mesh(this.sharedPlaneGeo, this.focalStarCoronaMat);
    this.focalStarCoronaBillboard.scale.setScalar(5.2);
    this.focalStarCoronaBillboard.frustumCulled = false;
    this.focalStarGroup.add(this.focalStarCoronaBillboard);
  }

  private initSimilarityOverlay(): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6), 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.similarityLinksLine = new THREE.LineSegments(geo, mat);
    this.similarityLinksLine.frustumCulled = false;
    this.similarityLinksLine.visible = false;
    this.world.add(this.similarityLinksLine);
  }

  public setSimilarityNeighbors(neighbors: SimilarityNeighbor[]): void {
    this.similarityNeighbors = neighbors;
    this.rebuildSimilarityGeometry();
  }

  private rebuildSimilarityGeometry(): void {
    if (!this.similarityLinksLine) return;
    const count = this.similarityNeighbors.length;
    if (count === 0) {
      this.similarityLinksLine.visible = false;
      return;
    }
    const pos = new Float32Array(count * 6);
    const col = new Float32Array(count * 6);
    this.similarityLinksLine.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.similarityLinksLine.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }

  private initNavigationRouteOverlay(): void {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(6), 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.navigationRouteLine = new THREE.LineSegments(geo, mat);
    this.navigationRouteLine.frustumCulled = false;
    this.navigationRouteLine.visible = false;
    this.world.add(this.navigationRouteLine);
  }

  public setNavigationRoute(waypointIds: string[]): void {
    this.navigationWaypointIds = waypointIds;
    this.rebuildNavigationRouteGeometry();
  }

  private rebuildNavigationRouteGeometry(): void {
    if (!this.navigationRouteLine) return;
    const legCount = Math.max(0, this.navigationWaypointIds.length - 1);
    if (legCount === 0) {
      this.navigationRouteLine.visible = false;
      return;
    }
    const pos = new Float32Array(legCount * 6);
    const col = new Float32Array(legCount * 6);
    this.navigationRouteLine.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.navigationRouteLine.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }

  /**
   * Computes the closest safe logarithmic view radius (log10 ly) for the currently
   * focused object so the camera never clips inside its photosphere, surface, atmosphere,
   * or planetary rings. For Sol (R = 696,340 km), this stops cleanly at 10^-6.4 ly.
   */
  public getMinSafeLogD(id = this.focusedId): number {
    const obj = this.catalogMap.get(id);
    if (!obj) return -6.4;

    if (id === 'sol-sun' || obj.category === 'star_solar') {
      const solRadiusLy = getObjectRadiusAu(obj) * AU_IN_LY;
      return Math.max(-6.4, Math.log10(solRadiusLy * 5.41));
    }
    if (obj.category === 'exoplanet_host' || obj.category === 'nearby_star') {
      const rLy = getObjectRadiusAu(obj) * AU_IN_LY;
      return THREE.MathUtils.clamp(Math.log10(rLy * 5.41), MIN_LOG_D, MAX_LOG_D - 1);
    }
    if (id === 'sol-earth') {
      return EARTH_MIN_LOG_D;
    }
    if (
      obj.category === 'planet' ||
      obj.category === 'dwarf_planet' ||
      obj.category === 'minor_body' ||
      obj.category === 'moon' ||
      obj.category === 'exoplanet'
    ) {
      const rLy = getObjectRadiusAu(obj) * AU_IN_LY;
      const safetyMult = obj.hasRings ? 6.2 : 3.5;
      return THREE.MathUtils.clamp(Math.log10(rLy * safetyMult), MIN_LOG_D, -2.5);
    }
    if (isExoticPhenomenonCategory(obj.category)) {
      const rLy = getExoticRenderRadiusLy(obj);
      const safetyMult =
        obj.category === 'black_hole' || obj.category === 'quasar'
          ? 2.15
          : obj.category === 'pulsar'
          ? 2.4
          : 1.35;
      return THREE.MathUtils.clamp(Math.log10(rLy * safetyMult), MIN_LOG_D, MAX_LOG_D - 1);
    }
    if (obj.category === 'deep_sky' || obj.category === 'extragalactic') {
      const rLy = getExoticRenderRadiusLy(obj);
      return THREE.MathUtils.clamp(Math.log10(rLy * 0.45), MIN_LOG_D, MAX_LOG_D - 1);
    }
    return -6.4;
  }

  private computeIdealTargetLogD(id: string): number {
    const obj = this.catalogMap.get(id);
    if (!obj) return this.logD;
    const minSafe = this.getMinSafeLogD(id);

    if (id === 'sol-sun') {
      const solRadiusLy = getObjectRadiusAu(obj) * AU_IN_LY;
      return THREE.MathUtils.clamp(Math.log10(solRadiusLy * 7.5), minSafe, -3.0);
    }
    if (
      obj.category === 'planet' ||
      obj.category === 'dwarf_planet' ||
      obj.category === 'minor_body' ||
      obj.category === 'moon' ||
      obj.category === 'exoplanet'
    ) {
      const rLy = getObjectRadiusAu(obj) * AU_IN_LY;
      const mult = obj.hasRings ? 13.5 : 8.5;
      return THREE.MathUtils.clamp(Math.log10(rLy * mult), minSafe, -2.5);
    }
    if (obj.category === 'exoplanet_host') {
      const children = this.catalog.filter((p) => p.category === 'exoplanet' && p.parentId === obj.id && p.orbit);
      if (children.length > 0) {
        const maxA = Math.max(...children.map((p) => p.orbit!.semiMajorAxisAu));
        return THREE.MathUtils.clamp(Math.log10(maxA * AU_IN_LY * 2.4), minSafe, -2.0);
      }
      const rLy = getObjectRadiusAu(obj) * AU_IN_LY;
      return THREE.MathUtils.clamp(Math.log10(rLy * 8.2), minSafe, -2.0);
    }
    if (isExoticPhenomenonCategory(obj.category)) {
      const rLy = getExoticRenderRadiusLy(obj);
      const frameMult =
        obj.category === 'quasar'
          ? 4.4
          : obj.category === 'black_hole'
          ? 3.6
          : obj.category === 'pulsar'
          ? 4.0
          : 2.65;
      return THREE.MathUtils.clamp(Math.log10(rLy * frameMult), minSafe, MAX_LOG_D - 0.4);
    }
    if (obj.category === 'nearby_star') {
      const rLy = getObjectRadiusAu(obj) * AU_IN_LY;
      return THREE.MathUtils.clamp(Math.log10(rLy * 8.2), minSafe, -1.0);
    }
    if (obj.category === 'deep_sky') {
      const rLy = getExoticRenderRadiusLy(obj);
      return THREE.MathUtils.clamp(Math.log10(rLy * 2.4), minSafe, MAX_LOG_D - 0.4);
    }
    if (obj.category === 'extragalactic') {
      const rLy = getExoticRenderRadiusLy(obj);
      return THREE.MathUtils.clamp(Math.log10(rLy * 2.6), minSafe, MAX_LOG_D - 0.4);
    }
    return this.logD;
  }

  // Public simulation controls
  public focusObject(id: string): void {
    const obj = this.catalogMap.get(id);
    if (!obj) return;
    this.flightAnim = null;
    this.focusedId = id;
    this.journeyActive = false;
    this.targetLogD = this.computeIdealTargetLogD(id);

    this.computeFocusVectorLy(_focusTarget);
    const jumpDist = _focusCurrent.distanceTo(_focusTarget);
    const destD = Math.pow(10, this.targetLogD ?? this.logD);
    if (jumpDist > destD * 4.0) {
      // Snap cleanly to live target center so moving bodies never lag off-screen during large scale jumps
      _focusCurrent.copy(_focusTarget);
      this.focusBlend = null;
    } else {
      this.focusBlend = {
        startPos: _focusCurrent.clone(),
        targetId: id,
        elapsed: 0,
        duration: 0.42,
      };
    }
  }

  /** Smooth parabolic 3D flight across interstellar/interplanetary scales */
  public flyToObject(id: string): void {
    const obj = this.catalogMap.get(id);
    if (!obj) return;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const endLogD = this.computeIdealTargetLogD(id);
    this.focusedId = id;
    this.journeyActive = false;
    this.computeFocusVectorLy(_focusTarget);
    const jumpDist = _focusCurrent.distanceTo(_focusTarget);
    const destD = Math.pow(10, endLogD);

    if (reducedMotion || jumpDist < destD * 3.0) {
      this.flightAnim = null;
      this.focusBlend = {
        startPos: _focusCurrent.clone(),
        targetId: id,
        elapsed: 0,
        duration: 0.35,
      };
      this.targetLogD = endLogD;
      return;
    }

    const startLogD = this.logD;
    const apexLogD = THREE.MathUtils.clamp(
      Math.max(startLogD, endLogD, Math.log10(Math.max(jumpDist, 1e-8)) + 0.35),
      Math.max(startLogD, endLogD),
      MAX_LOG_D - 0.3
    );
    const span = Math.abs(apexLogD - endLogD) + Math.abs(apexLogD - startLogD);
    const duration = THREE.MathUtils.clamp(1.6 + span * 0.08, 1.8, 3.0);

    this.targetLogD = null;
    this.focusBlend = null;
    this.flightAnim = {
      startPos: _focusCurrent.clone(),
      targetId: id,
      startLogD,
      peakLogD: apexLogD,
      endLogD,
      elapsed: 0,
      duration,
    };
  }

  private maybeTriggerEarthSurface(): void {
    if (this.focusedId !== 'sol-earth') return;
    const now = performance.now();
    if (now < this.earthSurfaceCooldownUntil || now - this.lastEarthSurfaceTriggerAt < 1500) {
      return;
    }
    this.lastEarthSurfaceTriggerAt = now;
    this.callbacks.onEnterEarthSurface?.();
  }

  public enterEarthSurface(): void {
    this.focusedId = 'sol-earth';
    this.lastEarthSurfaceTriggerAt = performance.now();
    this.callbacks.onEnterEarthSurface?.();
  }

  public exitEarthSurface(): void {
    const now = performance.now();
    this.earthSurfaceCooldownUntil = now + 1800;
    this.lastEarthSurfaceTriggerAt = now;
    this.focusedId = 'sol-earth';
    this.flightAnim = null;
    this.focusBlend = null;
    this.computeFocusVectorLy(_focusTarget);
    _focusCurrent.copy(_focusTarget);
    const minSafe = this.getMinSafeLogD('sol-earth');
    this.logD = minSafe + 0.44;
    this.targetLogD = minSafe + 0.50;
    this.lastEarthDissolveEmitted = 0;
    this.callbacks.onEarthDissolveProgress?.(0);
  }

  public setLogScale(val: number): void {
    this.flightAnim = null;
    this.targetLogD = null;
    const minSafe = this.getMinSafeLogD();
    this.logD = THREE.MathUtils.clamp(val, minSafe, MAX_LOG_D);
    if (this.focusedId === 'sol-earth' && val <= minSafe + 0.015) {
      this.logD = minSafe;
      this.maybeTriggerEarthSurface();
    }
  }

  public setSolverMode(mode: PhysicsSolverMode): void {
    if (this.physics.solverMode === mode) return;
    this.physics.solverMode = mode;
    if (mode === 'nbody_verlet') {
      this.physics.resetAtEpoch(this.physics.getDiagnostics().simTimeYears);
    }
  }

  public setJupiterMassMultiplier(mult: number): void {
    this.physics.setJupiterMassMultiplier(mult);
  }

  public setRelativity1PN(enabled: boolean): void {
    this.physics.relativity1PN = enabled;
  }

  public resetPhysicsEpoch(timeYears?: number): void {
    if (typeof timeYears === 'number') {
      this.physics.resetAtEpoch(timeYears);
    } else {
      this.physics.resetToLiveEpoch();
    }
    this.scaleFactor = 1.0;
  }

  public resetToLiveEpoch(): void {
    this.physics.resetToLiveEpoch();
    this.scaleFactor = 1.0;
  }

  public setGridVisible(v: boolean): void {
    this.gridVisible = v;
    if (this.eclipticGridGroup) this.eclipticGridGroup.visible = v;
  }

  public setOrbitsVisible(v: boolean): void {
    this.orbitsVisible = v;
    for (const line of this.solarOrbitLines) {
      line.visible = v;
    }
    for (const line of this.exoOrbitLines) {
      line.visible = v;
    }
  }

  public setVectorsVisible(v: boolean): void {
    this.vectorsVisible = v;
    if (this.velocityVectorsLine) this.velocityVectorsLine.visible = v;
  }

  public setSimilarityLinksVisible(v: boolean): void {
    this.similarityLinksVisible = v;
  }

  public setLabelsVisible(v: boolean): void {
    this.labelsVisible = v;
  }

  public setGalacticHelixActive(active: boolean): void {
    this.galacticHelixActive = active;
    if (this.galacticHelixGroup) {
      this.galacticHelixGroup.visible = active;
    }
    if (active && (this.logD > -1.1 || this.logD < -3.6)) {
      this.focusedId = 'sol-sun';
      this.targetLogD = -2.45;
    }
  }

  private computeFocusVectorLy(target: THREE.Vector3): THREE.Vector3 {
    const obj = this.catalogMap.get(this.focusedId);
    if (!obj) return target.set(0, 0, 0);
    const pos = this.physics.getObjectWorldPositionLy(obj, this.catalogMap);
    return target.set(pos[0], pos[1], pos[2]);
  }

  private bindEvents(): void {
    const cv = this.renderer.domElement;
    let pointerDownPos: [number, number] = [0, 0];
    let pointerDownTime = 0;
    let movedSinceDown = false;
    let lastMoveTime = performance.now();

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.flightAnim = null;
      this.targetLogD = null;
      this.yawVelocity = 0;
      this.pitchVelocity = 0;
      try {
        cv.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic events
      }
      cv.style.cursor = 'grabbing';
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      lastMoveTime = performance.now();

      if (this.pointers.size === 1) {
        this.wasMultiTouch = false;
        pointerDownPos = [e.clientX, e.clientY];
        pointerDownTime = performance.now();
        movedSinceDown = false;
      } else if (this.pointers.size === 2) {
        this.wasMultiTouch = true;
        this.twoFingerTapStart = performance.now();
        this.twoFingerMoved = false;
        movedSinceDown = true;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const now = performance.now();
      const wasTwoFingers = this.pointers.size === 2;
      this.pointers.delete(e.pointerId);

      // Two-finger quick tap -> smoothly zoom out 1.6 orders of magnitude
      if (wasTwoFingers && !this.twoFingerMoved && now - this.twoFingerTapStart < 280) {
        this.targetLogD = THREE.MathUtils.clamp(this.logD + 1.6, this.getMinSafeLogD(), MAX_LOG_D);
        this.twoFingerTapStart = 0;
      }

      // Single-finger double tap or direct canvas click-to-select body
      if (
        this.pointers.size === 0 &&
        !this.wasMultiTouch &&
        !movedSinceDown &&
        now - pointerDownTime < 260
      ) {
        const distFromLast = Math.hypot(e.clientX - this.lastTapPos[0], e.clientY - this.lastTapPos[1]);
        if (now - this.lastTapTime < 320 && distFromLast < 44) {
          const minSafe = this.getMinSafeLogD();
          const next = this.logD - 1.4;
          if (this.focusedId === 'sol-earth' && this.logD <= minSafe + 0.08) {
            this.logD = minSafe;
            this.maybeTriggerEarthSurface();
          } else {
            this.targetLogD = THREE.MathUtils.clamp(next, minSafe, MAX_LOG_D);
          }
          this.lastTapTime = 0;
        } else {
          this.lastTapTime = now;
          this.lastTapPos = [e.clientX, e.clientY];
          // Check if user clicked directly on a visible projected celestial object
          const rect = cv.getBoundingClientRect();
          const px = e.clientX - rect.left;
          const py = e.clientY - rect.top;
          let bestId: string | null = null;
          let bestDist = 26;
          for (let i = 0; i < this.labels.length; i++) {
            const lb = this.labels[i];
            if (lb.el.style.display === 'none') continue;
            lb.anchor.getWorldPosition(_tmpVec).project(this.camera);
            if (_tmpVec.z >= 1) continue;
            const sx = (_tmpVec.x * 0.5 + 0.5) * this.width;
            const sy = (-_tmpVec.y * 0.5 + 0.5) * this.height;
            const dPx = Math.hypot(px - sx, py - sy);
            if (dPx < bestDist) {
              bestDist = dPx;
              bestId = lb.id;
            }
          }
          if (bestId && bestId !== this.focusedId) {
            this.callbacks.onSelectObject(bestId);
          }
        }
      }

      if (this.pointers.size === 0) {
        cv.style.cursor = 'grab';
        this.wasMultiTouch = false;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const prev = this.pointers.get(e.pointerId);
      if (!prev) return;

      const now = performance.now();
      const dtSec = Math.max(0.004, Math.min(0.05, (now - lastMoveTime) / 1000));
      lastMoveTime = now;

      const dx = e.clientX - prev[0];
      const dy = e.clientY - prev[1];

      if (Math.hypot(e.clientX - pointerDownPos[0], e.clientY - pointerDownPos[1]) > 8) {
        movedSinceDown = true;
      }

      if (this.pointers.size === 2) {
        const other = [...this.pointers.entries()].find(([k]) => k !== e.pointerId)?.[1];
        if (other) {
          const prevDist = Math.hypot(prev[0] - other[0], prev[1] - other[1]);
          const nextDist = Math.hypot(e.clientX - other[0], e.clientY - other[1]);
          if (Math.abs(nextDist - prevDist) > 4 || Math.hypot(dx, dy) > 8) {
            this.twoFingerMoved = true;
          }
          if (prevDist > 12 && nextDist > 12) {
            // Smooth proportional logarithmic pinch zoom
            const scaleDelta = Math.log10(nextDist / prevDist) * 2.15;
            const minSafe = this.getMinSafeLogD();
            const rawLogD = this.logD - scaleDelta;
            this.logD = THREE.MathUtils.clamp(rawLogD, minSafe, MAX_LOG_D);
            if (this.focusedId === 'sol-earth' && scaleDelta > 0 && rawLogD <= minSafe + 0.015) {
              this.maybeTriggerEarthSurface();
            }
          }
          // Gentle two-finger midpoint orbit
          this.targetYaw += dx * 0.0022;
          this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.0022, -1.5, 1.5);
        }
      } else if (this.pointers.size === 1 && !this.wasMultiTouch) {
        // Touch gets slightly higher sensitivity for comfortable thumb sweeps
        const sens = e.pointerType === 'touch' ? 0.0064 : 0.0052;
        const dYaw = dx * sens;
        const dPitch = dy * sens;
        this.targetYaw += dYaw;
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dPitch, -1.5, 1.5);

        // Record smoothed angular velocity for kinetic fling inertia
        const instYawVel = THREE.MathUtils.clamp(dYaw / dtSec, -6, 6);
        const instPitchVel = THREE.MathUtils.clamp(dPitch / dtSec, -4.5, 4.5);
        this.yawVelocity = THREE.MathUtils.lerp(this.yawVelocity, instYawVel, 0.45);
        this.pitchVelocity = THREE.MathUtils.lerp(this.pitchVelocity, instPitchVel, 0.45);
      }
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.flightAnim = null;
      this.targetLogD = null;
      const minSafe = this.getMinSafeLogD();
      const rawLogD = this.logD + e.deltaY * 0.00145;
      this.logD = THREE.MathUtils.clamp(rawLogD, minSafe, MAX_LOG_D);
      if (this.focusedId === 'sol-earth' && e.deltaY < 0 && rawLogD <= minSafe + 0.015) {
        this.maybeTriggerEarthSurface();
      }
    };
    const onContextLost = (e: Event) => {
      e.preventDefault();
      this.callbacks.onContextLost?.(true);
    };
    const onContextRestored = () => {
      this.callbacks.onContextLost?.(false);
    };

    cv.addEventListener('pointerdown', onPointerDown);
    cv.addEventListener('pointerup', onPointerUp);
    cv.addEventListener('pointercancel', onPointerUp);
    cv.addEventListener('pointermove', onPointerMove);
    cv.addEventListener('wheel', onWheel, { passive: false });
    cv.addEventListener('webglcontextlost', onContextLost);
    cv.addEventListener('webglcontextrestored', onContextRestored);
    window.addEventListener('resize', this.handleResize);

    this.unbindEvents = () => {
      cv.removeEventListener('pointerdown', onPointerDown);
      cv.removeEventListener('pointerup', onPointerUp);
      cv.removeEventListener('pointercancel', onPointerUp);
      cv.removeEventListener('pointermove', onPointerMove);
      cv.removeEventListener('wheel', onWheel);
      cv.removeEventListener('webglcontextlost', onContextLost);
      cv.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('resize', this.handleResize);
    };
  }

  private unbindEvents: () => void = () => {};

  private handleResize = (): void => {
    this.width = Math.max(1, this.container.clientWidth || window.innerWidth);
    this.height = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setSize(this.width, this.height);
    }
    if (this.bloomPass) {
      this.bloomPass.resolution.set(this.width, this.height);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 6);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 6);
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min((now - this.lastPerfNow) / 1000, 0.1);
    this.lastPerfNow = now;
    this.shaderTime += dt;

    // 1. Advance Physics Engine (days -> years)
    const dtYears = (dt * this.timeRateDaysPerSec) / 365.25;
    this.physics.step(dtYears);
    const simYears = this.physics.getDiagnostics().simTimeYears;
    const isRealTimeOrPaused = Math.abs(this.timeRateDaysPerSec) <= 0.001;

    // 1b. Cosmological Expansion Integration (FLRW scale factor a(t)):
    // In Real-Time (1s/s), expand strictly at 1:1 physical Hubble time; at fast presets scale by expansionRate.
    const expansionDtYears = this.expansionPaused
      ? 0
      : isRealTimeOrPaused
      ? dtYears
      : dtYears * this.expansionRate * 0.001;
    if (expansionDtYears > 0) {
      const H0 = 6.89e-11; // per year
      const omegaM = 0.315;
      const omegaLambda = 0.685;
      const da =
        H0 *
        this.scaleFactor *
        Math.sqrt(omegaM / (this.scaleFactor * this.scaleFactor * this.scaleFactor) + omegaLambda) *
        expansionDtYears;
      this.scaleFactor = Math.min(8.0, Math.max(0.05, this.scaleFactor + da));
    }

    // 2. Camera Scale & Rotation Damping (enforce dynamic per-body safe zoom perimeter)
    const minSafeLogD = this.getMinSafeLogD();
    let flightT: number | null = null;
    if (this.flightAnim) {
      this.flightAnim.elapsed += dt;
      const u = Math.min(1, this.flightAnim.elapsed / this.flightAnim.duration);
      const ease = u * u * u * (u * (u * 6 - 15) + 10);
      flightT = ease;

      // Quadratic Bezier curve lifting smoothly up to peakLogD midway and descending into endLogD
      const ctrlLogD = 2 * this.flightAnim.peakLogD - 0.5 * (this.flightAnim.startLogD + this.flightAnim.endLogD);
      const omt = 1 - u;
      this.logD = omt * omt * this.flightAnim.startLogD + 2 * omt * u * ctrlLogD + u * u * this.flightAnim.endLogD;

      if (u >= 1) {
        this.targetLogD = this.flightAnim.endLogD;
        this.flightAnim = null;
      }
    } else if (this.journeyActive) {
      this.logD += this.journeyDir * dt * 0.34;
      if (this.logD >= MAX_LOG_D) {
        this.logD = MAX_LOG_D;
        this.journeyDir = -1;
      } else if (this.logD <= minSafeLogD) {
        this.logD = minSafeLogD;
        this.journeyDir = 1;
      }
    } else if (this.targetLogD !== null) {
      const clampedTarget = THREE.MathUtils.clamp(this.targetLogD, minSafeLogD, MAX_LOG_D);
      this.logD = THREE.MathUtils.damp(this.logD, clampedTarget, 3.2, dt);
      if (Math.abs(clampedTarget - this.logD) < 0.008) {
        this.logD = clampedTarget;
        this.targetLogD = null;
      }
    }
    // Apply smooth kinetic inertia after touch/drag release
    if (this.pointers.size === 0) {
      if (Math.abs(this.yawVelocity) > 0.002 || Math.abs(this.pitchVelocity) > 0.002) {
        this.targetYaw += this.yawVelocity * dt;
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + this.pitchVelocity * dt, -1.5, 1.5);
        const decay = Math.exp(-5.2 * dt);
        this.yawVelocity *= decay;
        this.pitchVelocity *= decay;
      } else {
        this.yawVelocity = 0;
        this.pitchVelocity = 0;
      }
    }

    this.logD = THREE.MathUtils.clamp(this.logD, minSafeLogD, MAX_LOG_D);
    this.yaw = THREE.MathUtils.damp(this.yaw, this.targetYaw, 11, dt);
    this.pitch = THREE.MathUtils.damp(this.pitch, this.targetPitch, 11, dt);

    // Emit smooth dissolve progress between 460,000 km and 200,000 km when focusing Earth
    let nextDissolve = 0;
    if (this.focusedId === 'sol-earth') {
      const span = Math.max(0.05, EARTH_DISSOLVE_START_LOG_D - EARTH_MIN_LOG_D);
      const raw = THREE.MathUtils.clamp((EARTH_DISSOLVE_START_LOG_D - this.logD) / span, 0, 1);
      nextDissolve = raw * raw * (3 - 2 * raw);
      if (this.logD <= EARTH_MIN_LOG_D + 0.008 && now >= this.earthSurfaceCooldownUntil) {
        this.maybeTriggerEarthSurface();
      }
    }
    if (Math.abs(nextDissolve - this.lastEarthDissolveEmitted) > 0.004 || (nextDissolve === 0 && this.lastEarthDissolveEmitted !== 0)) {
      this.lastEarthDissolveEmitted = nextDissolve;
      this.callbacks.onEarthDissolveProgress?.(nextDissolve);
    }

    const D = Math.pow(10, this.logD);
    const viewAu = D / AU_IN_LY;
    const pxScale = (PIXEL_RADIUS_FACTOR * this.height) / Math.max(viewAu, 1e-12);

    // 3. Exact Live Target Focus Lock (zero velocity lag on orbiting planets/moons) & World Orientation
    this.computeFocusVectorLy(_focusTarget);
    if (this.flightAnim && flightT !== null) {
      _focusCurrent.lerpVectors(this.flightAnim.startPos, _focusTarget, flightT);
    } else if (this.focusBlend && this.focusBlend.targetId === this.focusedId) {
      this.focusBlend.elapsed += dt;
      const u = Math.min(1, this.focusBlend.elapsed / this.focusBlend.duration);
      const s = u * u * (3 - 2 * u);
      _focusCurrent.lerpVectors(this.focusBlend.startPos, _focusTarget, s);
      if (u >= 1) {
        _focusCurrent.copy(_focusTarget);
        this.focusBlend = null;
      }
    } else {
      _focusCurrent.copy(_focusTarget);
      this.focusBlend = null;
    }
    this.world.rotation.set(this.pitch, this.yaw, 0, 'XYZ');

    const off = -CAMERA_K / D;
    this.solarFocusAu.copy(_focusCurrent).divideScalar(AU_IN_LY);

    // 4. Scale & Fade All Cosmic Layers
    for (const L of this.layers) {
      const op = fadeRange(this.logD, L.range);
      L.opacity = op;
      L.group.visible = op > 0.0005;
      if (L.id === 'solar' && L.group.visible) {
        L.group.scale.setScalar((AU_IN_LY / D) * CAMERA_K);
        L.group.position.set(0, 0, 0);
        if (this.solarOriginGroup) {
          this.solarOriginGroup.position.set(-this.solarFocusAu.x, -this.solarFocusAu.y, -this.solarFocusAu.z);
        }
      } else if (!L.free && L.group.visible) {
        L.group.scale.setScalar((L.unit / D) * CAMERA_K);
        L.group.position.copy(_focusCurrent).multiplyScalar(off);
      }
      if (L.group.visible) {
        for (const fn of L.opacityCallbacks) fn(op);
      }
    }

    // 5. Update Sol Shaders, Corona Billboard & Distant Beacon Crossfade
    const solarOp = this.solarLayer.opacity;
    if (this.sunPhotosphereMat) this.sunPhotosphereMat.uniforms.uTime.value = this.shaderTime;
    if (this.sunCoronaMat) this.sunCoronaMat.uniforms.uTime.value = this.shaderTime;
    if (this.sunCoronaBillboard) {
      this.sunCoronaBillboard.quaternion.copy(this.world.quaternion).invert();
    }
    if (this.sunBeaconMat) {
      const solPx = this.sunTrueRadiusAu * pxScale;
      const solBeaconFade = 1 - THREE.MathUtils.smoothstep(solPx, 3.0, 8.0);
      this.sunBeaconMat.uniforms.uOpacity.value = solarOp * solBeaconFade;
    }

    // 6. Update Sol System Bodies (local-offset relative to solarFocusAu for zero Float32 jitter), Moons, & Velocity Vectors
    const vecAttr = this.velocityVectorsLine?.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    const fx = this.solarFocusAu.x;
    const fy = this.solarFocusAu.y;
    const fz = this.solarFocusAu.z;
    const simDays = simYears * 365.25;

    for (let i = 0; i < this.solarVisuals.length; i++) {
      const sv = this.solarVisuals[i];
      const { pos, vel } = this.physics.getBodyStateAu(sv.obj);
      sv.group.position.set(pos[0] - fx, pos[1] - fy, pos[2] - fz);

      // Physical sidereal rotation aligned to simulation time (GMST for Earth; capped cleanly at extreme warps)
      if (sv.obj.id === 'sol-earth') {
        const gmstRad = 4.8949612127 + 6.30038809898489 * simDays;
        sv.meshGroup.rotation.y = isRealTimeOrPaused || this.timeRateDaysPerSec <= 1 ? gmstRad : sv.meshGroup.rotation.y + dt * 0.4;
      } else {
        const spinStep = Math.abs(this.timeRateDaysPerSec) <= 1 ? dt * this.timeRateDaysPerSec * 4.5 : dt * 0.35;
        sv.meshGroup.rotation.y += spinStep;
      }
      if (sv.cloudMesh) {
        const cloudStep = isRealTimeOrPaused ? dt * 0.0012 : dt * 0.1;
        sv.cloudMesh.rotation.y += cloudStep;
      }

      // Crossfade Airy-disk beacon out once the true 1:1 planetary globe resolves on screen
      const bodyPx = sv.trueRadiusAu * pxScale;
      sv.beaconMat.uniforms.uOpacity.value = solarOp * (1 - THREE.MathUtils.smoothstep(bodyPx, 3.0, 8.0));

      // Velocity vector fading tail (points backwards along negative velocity from planet center)
      if (vecAttr && this.vectorsVisible) {
        const vecColAttr = this.velocityVectorsLine?.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
        const vScale = Math.min(0.35, Math.max(0.002, viewAu * 0.025));
        vecAttr.setXYZ(i * 2, pos[0] - vel[0] * vScale, pos[1] - vel[1] * vScale, pos[2] - vel[2] * vScale);
        vecAttr.setXYZ(i * 2 + 1, pos[0], pos[1], pos[2]);

        if (vecColAttr) {
          vecColAttr.setXYZ(i * 2, 0.02, 0.08, 0.15);
          vecColAttr.setXYZ(i * 2 + 1, 0.22, 0.74, 0.97);
        }
      }

      // Moons at exact 1:1 physical scale
      for (const m of sv.moons) {
        if (!m.obj.orbit) continue;
        const mState =
          m.obj.id === 'sol-moon'
            ? computeLunarState3D(m.obj.orbit, simYears)
            : computeKeplerianState3D(m.obj.orbit, simYears, 1e-3);
        m.group.position.set(mState.pos[0], mState.pos[1], mState.pos[2]);
        m.mesh.rotation.y = Math.atan2(-mState.pos[2], mState.pos[0]);
        const moonPx = m.trueRadiusAu * pxScale;
        m.beaconMat.uniforms.uOpacity.value = solarOp * (1 - THREE.MathUtils.smoothstep(moonPx, 2.5, 7.5));
      }
    }
    if (vecAttr && this.vectorsVisible) {
      vecAttr.needsUpdate = true;
      const vecColAttr = this.velocityVectorsLine?.geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (vecColAttr) vecColAttr.needsUpdate = true;
    }

    // 6b. Update Moving-Sol Galactic Helix Corkscrew Trails & Solar Apex Streaks
    if (
      this.galacticHelixActive &&
      this.solarLayer.group.visible &&
      this.galacticHelixTrailsLine &&
      this.galacticHelixApexLine
    ) {
      const hPos = this.galacticHelixTrailsLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      const hCol = this.galacticHelixTrailsLine.geometry.getAttribute('color') as THREE.BufferAttribute;
      let vIdx = 0;

      for (let b = 0; b < this.galacticHelixBodies.length; b++) {
        const hb = this.galacticHelixBodies[b];
        const orbit = hb.sv.obj.orbit;
        if (!orbit) continue;

        const st0 = computeKeplerianState3D(orbit, simYears, 1.0);
        const dx0 = hb.sv.group.position.x - st0.pos[0];
        const dy0 = hb.sv.group.position.y - st0.pos[1];
        const dz0 = hb.sv.group.position.z - st0.pos[2];

        let px0 = hb.sv.group.position.x;
        let py0 = hb.sv.group.position.y;
        let pz0 = hb.sv.group.position.z;
        const baseR = hb.color.r;
        const baseG = hb.color.g;
        const baseB = hb.color.b;
        const steps = hb.steps;

        for (let s = 0; s < steps; s++) {
          const t0 = s / steps;
          const t1 = (s + 1) / steps;
          const tau1 = t1 * hb.tauSpanYears;
          const st1 = computeKeplerianState3D(orbit, simYears - tau1, 1.0);
          const drift1 = SOL_HELIX_SPEED_AU_YR * tau1;
          const blend = Math.pow(1 - t1, 4);
          const px1 = st1.pos[0] + dx0 * blend - SOL_APEX_DIR.x * drift1;
          const py1 = st1.pos[1] + dy0 * blend - SOL_APEX_DIR.y * drift1;
          const pz1 = st1.pos[2] + dz0 * blend - SOL_APEX_DIR.z * drift1;

          hPos.setXYZ(vIdx, px0, py0, pz0);
          hPos.setXYZ(vIdx + 1, px1, py1, pz1);

          const f0 = Math.pow(1 - t0, 1.55);
          const f1 = Math.pow(1 - t1, 1.55);
          const w0 = s === 0 ? 0.52 : 0.16 * f0;
          const w1 = 0.14 * f1;
          hCol.setXYZ(vIdx, (baseR + w0 * (1 - baseR)) * f0, (baseG + w0 * (1 - baseG)) * f0, (baseB + w0 * (1 - baseB)) * f0);
          hCol.setXYZ(vIdx + 1, (baseR + w1 * (1 - baseR)) * f1, (baseG + w1 * (1 - baseG)) * f1, (baseB + w1 * (1 - baseB)) * f1);

          px0 = px1;
          py0 = py1;
          pz0 = pz1;
          vIdx += 2;
        }
      }
      hPos.needsUpdate = true;
      hCol.needsUpdate = true;

      const aPos = this.galacticHelixApexLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      const aCol = this.galacticHelixApexLine.geometry.getAttribute('color') as THREE.BufferAttribute;

      // Central Sol Apex Beam (-210 AU behind Sol -> +55 AU ahead of Sol)
      aPos.setXYZ(0, SOL_APEX_DIR.x * HELIX_CORRIDOR_MIN_AU, SOL_APEX_DIR.y * HELIX_CORRIDOR_MIN_AU, SOL_APEX_DIR.z * HELIX_CORRIDOR_MIN_AU);
      aPos.setXYZ(1, SOL_APEX_DIR.x * HELIX_CORRIDOR_MAX_AU, SOL_APEX_DIR.y * HELIX_CORRIDOR_MAX_AU, SOL_APEX_DIR.z * HELIX_CORRIDOR_MAX_AU);
      aCol.setXYZ(0, 0.25, 0.16, 0.04);
      aCol.setXYZ(1, 0.98, 0.86, 0.45);

      const flowShift = simYears * SOL_HELIX_SPEED_AU_YR;
      for (let k = 0; k < this.galacticHelixStreakSeeds.length; k++) {
        const sd = this.galacticHelixStreakSeeds[k];
        const raw = (sd.phase * HELIX_CORRIDOR_LEN_AU - flowShift) % HELIX_CORRIDOR_LEN_AU;
        const wrapped = raw < 0 ? raw + HELIX_CORRIDOR_LEN_AU : raw;
        const sHead = HELIX_CORRIDOR_MIN_AU + wrapped;
        const sTail = sHead + sd.len;
        const norm = wrapped / HELIX_CORRIDOR_LEN_AU;
        const env = Math.sin(norm * Math.PI);
        const bright = (sd.isCore ? 0.9 : 0.48) * env;

        const baseX = SOL_APEX_U.x * sd.u + SOL_APEX_V.x * sd.v;
        const baseY = SOL_APEX_U.y * sd.u + SOL_APEX_V.y * sd.v;
        const baseZ = SOL_APEX_U.z * sd.u + SOL_APEX_V.z * sd.v;

        const idx = (k + 1) * 2;
        aPos.setXYZ(idx, baseX + SOL_APEX_DIR.x * sHead, baseY + SOL_APEX_DIR.y * sHead, baseZ + SOL_APEX_DIR.z * sHead);
        aPos.setXYZ(idx + 1, baseX + SOL_APEX_DIR.x * sTail, baseY + SOL_APEX_DIR.y * sTail, baseZ + SOL_APEX_DIR.z * sTail);

        if (sd.isCore) {
          aCol.setXYZ(idx, 0.99 * bright, 0.88 * bright, 0.5 * bright);
          aCol.setXYZ(idx + 1, 0.25 * bright, 0.16 * bright, 0.04 * bright);
        } else {
          aCol.setXYZ(idx, 0.48 * bright, 0.84 * bright, 0.99 * bright);
          aCol.setXYZ(idx + 1, 0.05 * bright, 0.15 * bright, 0.35 * bright);
        }
      }
      aPos.needsUpdate = true;
      aCol.needsUpdate = true;
    }

    // 7. Update Free Exoplanet Systems (exact 1:1 stellar & planetary radii)
    if (this.exoLayer.group.visible) {
      const exoOp = this.exoLayer.opacity;
      const exoScale = (AU_IN_LY / D) * CAMERA_K;
      const focusedObj = this.catalogMap.get(this.focusedId);
      const activeHostId =
        focusedObj?.category === 'exoplanet' ? focusedObj.parentId : focusedObj?.id;

      for (const sys of this.exoVisuals) {
        sys.group.position.copy(sys.hostPosLy).sub(_focusCurrent).multiplyScalar(CAMERA_K / D);
        sys.group.scale.setScalar(exoScale);
        sys.hostPhotosphereMat.uniforms.uTime.value = this.shaderTime;
        sys.hostCoronaBillboard.quaternion.copy(this.world.quaternion).invert();

        const hostPx = sys.hostTrueRadiusAu * pxScale;
        sys.hostBeaconMat.uniforms.uOpacity.value = exoOp * (1 - THREE.MathUtils.smoothstep(hostPx, 3.0, 8.0));

        if (this.exoStarLight && sys.host.id === activeHostId) {
          this.exoStarLight.position.copy(sys.group.position);
          this.exoStarLight.color.set(sys.host.color);
        }

        for (const pl of sys.planets) {
          if (!pl.obj.orbit) continue;
          const st = computeKeplerianState3D(pl.obj.orbit, simYears, sys.host.massValue || 0.5);
          pl.group.position.set(st.pos[0], st.pos[1], st.pos[2]);
          pl.mesh.rotation.y += dt * 0.3;
          const plPx = pl.trueRadiusAu * pxScale;
          pl.beaconMat.uniforms.uOpacity.value = exoOp * (1 - THREE.MathUtils.smoothstep(plPx, 2.5, 7.5));
        }
      }
    }

    // 7a. Update Dynamic 3D Star Photosphere & Corona for any focused nearby_star (Sirius, Betelgeuse, Gaia DR3, etc.)
    if (this.focalStarGroup && this.focalStarPhotosphereMat && this.focalStarCoronaMat && this.focalStarCoronaBillboard) {
      const focusedObj = this.catalogMap.get(this.focusedId);
      if (focusedObj && focusedObj.category === 'nearby_star' && focusedObj.coords) {
        if (this.focalStarActiveId !== focusedObj.id) {
          this.focalStarActiveId = focusedObj.id;
          const baseCol = new THREE.Color(focusedObj.color || '#ffe699');
          const coreCol = baseCol.clone().lerp(new THREE.Color(0xffffff), 0.35);
          const rimCol = baseCol.clone().multiplyScalar(0.52);
          (this.focalStarPhotosphereMat.uniforms.uCoreColor.value as THREE.Color).copy(coreCol);
          (this.focalStarPhotosphereMat.uniforms.uRimColor.value as THREE.Color).copy(rimCol);
          (this.focalStarCoronaMat.uniforms.uColor.value as THREE.Color).copy(baseCol);
        }
        const starPos = coordsToThree(focusedObj.coords);
        this.focalStarGroup.position
          .set(starPos[0], starPos[1], starPos[2])
          .sub(_focusCurrent)
          .multiplyScalar(CAMERA_K / D);

        const rLy = getObjectRadiusAu(focusedObj) * AU_IN_LY;
        const scaleWorld = Math.max((rLy / D) * CAMERA_K, 1e-6);
        const lyPxScale = (PIXEL_RADIUS_FACTOR * this.height) / Math.max(D, 1e-12);
        const pxRad = rLy * lyPxScale;
        const starFade = THREE.MathUtils.smoothstep(pxRad, 0.5, 3.0);

        this.focalStarGroup.visible = starFade > 0.005;
        if (this.focalStarGroup.visible) {
          this.focalStarGroup.scale.setScalar(scaleWorld);
          this.focalStarPhotosphereMat.uniforms.uTime.value = this.shaderTime;
          this.focalStarPhotosphereMat.uniforms.uOpacity.value = starFade;
          this.focalStarCoronaMat.uniforms.uTime.value = this.shaderTime;
          this.focalStarCoronaMat.uniforms.uOpacity.value = starFade * 0.52;
          this.focalStarCoronaBillboard.quaternion.copy(this.world.quaternion).invert();
        }
      } else {
        this.focalStarGroup.visible = false;
      }
    }

    // 7b. Update Exotic Phenomena Layer (Black Holes, Quasars, Volumetric Nebulae, Gas Fields, Pulsars, SNRs)
    if (this.exoticLayer.group.visible) {
      const exoticOp = this.exoticLayer.opacity;
      const lyPxScale = (PIXEL_RADIUS_FACTOR * this.height) / Math.max(D, 1e-12);

      // Compute camera position once in world-local space (undoing this.world rotation) for exact 3D volumetric raymarching
      _invWorldQuat.copy(this.world.quaternion).invert();
      _camInWorld.set(0, 0, CAMERA_K).applyQuaternion(_invWorldQuat);

      for (let i = 0; i < this.exoticVisuals.length; i++) {
        const ex = this.exoticVisuals[i];
        ex.group.position.copy(ex.posLy).sub(_focusCurrent).multiplyScalar(CAMERA_K / D);
        const worldDistSq = ex.group.position.lengthSq();
        const isFocused = ex.obj.id === this.focusedId;

        // Cull only beyond extended camera far sphere so distant structures stay visible
        const inRange = isFocused || worldDistSq < 58000 * 58000;
        ex.group.visible = inRange;
        if (!inRange) continue;

        const scaleWorld = Math.max((ex.renderRadiusLy / D) * CAMERA_K, 1e-6);
        ex.assemblyGroup.scale.setScalar(scaleWorld);

        const pxRad = ex.renderRadiusLy * lyPxScale;
        const assemblyFade = THREE.MathUtils.smoothstep(pxRad, 1.2, 5.5);
        const beaconFade = 1 - THREE.MathUtils.smoothstep(pxRad, 7.0, 18.0);

        ex.beaconMat.uniforms.uOpacity.value = exoticOp * beaconFade;
        ex.assemblyGroup.visible = assemblyFade > 0.005;

        if (ex.assemblyGroup.visible) {
          for (let m = 0; m < ex.timeMaterials.length; m++) {
            ex.timeMaterials[m].uniforms.uTime.value = this.shaderTime;
          }
          const finalOp = exoticOp * assemblyFade;
          for (let m = 0; m < ex.opacityMaterials.length; m++) {
            ex.opacityMaterials[m].uniforms.uOpacity.value = finalOp;
          }
          for (let m = 0; m < ex.basicOpacityMaterials.length; m++) {
            ex.basicOpacityMaterials[m].opacity = finalOp;
          }
          if (ex.volumetricMaterials.length > 0) {
            const invScale = 1 / scaleWorld;
            const cx = (_camInWorld.x - ex.group.position.x) * invScale;
            const cy = (_camInWorld.y - ex.group.position.y) * invScale;
            const cz = (_camInWorld.z - ex.group.position.z) * invScale;
            for (let m = 0; m < ex.volumetricMaterials.length; m++) {
              (ex.volumetricMaterials[m].uniforms.uCameraLocal.value as THREE.Vector3).set(cx, cy, cz);
            }
          }
          for (let b = 0; b < ex.billboards.length; b++) {
            ex.billboards[b].quaternion.copy(_invWorldQuat);
          }
          if (ex.spinPivot && ex.spinRateRadSec) {
            ex.spinPivot.rotation.y += dt * ex.spinRateRadSec;
          }
        }
      }
    }

    // 8. Update 3D Similarity Constellation Links
    if (this.similarityLinksLine) {
      const showLinks = this.similarityLinksVisible && this.similarityNeighbors.length > 0;
      this.similarityLinksLine.visible = showLinks;
      if (showLinks) {
        const focalObj = this.catalogMap.get(this.focusedId);
        if (focalObj) {
          const p0 = this.physics.getObjectWorldPositionLy(focalObj, this.catalogMap);
          _posA.set(p0[0], p0[1], p0[2]).sub(_focusCurrent).multiplyScalar(CAMERA_K / D);

          const lPos = this.similarityLinksLine.geometry.getAttribute('position') as THREE.BufferAttribute;
          const lCol = this.similarityLinksLine.geometry.getAttribute('color') as THREE.BufferAttribute;

          for (let i = 0; i < this.similarityNeighbors.length; i++) {
            const nb = this.similarityNeighbors[i];
            const p1 = this.physics.getObjectWorldPositionLy(nb.object, this.catalogMap);
            _posB.set(p1[0], p1[1], p1[2]).sub(_focusCurrent).multiplyScalar(CAMERA_K / D);
            // Clamp extreme far endpoints onto sphere radius 48 so lines always point cleanly toward distant neighbors
            if (_posB.lengthSq() > 48 * 48) {
              _posB.normalize().multiplyScalar(48);
            }
            lPos.setXYZ(i * 2, _posA.x, _posA.y, _posA.z);
            lPos.setXYZ(i * 2 + 1, _posB.x, _posB.y, _posB.z);

            const w = THREE.MathUtils.clamp(nb.score, 0.25, 1.0);
            lCol.setXYZ(i * 2, 0.22 * w, 0.74 * w, 0.97 * w);
            lCol.setXYZ(i * 2 + 1, 0.62 * w, 0.45 * w, 0.98 * w);
          }
          lPos.needsUpdate = true;
          lCol.needsUpdate = true;
        }
      }
    }

    // 8b. Update 3D Star Travel Navigation Route Overlay
    if (this.navigationRouteLine) {
      const legCount = Math.max(0, this.navigationWaypointIds.length - 1);
      this.navigationRouteLine.visible = legCount > 0;
      if (legCount > 0) {
        const rPos = this.navigationRouteLine.geometry.getAttribute('position') as THREE.BufferAttribute;
        const rCol = this.navigationRouteLine.geometry.getAttribute('color') as THREE.BufferAttribute;
        const scale = CAMERA_K / D;

        for (let i = 0; i < legCount; i++) {
          const objA = this.catalogMap.get(this.navigationWaypointIds[i]);
          const objB = this.catalogMap.get(this.navigationWaypointIds[i + 1]);
          if (!objA || !objB) continue;

          const pA = this.physics.getObjectWorldPositionLy(objA, this.catalogMap);
          const pB = this.physics.getObjectWorldPositionLy(objB, this.catalogMap);
          _posA.set(pA[0], pA[1], pA[2]).sub(_focusCurrent).multiplyScalar(scale);
          _posB.set(pB[0], pB[1], pB[2]).sub(_focusCurrent).multiplyScalar(scale);

          if (_posA.lengthSq() > 4500 * 4500) _posA.normalize().multiplyScalar(4500);
          if (_posB.lengthSq() > 4500 * 4500) _posB.normalize().multiplyScalar(4500);

          rPos.setXYZ(i * 2, _posA.x, _posA.y, _posA.z);
          rPos.setXYZ(i * 2 + 1, _posB.x, _posB.y, _posB.z);

          // Crisp cyan -> warm gold gradient along route trajectory
          const frac = (i + 1) / legCount;
          rCol.setXYZ(i * 2, 0.22, 0.78, 0.98);
          rCol.setXYZ(i * 2 + 1, 0.22 + 0.75 * frac, 0.78 - 0.04 * frac, 0.98 - 0.65 * frac);
        }
        rPos.needsUpdate = true;
        rCol.needsUpdate = true;
      }
    }

    // 9. Render Frame
    this.scene.updateMatrixWorld(true);
    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    // 10. Project 3D Semantic Labels
    for (let i = 0; i < this.labels.length; i++) {
      const lb = this.labels[i];
      let show = this.labelsVisible && lb.layer.opacity > 0.32 && D >= lb.lo && D <= lb.hi;
      if (show) {
        lb.anchor.getWorldPosition(_tmpVec).project(this.camera);
        show = _tmpVec.z < 1 && Math.abs(_tmpVec.x) < 1.04 && Math.abs(_tmpVec.y) < 1.04;
        if (show) {
          const sx = (_tmpVec.x * 0.5 + 0.5) * this.width + 7;
          const sy = (-_tmpVec.y * 0.5 + 0.5) * this.height - 9;
          lb.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
          lb.el.style.color = lb.id === this.focusedId ? '#38bdf8' : '';
        }
      }
      lb.el.style.display = show ? 'block' : 'none';
    }

    // 11. Emit Throttled Telemetry (~12 Hz) to React HUD
    if (now - this.lastTelemetryEmit > 85) {
      this.lastTelemetryEmit = now;
      const focusedObj = this.catalogMap.get(this.focusedId);
      this.callbacks.onTelemetry({
        logD: this.logD,
        minLogD: minSafeLogD,
        viewRadiusLy: D,
        simTimeYears: simYears,
        layers: this.layers.map((L) => ({
          id: L.id,
          name: L.name,
          color: L.color,
          provenance: L.provenance,
          opacity: L.opacity,
        })),
        diagnostics: this.physics.getDiagnostics(),
        focusedTelemetry: focusedObj ? this.physics.getTelemetry(focusedObj) : null,
      });
    }

    this.scheduleNextFrame();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unbindEvents();

    for (const lb of this.labels) {
      lb.el.remove();
    }
    this.labels = [];

    for (const tex of this.disposableTextures) {
      tex.dispose();
    }
    this.sharedSphereGeo.dispose();
    this.sharedLowSphereGeo.dispose();
    this.sharedPlaneGeo.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
