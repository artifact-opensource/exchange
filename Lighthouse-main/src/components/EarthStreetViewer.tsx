import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Navigation,
  Satellite,
  Search,
  X,
} from 'lucide-react';

interface EarthStreetViewerProps {
  onBackToSpace: () => void;
  initialLat?: number;
  initialLng?: number;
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
        paint: { 'background-color': '#02040a' },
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

function attachTerrainAnd3DBuildings(map: maplibregl.Map, mode: EarthMapMode) {
  try {
    map.setProjection({ type: 'globe' });
  } catch {
    // Fallback if style doesn't expose projection setter
  }

  try {
    map.setSky({
      'atmosphere-blend': 0.9,
      'sky-color': '#0b1936',
      'horizon-color': '#2f5c96',
      'fog-color': '#0d1a2d',
      'fog-ground-blend': 0.35,
    });
  } catch {
    // Non-fatal if sky unsupported in headless GL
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

    // Add 3D extruded buildings when OpenFreeMap vector source is available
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
        // Style source layer naming differs; ignore cleanly
      }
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
}: EarthStreetViewerProps) {
  // Align initial longitude smoothly with real UTC sunlit meridian if not explicitly overridden
  const utcNow = new Date();
  const utcHours = utcNow.getUTCHours() + utcNow.getUTCMinutes() / 60;
  const subSolarLng = Number((((12 - utcHours) * 15 + 540) % 360 - 180).toFixed(2));
  const startLat = initialLat ?? 26.0;
  const startLng = initialLng ?? subSolarLng;

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const panoMarkersRef = useRef<maplibregl.Marker[]>([]);
  const mountedAtRef = useRef<number>(performance.now());
  const orbitReturnLockRef = useRef<boolean>(false);

  const [mapMode, setMapMode] = useState<EarthMapMode>('topo');
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<string | null>(null);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number; zoom: number }>({
    lat: startLat,
    lng: startLng,
    zoom: 2.2,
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

      // Update clickable Panoramax pins directly on the MapLibre canvas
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
      style: buildStyleForMode('topo'),
      center: [startLng, startLat],
      zoom: 2.05,
      pitch: 12,
      bearing: 0,
      maxPitch: 82,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-right');

    map.on('style.load', () => {
      attachTerrainAnd3DBuildings(map, 'topo');
    });

    map.on('load', () => {
      mapRef.current = map;
      // Smooth orbital approach right after entering real Earth
      map.flyTo({
        center: [startLng, startLat],
        zoom: 3.1,
        pitch: 24,
        duration: 1400,
      });
    });

    map.on('moveend', () => {
      const c = map.getCenter();
      const z = map.getZoom();
      setCursorCoords({ lat: c.lat, lng: c.lng, zoom: z });
      if (z >= 10.5) {
        void fetchPanoramax(c.lat, c.lng);
      }
    });

    map.on('click', (e) => {
      const z = map.getZoom();
      if (z < 9) {
        map.flyTo({ center: [e.lngLat.lng, e.lngLat.lat], zoom: Math.max(z + 3.2, 11.5), pitch: 52, duration: 1500 });
      } else {
        void fetchPanoramax(e.lngLat.lat, e.lngLat.lng);
      }
    });

    const onWheelReturn = (e: WheelEvent) => {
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
    map.once('style.load', () => {
      attachTerrainAnd3DBuildings(map, mode);
    });
    map.setStyle(buildStyleForMode(mode));
  };

  const activePhoto = activePanoIdx !== null ? panoramaxPhotos[activePanoIdx] || null : null;

  return (
    <div className="absolute inset-0 z-50 flex flex-col bg-[#020409] text-white overflow-hidden">
      {/* Top Space-to-Ground Navigation Header */}
      <header className="h-14 px-3 sm:px-5 bg-[#030303]/92 backdrop-blur-xl border-b border-white/10 flex items-center justify-between gap-2.5 shrink-0 z-20">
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
              Earth 3D Globe · DEM Topography &amp; Street View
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

      {/* Main 3D Globe & Surface Viewport */}
      <div className="relative flex-1 w-full h-full">
        <div ref={mapContainerRef} className="absolute inset-0 w-full h-full z-0" />

        {/* Mobile Mode Switcher */}
        <div className="md:hidden absolute top-3 right-14 z-10 flex items-center gap-1 bg-[#030303]/85 backdrop-blur-md border border-white/10 rounded-lg p-0.5">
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

        {/* Preset Locations Bar */}
        <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5 max-w-[calc(100%-6rem)] pointer-events-auto">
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

        {/* Live Telemetry Coordinates + Street View Hint */}
        <div className="absolute bottom-4 left-3 z-10 pointer-events-none flex flex-col gap-1.5">
          <div className="px-2.5 py-1.5 rounded-lg bg-[#030303]/85 backdrop-blur-md border border-white/10 text-[10.5px] font-mono text-slate-300 flex items-center gap-2.5">
            <span>
              {cursorCoords.lat.toFixed(4)}°, {cursorCoords.lng.toFixed(4)}°
            </span>
            <span className="text-white/20">|</span>
            <span>z={cursorCoords.zoom.toFixed(1)}</span>
            {cursorCoords.zoom <= 2.4 && (
              <>
                <span className="text-white/20">|</span>
                <span className="text-sky-300">Scroll out to return to orbit</span>
              </>
            )}
          </div>
        </div>

        {/* Street View Panoramax Floating Dock */}
        {panoramaxPhotos.length > 0 && (
          <div className="absolute bottom-4 right-3 left-3 sm:left-auto sm:w-[460px] z-10 pointer-events-auto">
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
        {activePhoto && activePanoIdx !== null && (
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
