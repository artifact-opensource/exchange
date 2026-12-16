# Lighthouse — UX Design, Touch Controls & HUD Architecture

> **Module ownership**: `src/components/ObservatoryHud.tsx`, `src/components/BottomControlDock.tsx`, `src/components/WorkbenchDrawer.tsx`, `src/components/DocsWorkbenchPanel.tsx`, `src/components/KnowledgeMapView.tsx`, `src/components/StarTravelPanel.tsx`, `src/engine/UniverseEngine.ts`, `src/App.tsx`  
> **Primary Innovations**: Zero-occlusion obsidian observatory HUD in Montserrat Light + `IBM Plex Mono`, unified 3-tab drawer (**Dossier · Catalog · Docs**), Knowledge Map visualizations, Relativistic Star Travel planner with smooth parabolic 3D flight, and unified Pointer Events multi-touch gestures.

---

## 1. Zero-Occlusion Observatory Layout

Lighthouse keeps the central WebGL2 cosmic viewport completely unobstructed across desktop, tablet, and phone screens:

1. **Minimal Top Floating Strip (`ObservatoryHud.tsx`)**:
   - **Left**: Whisper-clean **Lighthouse** wordmark paired with unboxed middle-dot telemetry (`Target · Scale · Epoch`).
   - **Right**: Three crisp tabs (**Dossier · Catalog · Docs**) toggling the docked workbench panel.
2. **Whisper-Thin Bottom Control Dock (`BottomControlDock.tsx`)**:
   - Focused body selector, **Logarithmic Cosmic Scale Scrubber** (`10^-9.6 ly` → `10^11.2 ly`), quiet scale jump links (**Sol · Stars · Galaxy · Web**), time controls (`Play/Pause`, `0×`–`10 yr/s`), **Tour** toggle, and a tucked **Simulation & Overlays** popover housing the Kepler 3D / N-Body Verlet integrator, 1PN General Relativity precession, Jupiter Mass Perturbation slider, and 3D Viewport Overlays (**Labels**, **Ecliptic Grid**, **Velocity Vectors**, **Similarity Links**).
   - **Zen Mode Collapse (`H`)**: Slides the bottom dock out of view cleanly for full-screen cosmic observation.
3. **Slide-Over Knowledge Drawer (`WorkbenchDrawer.tsx`)**:
   - Single unified tabbed drawer with collapsible accordions:
     - **Dossier**: Editorial title, real Knowledge Completeness %, explicit missing-data gap list, quick **Fly Camera Here** & **Plan Transit from Sol** triggers, collapsible **Encyclopedia & Sky Imagery** (NASA images + 4-band CDS Aladin HiPS cutouts + NOAA SWPC live solar weather), **Exhaustive Physical & Orbital Specs**, and explainable **Similar Celestial Bodies**.
     - **Catalog**: Compact 4-mode navigation (**Search** instant/RAG search with completeness scores, **Map** featuring `KnowledgeMapView`, **Travel** featuring `StarTravelPanel`, and **Feeds** housing the 11 Progressive Sky Harvesters and Autonomous Discovery loop).
     - **Docs**: Live documentation coverage dashboard, gap scanner, interactive Markdown viewer, auto-fill sync, and SemVer release bumper.

---

## 2. Touch Controls & Multi-Pointer Camera Ergonomics

`UniverseEngine.bindEvents()` implements a unified Pointer Events gesture recognizer with `touch-action: none` and `user-select: none` on the WebGL canvas:

| Gesture | Behavior |
| --- | --- |
| **1-Finger Drag / Mouse Drag** | Smooth 360° spherical orbit (`yaw`, `pitch` clamped to `±1.5 rad`); touch uses calibrated `0.0064 rad/px` sensitivity for comfortable single-thumb sweeps |
| **Release After Flick** | Exponentially damped kinetic fling inertia (`decay = exp(-5.2 * dt)`) giving physical momentum to orbital pans |
| **2-Finger Pinch** | Proportional logarithmic zoom (`scaleDelta = log10(nextDist / prevDist) * 2.15`) clamped against `getMinSafeLogD()` and `MAX_LOG_D`, paired with subtle midpoint orbit |
| **1-Finger Double-Tap** | Smoothly zooms in `1.4` orders of magnitude (`targetLogD = logD - 1.4`) |
| **2-Finger Quick Tap** | Smoothly zooms out `1.6` orders of magnitude (`targetLogD = logD + 1.6`) |
| **Mouse Wheel / Trackpad Scroll** | Precision logarithmic zoom (`deltaY * 0.00145`) |

---

## 3. WebGL & Mobile Performance Safeguards

- **Zero `backdrop-blur` over WebGL**: All HUD panels, drawers, and buttons use crisp high-contrast translucent `rgba` / solid dark slate surfaces (`bg-slate-950/92`) rather than CSS `backdrop-filter`, preventing GPU compositor stalls on software WebGL and mobile browsers.
- **Static Status Indicators**: Clean typography, icons, and subtle color accents without distracting animated pulsing dots.
- **44px Touch Targets**: All interactive buttons, tabs, sliders, and projected 3D labels maintain comfortable mobile hit zones with `touch-manipulation`.
- **Safe React Text Rendering**: All documentation Markdown, Wikipedia extracts, and RAG answers render through native React components—never raw HTML injection.

<!-- LIGHTHOUSE_AUTO_DOCS_UX_AND_TOUCH_CONTROLS_MD_START -->
## Auto-Synced Coverage Notes (2026-12-14)

- **src/components/DarkMatterWorkbenchPanel.tsx** (`undocumented_module`): Source module "src/components/DarkMatterWorkbenchPanel.tsx" is not referenced in any documentation file.
- **src/components/BottomControlDock.tsx** (`stale_doc`): Source file "src/components/BottomControlDock.tsx" changed since v1.0.1; verify or auto-sync docs/UX_AND_TOUCH_CONTROLS.md.
- **src/components/ObservatoryHud.tsx** (`stale_doc`): Source file "src/components/ObservatoryHud.tsx" changed since v1.0.1; verify or auto-sync docs/UX_AND_TOUCH_CONTROLS.md.
- **src/components/WorkbenchDrawer.tsx** (`stale_doc`): Source file "src/components/WorkbenchDrawer.tsx" changed since v1.0.1; verify or auto-sync docs/UX_AND_TOUCH_CONTROLS.md.
<!-- LIGHTHOUSE_AUTO_DOCS_UX_AND_TOUCH_CONTROLS_MD_END -->
