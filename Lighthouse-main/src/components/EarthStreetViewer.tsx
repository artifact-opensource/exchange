import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as THREE from 'three';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Compass,
  Globe2,
  Layers,
  MapPin,
  Mountain,
  Moon,
  Navigation,
  Satellite,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { simYearsToUtcDate } from '../data/seedCatalog';
import {
  WORLD_NIGHT_CITIES_GEOJSON,
  WORLD_NIGHT_CORRIDORS_GEOJSON,
  buildSolarNightMultiPolygon,
  buildTerminatorBandsGeoJSON,
  computeSolarElevationDeg,
  computeSubSolarPoint,
  type SubSolarPoint,
} from '../lib/solarEphemeris';

interface EarthStreetViewerProps {
  onBackToSpace: () => void;
  initialLat?: number;
  initialLng?: number;
  simTimeYears?: number;
  dissolveProgress?: number;
  interactive?: boolean;
}

type EarthMapMode = 'topo' | 'satellite' | 'city3d';

interface PanoramaxFrame {
  id: string;
  url: string;
  thumbUrl: string;
  lat: number;
  lng: number;
  title: string;
  azimuthDeg?: number;
}

const PRESET_LOCATIONS = [
  { name: 'Swiss Alps (Matterhorn)', lat: 45.9763, lng: 7.6585, zoom: 13.4, pitch: 66 },
  { name: 'Paris (Eiffel Tower)', lat: 48.8584, lng: 2.2945, zoom: 15.8, pitch: 58 },
  { name: 'New York (Manhattan)', lat: 40.758, lng: -73.9855, zoom: 15.6, pitch: 60 },
  { name: 'Tokyo (Shibuya)', lat: 35.6595, lng: 139.7004, zoom: 15.8, pitch: 58 },
  { name: 'Grand Canyon', lat: 36.1069, lng: -112.1129, zoom: 13.0, pitch: 64 },
  { name: 'Himalayas (Everest)', lat: 27.9881, lng: 86.925, zoom: 12.6, pitch: 68 },
];

const MAP_MODES: Array<{ id: EarthMapMode; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'topo', label: 'Topological 3D', icon: Mountain },
  { id: 'satellite', label: 'Satellite 3D', icon: Satellite },
  { id: 'city3d', label: '3D City', icon: Layers },
];

const NIGHT_FILTER_LAYER_IDS = [
  'night-corridors-halo',
  'night-corridors-core',
  'night-urban-glow',
  'night-roads-halo',
  'night-roads-core',
  'night-cities-outer',
  'night-cities-core',
  'night-places-glow',
] as const;

function makeRadialGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const size = 128;
  const cv = document.createElement('canvas');
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, innerHex);
    grad.addColorStop(0.18, innerHex);
    grad.addColorStop(0.42, midHex);
    grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Pure pitch-black 3D starry space backdrop + true distant Sun disc synchronized
 * with MapLibre globe camera orientation and live ECEF solar vector.
 */
function StarrySpaceCanvas({
  sunEcef,
  cameraViewRef,
}: {
  sunEcef: [number, number, number];
  cameraViewRef: React.MutableRefObject<{ lat: number; lng: number; bearing: number; pitch: number }>;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sunEcefRef = useRef<[number, number, number]>(sunEcef);
  sunEcefRef.current = sunEcef;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 1);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 2000);
    camera.position.set(0, 0, 0);

    // Deterministic seeded starfield matching Observatory deep space aesthetic
    const starCount = 2600;
    const pos = new Float32Array(starCount * 3);
    const col = new Float32Array(starCount * 3);
    let seed = 13379021;
    const rng = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const starPalette = [
      new THREE.Color('#dbeafe'),
      new THREE.Color('#ffffff'),
      new THREE.Color('#fef3c7'),
      new THREE.Color('#fed7aa'),
      new THREE.Color('#bfdbfe'),
    ];

    for (let i = 0; i < starCount; i++) {
      const u = rng();
      const v = rng();
      const theta = 2 * Math.PI * u;
      const phi = Math.acos(2 * v - 1);
      const r = 420 + rng() * 160;
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pos[i * 3 + 2] = r * Math.cos(phi);

      const c = starPalette[Math.floor(rng() * starPalette.length)];
      const mag = rng() > 0.92 ? 1.0 : 0.32 + rng() * 0.6;
      col[i * 3] = c.r * mag;
      col[i * 3 + 1] = c.g * mag;
      col[i * 3 + 2] = c.b * mag;
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const starMat = new THREE.PointsMaterial({
      size: 1.55,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Subtle crisp foreground bright stars
    const brightCount = 240;
    const bPos = new Float32Array(brightCount * 3);
    const bCol = new Float32Array(brightCount * 3);
    for (let i = 0; i < brightCount; i++) {
      const theta = 2 * Math.PI * rng();
      const phi = Math.acos(2 * rng() - 1);
      const r = 400;
      bPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      bPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      bPos[i * 3 + 2] = r * Math.cos(phi);
      const c = starPalette[Math.floor(rng() * starPalette.length)];
      bCol[i * 3] = c.r;
      bCol[i * 3 + 1] = c.g;
      bCol[i * 3 + 2] = c.b;
    }
    const brightGeo = new THREE.BufferGeometry();
    brightGeo.setAttribute('position', new THREE.BufferAttribute(bPos, 3));
    brightGeo.setAttribute('color', new THREE.BufferAttribute(bCol, 3));
    const brightMat = new THREE.PointsMaterial({
      size: 2.6,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    scene.add(new THREE.Points(brightGeo, brightMat));

    // Distant realistic Sun disc + warm atmospheric flare corona in ECEF sky coordinates
    const sunTex = makeRadialGlowTexture('rgba(255, 252, 232, 1)', 'rgba(255, 210, 130, 0.36)');
    const sunMat = new THREE.SpriteMaterial({
      map: sunTex,
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sunSprite = new THREE.Sprite(sunMat);
    sunSprite.scale.set(44, 44, 1);
    scene.add(sunSprite);

    const onResize = () => {
      if (!host) return;
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const dirVec = new THREE.Vector3();
    const northPole = new THREE.Vector3(0, 0, 1);
    const eastVec = new THREE.Vector3();
    const northTangent = new THREE.Vector3();
    const forwardVec = new THREE.Vector3();
    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const lookTarget = new THREE.Vector3();

    let rafId = 0;
    const renderLoop = () => {
      if (disposed) return;

      const view = cameraViewRef.current;
      const latRad = THREE.MathUtils.degToRad(view.lat);
      const lngRad = THREE.MathUtils.degToRad(view.lng);
      const bearRad = THREE.MathUtils.degToRad(view.bearing);
      const pitchRad = THREE.MathUtils.degToRad(Math.min(78, Math.max(0, view.pitch)));

      // ECEF outward radial vector from Earth center through MapLibre focus point
      const radial = dirVec.set(
        Math.cos(latRad) * Math.cos(lngRad),
        Math.cos(latRad) * Math.sin(lngRad),
        Math.sin(latRad)
      );

      // Local East & North tangent unit vectors
      eastVec.crossVectors(northPole, radial);
      if (eastVec.lengthSq() < 1e-6) {
        eastVec.set(0, 1, 0);
      } else {
        eastVec.normalize();
      }
      northTangent.crossVectors(radial, eastVec).normalize();

      // Rotate horizon direction by MapLibre bearing, tilt camera forward by pitch toward horizon
      const headingVec = northTangent
        .clone()
        .multiplyScalar(Math.cos(bearRad))
        .addScaledVector(eastVec, Math.sin(bearRad))
        .normalize();

      forwardVec
        .copy(radial)
        .multiplyScalar(-Math.cos(pitchRad * 0.72))
        .addScaledVector(headingVec, Math.sin(pitchRad * 0.72))
        .normalize();

      camRight.crossVectors(forwardVec, northTangent).normalize();
      if (camRight.lengthSq() < 1e-6) {
        camRight.copy(eastVec);
      }
      camUp.crossVectors(camRight, forwardVec).normalize();

      // Place camera slightly above origin looking into deep space along camera axis
      camera.up.copy(camUp);
      lookTarget.copy(forwardVec).multiplyScalar(100);
      camera.lookAt(lookTarget);

      // Position live Sun disc in ECEF at r=380
      const [sx, sy, sz] = sunEcefRef.current;
      sunSprite.position.set(sx * 380, sy * 380, sz * 380);

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(renderLoop);
    };
    renderLoop();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      starGeo.dispose();
      starMat.dispose();
      brightGeo.dispose();
      brightMat.dispose();
      sunTex.dispose();
      sunMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [cameraViewRef]);

  return <div ref={hostRef} className="absolute inset-0 w-full h-full pointer-events-none z-0 bg-black" />;
}

function buildStyleForMode(mode: EarthMapMode): maplibregl.StyleSpecification | string {
  if (mode === 'city3d') {
    return 'https://tiles.openfreemap.org/styles/liberty';
  }

  const tileUrl =
    mode === 'satellite'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      : 'https://tile.opentopomap.org/{z}/{x}/{y}.png';

  const attribution =
    mode === 'satellite'
      ? 'Esri World Imagery & AWS Open DEM'
      : 'OpenTopoMap (CC-BY-SA) & AWS Open DEM';

  return {
    version: 8,
    sources: {
      baseTiles: {
        type: 'raster',
        tiles: [tileUrl],
        tileSize: 256,
        maxzoom: mode === 'satellite' ? 19 : 17,
        attribution,
      },
      terrainDem: {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 15,
        encoding: 'terrarium',
      },
    },
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: {
          'background-color': '#000000',
          'background-opacity': 0,
        },
      },
      {
        id: 'base-raster',
        type: 'raster',
        source: 'baseTiles',
        paint: {
          'raster-opacity': 1,
          'raster-fade-duration': 200,
        },
      },
      ...(mode === 'topo'
        ? [
            {
              id: 'topo-hillshade',
              type: 'hillshade' as const,
              source: 'terrainDem',
              paint: {
                'hillshade-exaggeration': 0.42,
                'hillshade-shadow-color': '#050811',
                'hillshade-highlight-color': '#ffffff',
                'hillshade-accent-color': '#38bdf8',
              },
            },
          ]
        : []),
    ],
    terrain: {
      source: 'terrainDem',
      exaggeration: mode === 'topo' ? 1.65 : 1.35,
    },
  };
}

function attachSolarDayNightAndGlow(
  map: maplibregl.Map,
  mode: EarthMapMode,
  sun: SubSolarPoint
) {
  try {
    map.setProjection({ type: 'globe' });
  } catch {
    // Fallback if style doesn't expose projection setter
  }

  // Keep sky transparent so the pitch-black Three.js starry skybox shows seamlessly around Earth
  try {
    map.setSky({
      'atmosphere-blend': 0.16,
      'sky-color': 'rgba(0, 0, 0, 0)',
      'horizon-color': 'rgba(56, 130, 210, 0.22)',
      'fog-color': 'rgba(0, 0, 0, 0)',
      'fog-ground-blend': 0.08,
    });
  } catch {
    // Non-fatal if sky unsupported
  }

  // Ensure style background layer doesn't paint opaque daylight over our starry space canvas
  if (map.getLayer('background')) {
    try {
      map.setPaintProperty('background', 'background-opacity', 0);
    } catch {
      // Ignore if custom style background differs
    }
  }

  if (mode === 'city3d') {
    if (!map.getSource('terrainDem')) {
      map.addSource('terrainDem', {
        type: 'raster-dem',
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 15,
        encoding: 'terrarium',
      });
    }
    try {
      map.setTerrain({ source: 'terrainDem', exaggeration: 1.3 });
    } catch {
      // Ignore if terrain shader unsupported
    }

    const style = map.getStyle();
    const vectorSourceId = Object.keys(style.sources || {}).find(
      (k) => (style.sources[k] as { type?: string })?.type === 'vector'
    );
    if (vectorSourceId && !map.getLayer('lighthouse-3d-buildings')) {
      const labelLayerId = style.layers?.find(
        (l) => l.type === 'symbol' && (l.layout as Record<string, unknown> | undefined)?.['text-field']
      )?.id;
      try {
        map.addLayer(
          {
            id: 'lighthouse-3d-buildings',
            source: vectorSourceId,
            'source-layer': 'building',
            type: 'fill-extrusion',
            minzoom: 13.5,
            paint: {
              'fill-extrusion-color': '#94a3b8',
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 12],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.78,
            },
          },
          labelLayerId
        );
      } catch {
        // Ignore cleanly
      }
    }
  }

  // Sun-vector lighting for 3D buildings & terrain relief
  try {
    const c = map.getCenter();
    const sunElevDeg = computeSolarElevationDeg(c.lat, c.lng, sun);
    const dLng = ((sun.lng - c.lng + 540) % 360) - 180;
    const azDeg = (Math.atan2(Math.sin((dLng * Math.PI) / 180), Math.cos((sun.lat * Math.PI) / 180) * 0.6 + 0.01) * 180) / Math.PI;
    const polarDeg = Math.max(8, Math.min(88, 90 - Math.max(0, sunElevDeg)));
    map.setLight({
      anchor: 'map',
      color: sunElevDeg > -2 ? '#fff7e6' : '#a5b4fc',
      intensity: sunElevDeg > 0 ? 0.65 : 0.25,
      position: [1.45, ((azDeg % 360) + 360) % 360, polarDeg],
    });
  } catch {
    // Ignore if light update unsupported
  }

  // 1. Multi-ring Solar Terminator & Shaded Night Hemisphere Overlay
  const terminatorGeo = buildTerminatorBandsGeoJSON(sun);
  const existingTerminator = map.getSource('earth-terminator') as maplibregl.GeoJSONSource | undefined;
  if (existingTerminator) {
    existingTerminator.setData(terminatorGeo);
  } else {
    map.addSource('earth-terminator', {
      type: 'geojson',
      data: terminatorGeo,
    });

    map.addLayer({
      id: 'earth-terminator-golden',
      type: 'fill',
      source: 'earth-terminator',
      filter: ['==', ['get', 'band'], 'golden_hour'],
      paint: { 'fill-color': '#fb923c', 'fill-opacity': 0.08, 'fill-antialias': true },
    });

    map.addLayer({
      id: 'earth-terminator-civil',
      type: 'fill',
      source: 'earth-terminator',
      filter: ['==', ['get', 'band'], 'civil_twilight'],
      paint: { 'fill-color': '#040814', 'fill-opacity': 0.36, 'fill-antialias': true },
    });

    map.addLayer({
      id: 'earth-terminator-nautical',
      type: 'fill',
      source: 'earth-terminator',
      filter: ['==', ['get', 'band'], 'nautical_twilight'],
      paint: { 'fill-color': '#020510', 'fill-opacity': 0.44, 'fill-antialias': true },
    });

    map.addLayer({
      id: 'earth-terminator-night',
      type: 'fill',
      source: 'earth-terminator',
      filter: ['==', ['get', 'band'], 'astronomical_night'],
      paint: { 'fill-color': '#010309', 'fill-opacity': 0.54, 'fill-antialias': true },
    });
  }

  // 2. Strict Night-Side Filter Mask (solar zenith >= 90.4 deg — NEVER on sunlit side)
  const nightMask = buildSolarNightMultiPolygon(sun, 90.4);
  const nightWithinExpr: maplibregl.FilterSpecification = ['within', nightMask as GeoJSON.GeoJSON];

  // Orbital Night Road Corridors Source
  if (!map.getSource('night-corridors')) {
    map.addSource('night-corridors', {
      type: 'geojson',
      data: WORLD_NIGHT_CORRIDORS_GEOJSON,
    });
  }
  if (!map.getLayer('night-corridors-halo')) {
    map.addLayer({
      id: 'night-corridors-halo',
      type: 'line',
      source: 'night-corridors',
      filter: nightWithinExpr,
      maxzoom: 8.5,
      paint: {
        'line-color': '#f97316',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 2.2, 5, 4.0, 8, 5.5],
        'line-blur': 2.6,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.24, 5.5, 0.22, 8.5, 0],
      },
    });
  }
  if (!map.getLayer('night-corridors-core')) {
    map.addLayer({
      id: 'night-corridors-core',
      type: 'line',
      source: 'night-corridors',
      filter: nightWithinExpr,
      maxzoom: 8.5,
      paint: {
        'line-color': '#fde047',
        'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.65, 5, 1.15, 8, 1.5],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.34, 5.5, 0.28, 8.5, 0],
      },
    });
  }

  // OpenFreeMap Vector Roads, Urban Districts & City Centers — strictly masked inside `['within', nightMask]`
  if (!map.getSource('openmaptiles-night')) {
    map.addSource('openmaptiles-night', {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
    });
  }

  if (!map.getLayer('night-urban-glow')) {
    map.addLayer({
      id: 'night-urban-glow',
      type: 'fill',
      source: 'openmaptiles-night',
      'source-layer': 'landuse',
      minzoom: 5.5,
      filter: [
        'all',
        ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial', 'suburb']]],
        nightWithinExpr,
      ],
      paint: {
        'fill-color': '#f59e0b',
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5.5, 0.09, 10, 0.16, 15, 0.12],
      },
    });
  }

  if (!map.getLayer('night-roads-halo')) {
    map.addLayer({
      id: 'night-roads-halo',
      type: 'line',
      source: 'openmaptiles-night',
      'source-layer': 'transportation',
      minzoom: 4,
      filter: [
        'all',
        ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
        nightWithinExpr,
      ],
      paint: {
        'line-color': '#ea580c',
        'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1.8, 9, 4.2, 14, 7.5],
        'line-blur': 2.5,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.22, 9, 0.3, 14, 0.34],
      },
    });
  }

  if (!map.getLayer('night-roads-core')) {
    map.addLayer({
      id: 'night-roads-core',
      type: 'line',
      source: 'openmaptiles-night',
      'source-layer': 'transportation',
      minzoom: 4.5,
      filter: [
        'all',
        ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']]],
        nightWithinExpr,
      ],
      paint: {
        'line-color': '#fcd34d',
        'line-width': ['interpolate', ['linear'], ['zoom'], 4.5, 0.5, 9, 1.1, 14, 2.1],
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 4.5, 0.28, 9, 0.4, 14, 0.46],
      },
    });
  }

  if (!map.getLayer('night-places-glow')) {
    map.addLayer({
      id: 'night-places-glow',
      type: 'circle',
      source: 'openmaptiles-night',
      'source-layer': 'place',
      minzoom: 4,
      filter: [
        'all',
        ['in', ['get', 'class'], ['literal', ['city', 'town']]],
        nightWithinExpr,
      ],
      paint: {
        'circle-color': '#f59e0b',
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 3.5, 8, 9.0, 12, 16.0],
        'circle-blur': 0.9,
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 4, 0.22, 9, 0.24, 13, 0.14],
      },
    });
  }

  // Orbital Night City Clusters Source (subtle orange/yellow glow on shaded side at global orbital scales)
  if (!map.getSource('night-cities')) {
    map.addSource('night-cities', {
      type: 'geojson',
      data: WORLD_NIGHT_CITIES_GEOJSON,
    });
  }

  if (!map.getLayer('night-cities-outer')) {
    map.addLayer({
      id: 'night-cities-outer',
      type: 'circle',
      source: 'night-cities',
      filter: nightWithinExpr,
      maxzoom: 11,
      paint: {
        'circle-color': '#ea580c',
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1,
          ['*', ['coalesce', ['get', 'intensity'], 0.8], 7.5],
          6,
          ['*', ['coalesce', ['get', 'intensity'], 0.8], 16],
          11,
          24,
        ],
        'circle-blur': 0.95,
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.28, 7, 0.24, 11, 0.04],
      },
    });
  }

  if (!map.getLayer('night-cities-core')) {
    map.addLayer({
      id: 'night-cities-core',
      type: 'circle',
      source: 'night-cities',
      filter: nightWithinExpr,
      maxzoom: 11,
      paint: {
        'circle-color': '#fde047',
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1,
          ['*', ['coalesce', ['get', 'intensity'], 0.8], 2.4],
          6,
          ['*', ['coalesce', ['get', 'intensity'], 0.8], 4.8],
          11,
          7,
        ],
        'circle-blur': 0.5,
        'circle-opacity': ['interpolate', ['linear'], ['zoom'], 1, 0.52, 7, 0.42, 11, 0.05],
      },
    });
  }

  // Refresh dynamic night filters whenever attach runs or time shifts
  updateSolarFiltersOnMap(map, sun);
}

function updateSolarFiltersOnMap(map: maplibregl.Map, sun: SubSolarPoint) {
  const terminatorGeo = buildTerminatorBandsGeoJSON(sun);
  const src = map.getSource('earth-terminator') as maplibregl.GeoJSONSource | undefined;
  if (src) {
    src.setData(terminatorGeo);
  }

  const nightMask = buildSolarNightMultiPolygon(sun, 90.4);
  const nightWithinExpr: maplibregl.FilterSpecification = ['within', nightMask as GeoJSON.GeoJSON];

  for (const id of NIGHT_FILTER_LAYER_IDS) {
    if (!map.getLayer(id)) continue;
    try {
      if (id === 'night-urban-glow') {
        map.setFilter(id, [
          'all',
          ['in', ['get', 'class'], ['literal', ['residential', 'commercial', 'industrial', 'suburb']]],
          nightWithinExpr,
        ]);
      } else if (id === 'night-roads-halo') {
        map.setFilter(id, [
          'all',
          ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary']]],
          nightWithinExpr,
        ]);
      } else if (id === 'night-roads-core') {
        map.setFilter(id, [
          'all',
          ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']]],
          nightWithinExpr,
        ]);
      } else if (id === 'night-places-glow') {
        map.setFilter(id, [
          'all',
          ['in', ['get', 'class'], ['literal', ['city', 'town']]],
          nightWithinExpr,
        ]);
      } else {
        map.setFilter(id, nightWithinExpr);
      }
    } catch {
      // Layer style update race safe ignore
    }
  }
}

/** Interactive 360-degree equirectangular panorama sphere rendered in WebGL via Three.js */
function Panorama360Canvas({
  frame,
  onFallbackImg,
}: {
  frame: PanoramaxFrame;
  onFallbackImg: () => void;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [headingDeg, setHeadingDeg] = useState<number>(frame.azimuthDeg ?? 0);
  const [fovDeg, setFovDeg] = useState<number>(72);
  const [textureReady, setTextureReady] = useState<boolean>(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    setTextureReady(false);

    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(72, width / height, 0.1, 200);
    camera.position.set(0, 0, 0);

    const sphereGeo = new THREE.SphereGeometry(50, 64, 40);
    sphereGeo.scale(-1, 1, 1);

    const texLoader = new THREE.TextureLoader();
    texLoader.setCrossOrigin('anonymous');
    let sphereTex: THREE.Texture | null = null;
    const sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
    scene.add(sphereMesh);

    texLoader.load(
      frame.url,
      (tex) => {
        if (disposed) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        sphereTex = tex;
        sphereMat.map = tex;
        sphereMat.needsUpdate = true;
        setTextureReady(true);
      },
      undefined,
      () => {
        if (!disposed) {
          onFallbackImg();
        }
      }
    );

    let lon = frame.azimuthDeg ?? 0;
    let lat = 0;
    let fov = 72;
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let startLon = 0;
    let startLat = 0;
    const target = new THREE.Vector3();

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      startLon = lon;
      startLat = lat;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      lon = startLon + (startX - e.clientX) * 0.16;
      lat = Math.max(-85, Math.min(85, startLat + (e.clientY - startY) * 0.14));
      setHeadingDeg(((Math.round(lon) % 360) + 360) % 360);
    };

    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      fov = Math.max(30, Math.min(95, fov + e.deltaY * 0.04));
      camera.fov = fov;
      camera.updateProjectionMatrix();
      setFovDeg(Math.round(fov));
    };

    const onResize = () => {
      if (!host) return;
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const dom = renderer.domElement;
    dom.style.touchAction = 'none';
    dom.style.cursor = 'grab';
    dom.addEventListener('pointerdown', onPointerDown);
    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('pointercancel', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', onResize);

    let rafId = 0;
    const renderLoop = () => {
      if (disposed) return;
      const phi = THREE.MathUtils.degToRad(90 - lat);
      const theta = THREE.MathUtils.degToRad(lon);
      target.set(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi),
        Math.sin(phi) * Math.sin(theta)
      );
      camera.lookAt(target);
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(renderLoop);
    };
    renderLoop();

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      dom.removeEventListener('pointerdown', onPointerDown);
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('pointercancel', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
      sphereGeo.dispose();
      sphereMat.dispose();
      sphereTex?.dispose();
      renderer.dispose();
      if (dom.parentNode === host) host.removeChild(dom);
    };
  }, [frame.id, frame.url, frame.azimuthDeg, onFallbackImg]);

  return (
    <div className="relative w-full h-full">
      <div ref={hostRef} className="w-full h-full" />
      {!textureReady && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 pointer-events-none">
          <span className="text-xs font-mono text-sky-300 animate-pulse">Streaming 360° street sphere...</span>
        </div>
      )}
      <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/75 border border-white/10 text-[11px] font-mono text-slate-200 pointer-events-none">
        HDG {headingDeg}° · FOV {fovDeg}°
      </div>
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-lg bg-black/70 border border-white/10 text-[11px] text-slate-300 pointer-events-none whitespace-nowrap">
        Drag to look 360° · Scroll to zoom
      </div>
    </div>
  );
}

export default function EarthStreetViewer({
  onBackToSpace,
  initialLat,
  initialLng,
  simTimeYears,
  dissolveProgress = 1,
  interactive = true,
}: EarthStreetViewerProps) {
  const simUtcDate = useMemo(
    () => (simTimeYears !== undefined ? simYearsToUtcDate(simTimeYears) : new Date()),
    [simTimeYears]
  );
  const subSolar = useMemo(() => computeSubSolarPoint(simUtcDate), [simUtcDate]);
  const subSolarRef = useRef<SubSolarPoint>(subSolar);
  subSolarRef.current = subSolar;

  // Center initial camera cleanly across the sunlit terminator limb so both day & glowing night cities can be admired immediately
  const initialCenter = useMemo(() => {
    const terminatorLng = ((subSolar.lng + 55 + 540) % 360) - 180;
    return {
      lat: initialLat ?? Math.max(-25, Math.min(35, subSolar.lat * 0.6 + 18)),
      lng: initialLng ?? Number(terminatorLng.toFixed(2)),
    };
    // Intentionally evaluated only once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const panoMarkersRef = useRef<maplibregl.Marker[]>([]);
  const mountedAtRef = useRef<number>(performance.now());
  const orbitReturnLockRef = useRef<boolean>(false);
  const interactiveRef = useRef<boolean>(interactive);
  interactiveRef.current = interactive;

  const cameraViewRef = useRef<{ lat: number; lng: number; bearing: number; pitch: number }>({
    lat: initialCenter.lat,
    lng: initialCenter.lng,
    bearing: 0,
    pitch: 10,
  });

  const [mapMode, setMapMode] = useState<EarthMapMode>('satellite');
  const mapModeRef = useRef<EarthMapMode>('satellite');
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number; zoom: number }>({
    lat: initialCenter.lat,
    lng: initialCenter.lng,
    zoom: 1.65,
  });
  const [panoramaxPhotos, setPanoramaxPhotos] = useState<PanoramaxFrame[]>([]);
  const [activePanoIdx, setActivePanoIdx] = useState<number | null>(null);
  const [panoFlatFallback, setPanoFlatFallback] = useState<boolean>(false);
  const [loadingPanos, setLoadingPanos] = useState(false);

  const fetchPanoramax = useCallback(async (lat: number, lng: number) => {
    setLoadingPanos(true);
    try {
      const res = await fetch(
        `https://api.panoramax.xyz/api/search?place_position=${lng.toFixed(5)},${lat.toFixed(5)}&place_distance=0-1200&limit=12`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (!res.ok) return;
      const data = await res.json();
      const features = data.features || [];
      const photos: PanoramaxFrame[] = features
        .map((f: any) => {
          const coords = f.geometry?.coordinates || [lng, lat];
          const assets = f.assets || {};
          const thumbUrl = assets.thumb?.href || assets.sd?.href || '';
          const hdUrl = assets.hd?.href || assets.sd?.href || thumbUrl;
          return {
            id: String(f.id || `${coords[0]}-${coords[1]}`),
            url: hdUrl,
            thumbUrl: thumbUrl || hdUrl,
            lat: Number(coords[1]),
            lng: Number(coords[0]),
            azimuthDeg: typeof f.properties?.['view:azimuth'] === 'number' ? f.properties['view:azimuth'] : undefined,
            title:
              f.properties?.exif?.['Exif.Image.Model'] ||
              f.properties?.datetime?.slice(0, 10) ||
              'Panoramax 360° Frame',
          };
        })
        .filter((p: PanoramaxFrame) => Boolean(p.url));

      setPanoramaxPhotos(photos);

      const map = mapRef.current;
      panoMarkersRef.current.forEach((m) => m.remove());
      panoMarkersRef.current = [];
      if (map) {
        photos.forEach((p, idx) => {
          const el = document.createElement('button');
          el.type = 'button';
          el.title = `Open 360° Street View (${p.title})`;
          el.className =
            'w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-white shadow-md hover:scale-125 transition-transform cursor-pointer';
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            setPanoFlatFallback(false);
            setActivePanoIdx(idx);
          });
          const marker = new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map);
          panoMarkersRef.current.push(marker);
        });
      }
    } catch {
      // Keep existing frames on transient network error
    } finally {
      setLoadingPanos(false);
    }
  }, []);

  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;

    const map = new maplibregl.Map({
      container,
      style: buildStyleForMode('satellite'),
      center: [initialCenter.lng, initialCenter.lat],
      zoom: 1.55,
      pitch: 10,
      bearing: 0,
      maxPitch: 82,
      canvasContextAttributes: {
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      },
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

    const syncCameraTelemetry = () => {
      const c = map.getCenter();
      cameraViewRef.current = {
        lat: c.lat,
        lng: c.lng,
        bearing: map.getBearing(),
        pitch: map.getPitch(),
      };
    };

    map.on('move', syncCameraTelemetry);

    map.on('style.load', () => {
      attachSolarDayNightAndGlow(map, mapModeRef.current, subSolarRef.current);
      syncCameraTelemetry();
    });

    map.on('load', () => {
      mapRef.current = map;
      syncCameraTelemetry();
      if (interactiveRef.current) {
        map.flyTo({
          center: [initialCenter.lng, initialCenter.lat],
          zoom: 2.35,
          pitch: 18,
          duration: 1300,
        });
      }
    });

    map.on('moveend', () => {
      const c = map.getCenter();
      const z = map.getZoom();
      setCursorCoords({ lat: c.lat, lng: c.lng, zoom: z });
      if (interactiveRef.current && z >= 10.5) {
        void fetchPanoramax(c.lat, c.lng);
      }
    });

    map.on('click', (e) => {
      if (!interactiveRef.current) return;
      const z = map.getZoom();
      if (z < 9) {
        map.flyTo({ center: [e.lngLat.lng, e.lngLat.lat], zoom: Math.max(z + 3.2, 11.5), pitch: 52, duration: 1500 });
      } else {
        void fetchPanoramax(e.lngLat.lat, e.lngLat.lng);
      }
    });

    const onWheelReturn = (e: WheelEvent) => {
      if (!interactiveRef.current) return;
      if (orbitReturnLockRef.current) return;
      if (performance.now() - mountedAtRef.current < 1600) return;
      if (e.deltaY > 0 && map.getZoom() <= 1.32) {
        orbitReturnLockRef.current = true;
        onBackToSpace();
      }
    };
    container.addEventListener('wheel', onWheelReturn, { passive: true });

    return () => {
      container.removeEventListener('wheel', onWheelReturn);
      panoMarkersRef.current.forEach((m) => m.remove());
      panoMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-sync solar terminator & night-side glow smoothly when simulation UTC changes (throttled cleanly)
  const lastSolarUpdateRef = useRef<number>(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const now = performance.now();
    if (now - lastSolarUpdateRef.current < 320) return;
    lastSolarUpdateRef.current = now;
    updateSolarFiltersOnMap(map, subSolar);
  }, [subSolar]);

  // Reset orbit lock when re-entering interactive state from dissolve
  useEffect(() => {
    if (interactive) {
      orbitReturnLockRef.current = false;
      mountedAtRef.current = performance.now();
    }
  }, [interactive]);

  const handleFlyTo = (lat: number, lng: number, zoom = 15.5, pitch = 60, name?: string) => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center: [lng, lat], zoom, pitch, bearing: -14, duration: 2200, essential: true });
    if (name) setSelectedLocation(name);
    void fetchPanoramax(lat, lng);
  };

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(searchQuery)}&limit=1`, {
        signal: AbortSignal.timeout(6000),
      });
      const data = await res.json();
      const feature = data.features?.[0];
      if (feature?.geometry?.coordinates) {
        const [lng, lat] = feature.geometry.coordinates;
        handleFlyTo(
          Number(lat),
          Number(lng),
          15.5,
          58,
          feature.properties?.name || feature.properties?.city || searchQuery
        );
      }
    } catch {
      // Ignore network blip
    } finally {
      setSearching(false);
    }
  };

  const handleSwitchMode = (mode: EarthMapMode) => {
    const map = mapRef.current;
    if (!map || mode === mapMode) return;
    setMapMode(mode);
    mapModeRef.current = mode;
    map.once('style.load', () => {
      attachSolarDayNightAndGlow(map, mode, subSolarRef.current);
    });
    map.setStyle(buildStyleForMode(mode));
  };

  const activePhoto = activePanoIdx !== null ? panoramaxPhotos[activePanoIdx] || null : null;
  const cursorSolarElev = computeSolarElevationDeg(cursorCoords.lat, cursorCoords.lng, subSolar);
  const isCenterShaded = cursorSolarElev < -0.5;
  const utcTimeStr = simUtcDate.toISOString().slice(11, 16) + ' UTC';
  const effectiveOpacity = interactive ? 1 : Math.max(0, Math.min(1, dissolveProgress));

  return (
    <div
      className={`absolute inset-0 z-40 flex flex-col bg-black text-white overflow-hidden transition-opacity duration-150 ${
        interactive ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      style={{ opacity: effectiveOpacity }}
    >
      {/* Top Space-to-Ground Navigation Header */}
      <header
        className={`h-14 px-3 sm:px-5 bg-[#030303]/88 backdrop-blur-xl border-b border-white/10 flex items-center justify-between gap-2.5 shrink-0 z-20 transition-opacity duration-300 ${
          interactive ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onBackToSpace}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11.5px] font-mono uppercase tracking-wider transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-sky-300" />
            <span>Back to Space</span>
          </button>
          <div className="hidden lg:flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-medium tracking-wide text-slate-200">
              Earth 3D Globe · Live Daylight &amp; Street View
            </span>
          </div>
        </div>

        {/* Live Photon Geocoder Search */}
        <form onSubmit={handleSearchSubmit} className="flex-1 max-w-md flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Fly to any city, peak, landmark, or address..."
              className="w-full bg-white/[0.06] border border-white/15 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-sky-300"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-[11px] font-medium text-sky-200 cursor-pointer shrink-0"
          >
            {searching ? '...' : 'Go'}
          </button>
        </form>

        {/* Map Layer Mode Switcher */}
        <div className="hidden md:flex items-center gap-1 bg-white/[0.04] border border-white/10 rounded-lg p-0.5 shrink-0">
          {MAP_MODES.map((m) => {
            const Icon = m.icon;
            const active = mapMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => handleSwitchMode(m.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] rounded-md transition-colors cursor-pointer ${
                  active ? 'bg-white/18 text-white font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main 3D Globe & Pitch-Black Starry Space Viewport */}
      <div className="relative flex-1 w-full h-full bg-black">
        <StarrySpaceCanvas sunEcef={subSolar.ecef} cameraViewRef={cameraViewRef} />
        <div ref={mapContainerRef} className="absolute inset-0 w-full h-full z-10" />

        {/* Mobile Mode Switcher */}
        {interactive && (
          <div className="md:hidden absolute top-3 right-14 z-20 flex items-center gap-1 bg-[#030303]/85 backdrop-blur-md border border-white/10 rounded-lg p-0.5">
            {MAP_MODES.map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSwitchMode(m.id)}
                  className={`p-1.5 rounded ${mapMode === m.id ? 'bg-white/20 text-white' : 'text-slate-400'}`}
                  title={m.label}
                >
                  <Icon className="w-3.5 h-3.5" />
                </button>
              );
            })}
          </div>
        )}

        {/* Preset Locations Bar */}
        {interactive && (
          <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-6rem)] pointer-events-auto">
            {PRESET_LOCATIONS.map((loc) => {
              const active = selectedLocation === loc.name;
              return (
                <button
                  key={loc.name}
                  type="button"
                  onClick={() => handleFlyTo(loc.lat, loc.lng, loc.zoom, loc.pitch, loc.name)}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium backdrop-blur-md border transition-all cursor-pointer ${
                    active
                      ? 'bg-sky-500/25 border-sky-400 text-white'
                      : 'bg-[#030303]/80 border-white/15 text-slate-300 hover:bg-white/12 hover:text-white'
                  }`}
                >
                  <MapPin className="w-3 h-3 text-emerald-300" />
                  <span>{loc.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Live Coordinates + Solar Hemisphere Pill */}
        {interactive && (
          <div className="absolute bottom-4 left-3 z-20 pointer-events-none flex flex-col gap-1.5">
            <div className="px-2.5 py-1.5 rounded-lg bg-[#030303]/85 backdrop-blur-md border border-white/10 text-[10.5px] font-mono text-slate-300 flex items-center gap-2.5 flex-wrap">
              <span>
                {cursorCoords.lat.toFixed(2)}°, {cursorCoords.lng.toFixed(2)}°
              </span>
              <span className="text-white/20">|</span>
              <span className="flex items-center gap-1">
                {isCenterShaded ? (
                  <Moon className="w-3 h-3 text-amber-300" />
                ) : (
                  <Sun className="w-3 h-3 text-amber-200" />
                )}
                <span>{isCenterShaded ? 'Night Side' : 'Daylight'}</span>
                <span className="text-slate-500">({utcTimeStr})</span>
              </span>
              {cursorCoords.zoom <= 2.4 && (
                <>
                  <span className="text-white/20">|</span>
                  <span className="text-sky-300">Scroll out past 200,000 km for space</span>
                </>
              )}
            </div>
          </div>
        )}

        {/* Street View Panoramax Floating Dock */}
        {interactive && panoramaxPhotos.length > 0 && (
          <div className="absolute bottom-4 right-3 left-3 sm:left-auto sm:w-[460px] z-20 pointer-events-auto">
            <div className="bg-[#030303]/92 backdrop-blur-xl border border-white/15 rounded-xl p-2.5 space-y-2 shadow-2xl">
              <div className="flex items-center justify-between text-[11px] text-slate-300 px-0.5">
                <div className="flex items-center gap-1.5 font-mono">
                  <Navigation className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Street View 360° ({panoramaxPhotos.length} nearby)</span>
                </div>
                {loadingPanos && <span className="text-[10px] text-sky-300 animate-pulse">Scanning...</span>}
              </div>
              <div className="flex items-center gap-2 overflow-x-auto obs-scroll pb-0.5">
                {panoramaxPhotos.map((pano, idx) => (
                  <button
                    key={pano.id}
                    type="button"
                    onClick={() => {
                      setPanoFlatFallback(false);
                      setActivePanoIdx(idx);
                    }}
                    className="shrink-0 w-28 h-16 rounded-lg overflow-hidden border border-white/20 hover:border-sky-300 transition-all cursor-pointer group relative bg-black"
                  >
                    <img
                      src={pano.thumbUrl}
                      alt={pano.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-black/70 px-1.5 py-0.5 text-[9px] text-slate-200 truncate">
                      {pano.title}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Interactive 360° Street View Player Modal */}
        {interactive && activePhoto && activePanoIdx !== null && (
          <div className="absolute inset-0 z-50 bg-black/95 flex flex-col items-center justify-center p-3 sm:p-5">
            <div className="w-full max-w-5xl flex items-center justify-between mb-2.5 px-1">
              <div className="flex items-center gap-2 text-xs sm:text-sm text-white">
                <Compass className="w-4 h-4 text-emerald-400" />
                <span className="font-medium">{activePhoto.title}</span>
                <span className="text-xs font-mono text-slate-400">
                  ({activePhoto.lat.toFixed(5)}, {activePhoto.lng.toFixed(5)})
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPanoFlatFallback(false);
                    setActivePanoIdx((activePanoIdx - 1 + panoramaxPhotos.length) % panoramaxPhotos.length);
                  }}
                  aria-label="Previous street frame"
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="text-[11px] font-mono text-slate-400 px-1">
                  {activePanoIdx + 1}/{panoramaxPhotos.length}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPanoFlatFallback(false);
                    setActivePanoIdx((activePanoIdx + 1) % panoramaxPhotos.length);
                  }}
                  aria-label="Next street frame"
                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanoIdx(null)}
                  aria-label="Close Street View"
                  className="ml-2 p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="w-full max-w-5xl h-[78vh] rounded-xl overflow-hidden border border-white/15 bg-black relative flex items-center justify-center">
              {!panoFlatFallback ? (
                <Panorama360Canvas
                  frame={activePhoto}
                  onFallbackImg={() => setPanoFlatFallback(true)}
                />
              ) : (
                <img
                  src={activePhoto.url}
                  alt={activePhoto.title}
                  className="w-full h-full object-contain"
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
