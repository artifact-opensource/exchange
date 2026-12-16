import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Compass, Orbit } from 'lucide-react';
import type { CatalogObject } from '../types/astronomy';

interface DarkMatterWorkbenchPanelProps {
  catalog: CatalogObject[];
  onFlyToObject: (id: string) => void;
}

type DarkMatterLabMode = 'blackhole' | 'rotation' | 'lensing' | 'helix';

interface LabSceneHandle {
  group: THREE.Group;
  update: (elapsed: number, params: LabParams) => void;
  dispose: () => void;
}

interface LabParams {
  massScale: number;
  spinOrScale: number;
  haloRatio: number;
  lensingEnabled: boolean;
  galacticSpeed: number;
}

const _colorHead = new THREE.Color();
const _colorTail = new THREE.Color();
const _colorWork = new THREE.Color();

function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererStr = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return false;
  }
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    const anyObj = obj as THREE.Mesh | THREE.Line | THREE.LineSegments;
    if (anyObj.geometry) {
      anyObj.geometry.dispose();
    }
    const mat = (anyObj as { material?: THREE.Material | THREE.Material[] }).material;
    if (Array.isArray(mat)) {
      mat.forEach((m) => m.dispose());
    } else if (mat) {
      mat.dispose();
    }
  });
}

/**
 * Helper: allocates a single batched THREE.LineSegments streak-arc mesh.
 * Each streak has `segsPerStreak` sub-segments whose positions & head-to-tail color fade
 * can be updated in zero-allocation loops every frame.
 */
function createStreakSegments(streakCount: number, segsPerStreak: number, opacity = 0.92) {
  const vertCount = streakCount * segsPerStreak * 2;
  const pos = new Float32Array(vertCount * 3);
  const col = new Float32Array(vertCount * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));

  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const mesh = new THREE.LineSegments(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, geo, pos, col };
}

/**
 * LAB 1: Schwarzschild Black Hole, Flamm's Paraboloid & Relativistic Accretion Light Streaks
 * Equations:
 *   r_s = 2GM / c²
 *   z(r) = -2 * sqrt(r_s * (r - r_s))
 *   ω(r) = sqrt(GM / r³)  (Doppler-beamed continuous orbital light streaks)
 */
function buildBlackHoleMetricScene(initialParams: LabParams): LabSceneHandle {
  const group = new THREE.Group();

  // 1. Flamm's Paraboloid Spacetime Embedding Lattice
  const radialSegs = 28;
  const angularSegs = 56;
  const rMin = 0.72;
  const rMax = 6.2;
  const vertCount = (radialSegs + 1) * (angularSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const colors = new Float32Array(vertCount * 3);
  const baseRadii = new Float32Array(vertCount);
  const baseAngles = new Float32Array(vertCount);
  const indices: number[] = [];

  for (let ir = 0; ir <= radialSegs; ir++) {
    const u = ir / radialSegs;
    const r = rMin + (rMax - rMin) * (u * u * 0.65 + u * 0.35);
    for (let ia = 0; ia <= angularSegs; ia++) {
      const idx = ir * (angularSegs + 1) + ia;
      const theta = (ia / angularSegs) * Math.PI * 2;
      baseRadii[idx] = r;
      baseAngles[idx] = theta;
      _colorHead.setHex(0x8b5cf6).lerp(_colorTail.setHex(0x38bdf8), Math.min(1, u * 1.15));
      colors[idx * 3] = _colorHead.r;
      colors[idx * 3 + 1] = _colorHead.g;
      colors[idx * 3 + 2] = _colorHead.b;
    }
  }
  for (let ir = 0; ir < radialSegs; ir++) {
    for (let ia = 0; ia < angularSegs; ia++) {
      const a = ir * (angularSegs + 1) + ia;
      const b = a + angularSegs + 1;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const fabricGeo = new THREE.BufferGeometry();
  fabricGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  fabricGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  fabricGeo.setIndex(indices);
  const fabricMesh = new THREE.Mesh(
    fabricGeo,
    new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true, transparent: true, opacity: 0.34 })
  );
  group.add(fabricMesh);

  // 2. Event Horizon Core + Fresnel Photon Sphere
  const horizonMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.68, 36, 36),
    new THREE.MeshBasicMaterial({ color: 0x000000 })
  );
  group.add(horizonMesh);

  const photonMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSpin: { value: initialParams.spinOrScale },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uSpin;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        float ndotv = clamp(dot(vNormal, vViewDir), 0.0, 1.0);
        float rim = pow(1.0 - ndotv, 3.8);
        float asym = 0.72 + 0.28 * sin(vNormal.x * 3.0 + uTime * (1.2 + uSpin));
        vec3 col = mix(vec3(0.22, 0.78, 1.0), vec3(1.0, 0.72, 0.32), rim);
        gl_FragColor = vec4(col * rim * 1.65 * asym, rim * 0.95);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const photonMesh = new THREE.Mesh(new THREE.SphereGeometry(0.92, 40, 40), photonMat);
  group.add(photonMesh);

  // 3. Relativistic Accretion Streaks of Light (220 curved orbital filaments)
  const streakCount = 220;
  const segs = 10;
  const diskStreaks = createStreakSegments(streakCount, segs, 0.94);
  group.add(diskStreaks.mesh);

  const stR = new Float32Array(streakCount);
  const stTheta0 = new Float32Array(streakCount);
  const stElev = new Float32Array(streakCount);
  const stArcLen = new Float32Array(streakCount);

  for (let i = 0; i < streakCount; i++) {
    const t = Math.pow(Math.random(), 1.35);
    stR[i] = 1.08 + t * 3.3;
    stTheta0[i] = Math.random() * Math.PI * 2;
    stElev[i] = (Math.random() - 0.5) * (0.05 + t * 0.12);
    stArcLen[i] = 0.28 + (1 - t) * 0.65 + Math.random() * 0.25;
  }

  // 4. Gravitationally Lensed Caustic Halo Streaks
  const lensedRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.08, 0.032, 16, 96),
    new THREE.MeshBasicMaterial({
      color: 0xf472b6,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  group.add(lensedRing);

  const lensedInner = new THREE.Mesh(
    new THREE.TorusGeometry(0.98, 0.018, 14, 96),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  lensedInner.rotation.y = Math.PI * 0.25;
  group.add(lensedInner);

  const update = (elapsed: number, params: LabParams) => {
    const posAttr = fabricGeo.attributes.position as THREE.BufferAttribute;
    const rs = 0.62 * params.massScale;
    const wellGain = 1.15 * params.spinOrScale + 0.6;

    for (let i = 0; i < vertCount; i++) {
      const r = baseRadii[i];
      const theta = baseAngles[i];
      const z = -wellGain * (1.75 * Math.sqrt(rs)) / Math.pow(r + 0.25, 0.72) - 0.18;
      const frameDrag = theta + elapsed * 0.08 * (rs / (r * r + 0.4));
      posAttr.setXYZ(i, r * Math.cos(frameDrag), z, r * Math.sin(frameDrag));
    }
    posAttr.needsUpdate = true;

    const horizonScale = 0.78 + 0.28 * params.massScale;
    horizonMesh.scale.setScalar(horizonScale);
    photonMesh.scale.setScalar(horizonScale * 1.12);
    photonMat.uniforms.uTime.value = elapsed;
    photonMat.uniforms.uSpin.value = params.spinOrScale;

    // Update curved relativistic light streaks
    const sPos = diskStreaks.pos;
    const sCol = diskStreaks.col;
    const speedFactor = (0.95 + params.spinOrScale * 0.9) * Math.sqrt(Math.max(0.25, params.massScale));

    for (let i = 0; i < streakCount; i++) {
      const baseR = stR[i] * (0.85 + 0.15 * params.massScale);
      const omega = speedFactor / Math.pow(Math.max(stR[i], 0.9), 1.5);
      const headTheta = stTheta0[i] + elapsed * omega;
      const yBase = stElev[i] - (0.14 * rs) / Math.max(baseR, 0.8);
      const heat = Math.max(0, Math.min(1, 1 - (stR[i] - 1.08) / 3.3));
      const doppler = Math.max(0.25, Math.min(1.25, 0.72 + 0.48 * -Math.sin(headTheta)));

      _colorHead.setHex(0xf97316).lerp(_colorTail.setHex(0xe0f2fe), heat);
      _colorHead.multiplyScalar(doppler);

      const dTheta = stArcLen[i] / segs;
      for (let s = 0; s < segs; s++) {
        const th0 = headTheta - s * dTheta;
        const th1 = headTheta - (s + 1) * dTheta;
        const fade0 = Math.pow(1 - s / segs, 1.5);
        const fade1 = Math.pow(1 - (s + 1) / segs, 1.5);

        const baseIdx = (i * segs + s) * 6;
        sPos[baseIdx] = baseR * Math.cos(th0);
        sPos[baseIdx + 1] = yBase;
        sPos[baseIdx + 2] = baseR * Math.sin(th0);
        sPos[baseIdx + 3] = baseR * Math.cos(th1);
        sPos[baseIdx + 4] = yBase;
        sPos[baseIdx + 5] = baseR * Math.sin(th1);

        sCol[baseIdx] = _colorHead.r * fade0;
        sCol[baseIdx + 1] = _colorHead.g * fade0;
        sCol[baseIdx + 2] = _colorHead.b * fade0;
        sCol[baseIdx + 3] = _colorHead.r * fade1;
        sCol[baseIdx + 4] = _colorHead.g * fade1;
        sCol[baseIdx + 5] = _colorHead.b * fade1;
      }
    }
    (diskStreaks.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (diskStreaks.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    lensedRing.visible = params.lensingEnabled;
    lensedInner.visible = params.lensingEnabled;
    lensedRing.scale.setScalar(horizonScale * 1.08);
    lensedInner.scale.setScalar(horizonScale * 1.05);
    lensedInner.rotation.z = elapsed * 0.22;
  };

  update(0, initialParams);

  return {
    group,
    update,
    dispose: () => disposeObjectTree(group),
  };
}

/**
 * LAB 2 (OVERHAULED): NFW Dark Matter Halo & Dual-Velocity Galactic Streamlines
 * Encapsulates WHY dark matter is inferred:
 *   - 160 bright cyan observed spiral light streaks whipping rapidly at outer radii via v_obs(r) = sqrt(G*(M_b + M_DM)/r)
 *   - 55 dim crimson baryonic-only Keplerian streaks lagging slowly at outer radii via v_Kepler(r) = sqrt(G*M_b/r)
 *   - Dynamic 3D Gravitational Potential Bowl Φ(r) & nested NFW density iso-shells ρ_NFW(r)
 *   - Anchored 3D rotation-curve axes & live v(r) curves floating cleanly above the galactic rim
 */
function buildRotationHaloScene(initialParams: LabParams): LabSceneHandle {
  const group = new THREE.Group();

  // 1. Dynamic 3D Gravitational Potential Well Φ(r) beneath the galaxy
  const radialSegs = 20;
  const angSegs = 44;
  const potVertCount = (radialSegs + 1) * (angSegs + 1);
  const potPos = new Float32Array(potVertCount * 3);
  const potCol = new Float32Array(potVertCount * 3);
  const potRadii = new Float32Array(potVertCount);
  const potAngles = new Float32Array(potVertCount);
  const potIdx: number[] = [];

  for (let ir = 0; ir <= radialSegs; ir++) {
    const r = 0.25 + (ir / radialSegs) * 4.9;
    for (let ia = 0; ia <= angSegs; ia++) {
      const idx = ir * (angSegs + 1) + ia;
      potRadii[idx] = r;
      potAngles[idx] = (ia / angSegs) * Math.PI * 2;
      _colorHead.setHex(0x6d28d9).lerp(_colorTail.setHex(0x1e293b), ir / radialSegs);
      potCol[idx * 3] = _colorHead.r;
      potCol[idx * 3 + 1] = _colorHead.g;
      potCol[idx * 3 + 2] = _colorHead.b;
    }
  }
  for (let ir = 0; ir < radialSegs; ir++) {
    for (let ia = 0; ia < angSegs; ia++) {
      const a = ir * (angSegs + 1) + ia;
      const b = a + angSegs + 1;
      potIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const potGeo = new THREE.BufferGeometry();
  potGeo.setAttribute('position', new THREE.BufferAttribute(potPos, 3));
  potGeo.setAttribute('color', new THREE.BufferAttribute(potCol, 3));
  potGeo.setIndex(potIdx);
  group.add(
    new THREE.Mesh(
      potGeo,
      new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true, transparent: true, opacity: 0.35 })
    )
  );

  // 2. Nested Volumetric NFW Halo Iso-Shells (translucent dark-matter halo envelope)
  const shellRadii = [1.8, 3.2, 4.9];
  const haloShells = shellRadii.map((rad, i) => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(rad, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0xa855f7,
        wireframe: true,
        transparent: true,
        opacity: 0.14 - i * 0.035,
      })
    );
    group.add(m);
    return m;
  });

  // 3. Observed Dark-Matter-Driven Spiral Light Streaks (160 cyan/white streaks)
  const obsCount = 160;
  const obsSegs = 10;
  const obsStreaks = createStreakSegments(obsCount, obsSegs, 0.96);
  group.add(obsStreaks.mesh);

  const obsR = new Float32Array(obsCount);
  const obsTheta0 = new Float32Array(obsCount);
  const obsY = new Float32Array(obsCount);
  for (let i = 0; i < obsCount; i++) {
    const r = 0.35 + Math.pow(Math.random(), 0.78) * 4.4;
    const arm = i % 2;
    obsR[i] = r;
    obsTheta0[i] = Math.log(1 + r * 2.1) * 2.4 + arm * Math.PI + (Math.random() - 0.5) * 0.55;
    obsY[i] = (Math.random() - 0.5) * (0.12 * Math.exp(-r * 0.45) + 0.03);
  }

  // 4. Baryonic-Only Keplerian Comparison Light Streaks (55 crimson streaks showing expected decay)
  const kepCount = 55;
  const kepSegs = 8;
  const kepStreaks = createStreakSegments(kepCount, kepSegs, 0.75);
  group.add(kepStreaks.mesh);

  const kepR = new Float32Array(kepCount);
  const kepTheta0 = new Float32Array(kepCount);
  for (let i = 0; i < kepCount; i++) {
    kepR[i] = 0.75 + (i / kepCount) * 3.95;
    kepTheta0[i] = Math.random() * Math.PI * 2;
  }

  // 5. Anchored 3D Rotation Curve Chart Frame (above disk)
  const axisGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 1.35, 0),
    new THREE.Vector3(4.9, 1.35, 0),
    new THREE.Vector3(0, 1.35, 0),
    new THREE.Vector3(0, 3.05, 0),
  ]);
  group.add(
    new THREE.LineSegments(
      axisGeo,
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25 })
    )
  );

  const curveSteps = 64;
  const keplerCurveGeo = new THREE.BufferGeometry();
  keplerCurveGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(curveSteps * 3), 3));
  group.add(
    new THREE.Line(
      keplerCurveGeo,
      new THREE.LineBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.9 })
    )
  );

  const obsCurveGeo = new THREE.BufferGeometry();
  obsCurveGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(curveSteps * 3), 3));
  group.add(
    new THREE.Line(
      obsCurveGeo,
      new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.98 })
    )
  );

  const computeV = (r: number, haloMult: number, rsParam: number) => {
    const xb = r / 0.8;
    const mBaryon = 1.0 - Math.exp(-xb) * (1 + xb);
    const x = r / Math.max(0.55, rsParam * 1.35);
    const mDm = (haloMult - 1.0) * 0.45 * (Math.log(1 + x) - x / (1 + x));
    const vKepler = Math.sqrt(mBaryon / Math.max(0.25, r));
    const vObs = Math.sqrt((mBaryon + mDm) / Math.max(0.25, r));
    return { vKepler, vObs, mDm };
  };

  const update = (elapsed: number, params: LabParams) => {
    // Update Potential Bowl Φ(r)
    const pAttr = potGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < potVertCount; i++) {
      const r = potRadii[i];
      const th = potAngles[i];
      const { mDm } = computeV(r, params.haloRatio, params.spinOrScale);
      const phi = -1.65 / (r + 0.55) - (0.14 * mDm) / (r + 0.8);
      pAttr.setXYZ(i, r * Math.cos(th), phi - 0.15, r * Math.sin(th));
    }
    pAttr.needsUpdate = true;

    // Update Observed Flat-Curve Spiral Light Streaks
    const oPos = obsStreaks.pos;
    const oCol = obsStreaks.col;
    for (let i = 0; i < obsCount; i++) {
      const r = obsR[i];
      const { vObs } = computeV(r, params.haloRatio, params.spinOrScale);
      const omega = (vObs / Math.max(0.35, r)) * 0.85;
      const headTheta = obsTheta0[i] + elapsed * omega;
      const arcLen = Math.min(0.85, 0.22 + vObs * 0.25);
      const dTheta = arcLen / obsSegs;

      _colorHead.setHex(0xfef08a).lerp(_colorTail.setHex(0x38bdf8), Math.min(1, r / 3.4));
      for (let s = 0; s < obsSegs; s++) {
        const th0 = headTheta - s * dTheta;
        const th1 = headTheta - (s + 1) * dTheta;
        const f0 = Math.pow(1 - s / obsSegs, 1.6);
        const f1 = Math.pow(1 - (s + 1) / obsSegs, 1.6);
        const base = (i * obsSegs + s) * 6;
        oPos[base] = r * Math.cos(th0);
        oPos[base + 1] = obsY[i];
        oPos[base + 2] = r * Math.sin(th0);
        oPos[base + 3] = r * Math.cos(th1);
        oPos[base + 4] = obsY[i];
        oPos[base + 5] = r * Math.sin(th1);

        oCol[base] = _colorHead.r * f0;
        oCol[base + 1] = _colorHead.g * f0;
        oCol[base + 2] = _colorHead.b * f0;
        oCol[base + 3] = _colorHead.r * f1;
        oCol[base + 4] = _colorHead.g * f1;
        oCol[base + 5] = _colorHead.b * f1;
      }
    }
    (obsStreaks.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (obsStreaks.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    // Update Keplerian Baryonic Decay Streaks (lag visibly behind outer rim)
    const kPos = kepStreaks.pos;
    const kCol = kepStreaks.col;
    _colorWork.setHex(0xf43f5e);
    for (let i = 0; i < kepCount; i++) {
      const r = kepR[i];
      const { vKepler } = computeV(r, params.haloRatio, params.spinOrScale);
      const omega = (vKepler / Math.max(0.35, r)) * 0.85;
      const headTheta = kepTheta0[i] + elapsed * omega;
      const arcLen = Math.min(0.65, 0.14 + vKepler * 0.22);
      const dTheta = arcLen / kepSegs;
      for (let s = 0; s < kepSegs; s++) {
        const th0 = headTheta - s * dTheta;
        const th1 = headTheta - (s + 1) * dTheta;
        const f0 = Math.pow(1 - s / kepSegs, 1.6);
        const f1 = Math.pow(1 - (s + 1) / kepSegs, 1.6);
        const base = (i * kepSegs + s) * 6;
        kPos[base] = r * Math.cos(th0);
        kPos[base + 1] = 0.24;
        kPos[base + 2] = r * Math.sin(th0);
        kPos[base + 3] = r * Math.cos(th1);
        kPos[base + 4] = 0.24;
        kPos[base + 5] = r * Math.sin(th1);

        kCol[base] = _colorWork.r * f0;
        kCol[base + 1] = _colorWork.g * f0;
        kCol[base + 2] = _colorWork.b * f0;
        kCol[base + 3] = _colorWork.r * f1;
        kCol[base + 4] = _colorWork.g * f1;
        kCol[base + 5] = _colorWork.b * f1;
      }
    }
    (kepStreaks.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (kepStreaks.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    // Update 3D Rotation Curve Chart Lines
    const kcAttr = keplerCurveGeo.attributes.position as THREE.BufferAttribute;
    const ocAttr = obsCurveGeo.attributes.position as THREE.BufferAttribute;
    for (let s = 0; s < curveSteps; s++) {
      const r = 0.2 + (s / (curveSteps - 1)) * 4.65;
      const { vKepler, vObs } = computeV(r, params.haloRatio, params.spinOrScale);
      kcAttr.setXYZ(s, r, 1.35 + vKepler * 1.15, 0);
      ocAttr.setXYZ(s, r, 1.35 + vObs * 1.15, 0);
    }
    kcAttr.needsUpdate = true;
    ocAttr.needsUpdate = true;

    haloShells.forEach((shell, idx) => {
      shell.rotation.y = elapsed * (0.04 - idx * 0.01);
      (shell.material as THREE.MeshBasicMaterial).opacity = Math.min(0.28, (0.04 + params.haloRatio * 0.014) * (1 - idx * 0.2));
    });
  };

  update(0, initialParams);

  return {
    group,
    update,
    dispose: () => disposeObjectTree(group),
  };
}

/**
 * LAB 3 (OVERHAULED): Negative-Space Mass Tomography & Ray-Bent Einstein Gravitational Lensing
 * Encapsulates Negative Space Mapping + Null-Geodesic Bending:
 *   - 48 curved light-streak wavefronts continuously surging from Source Plane -> Warped Lens Plane -> Einstein Caustic Ring
 *   - Concentric Negative-Space Potential Contour Rings revealing invisible mass between luminous baryonic nodes
 */
function buildNegativeSpaceLensingScene(initialParams: LabParams): LabSceneHandle {
  const group = new THREE.Group();

  // 1. Background Source Galaxy Plane (z = -4.6) & Observer Einstein Ring Caustic (z = +4.0)
  const sourceGalaxy = new THREE.Mesh(
    new THREE.TorusGeometry(0.52, 0.04, 12, 64),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
  );
  sourceGalaxy.position.z = -4.6;
  group.add(sourceGalaxy);

  const einsteinRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.5, 0.045, 16, 84),
    new THREE.MeshBasicMaterial({
      color: 0xf472b6,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  einsteinRing.position.z = 4.0;
  group.add(einsteinRing);

  // 2. Central Lens Plane (z = 0): Warped Negative-Space Gravitational Potential Contours
  const contourRadii = [0.6, 1.05, 1.55, 2.1, 2.75];
  const contourRings = contourRadii.map((r, idx) => {
    const m = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.014, 10, 72),
      new THREE.MeshBasicMaterial({
        color: idx < 2 ? 0xfbbf24 : 0xa855f7,
        transparent: true,
        opacity: idx < 2 ? 0.65 : 0.42 - idx * 0.05,
      })
    );
    group.add(m);
    return m;
  });

  // Luminous baryonic sub-clumps at lens center (subtracted out in tomography)
  const baryonicOffsets: Array<[number, number, number]> = [
    [0, 0, 0],
    [0.42, 0.28, 0.08],
    [-0.36, -0.24, -0.06],
  ];
  baryonicOffsets.forEach(([bx, by, bz], idx) => {
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(idx === 0 ? 0.18 : 0.1, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfde047 })
    );
    core.position.set(bx, by, bz);
    group.add(core);
  });

  // 3. Static faint geodesic guide rays + 48 animated photon Light Streaks surfing along curved Einstein paths
  const rayCount = 48;
  const guideSteps = 32;
  const rayMeta: Array<{ phi: number; impactB: number; geo: THREE.BufferGeometry }> = [];
  for (let i = 0; i < rayCount; i++) {
    const phi = (i / rayCount) * Math.PI * 2;
    const impactB = 0.78 + (i % 4) * 0.42;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(guideSteps * 3), 3));
    group.add(
      new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({
          color: i % 2 === 0 ? 0x38bdf8 : 0xa855f7,
          transparent: true,
          opacity: 0.22,
        })
      )
    );
    rayMeta.push({ phi, impactB, geo });
  }

  const streakSegs = 8;
  const photonStreaks = createStreakSegments(rayCount, streakSegs, 0.98);
  group.add(photonStreaks.mesh);

  const evalPath = (s: number, phi: number, impactB: number, dmPower: number, lensingOn: boolean, out: [number, number, number]) => {
    const z = -4.6 + s * 8.6;
    // Smooth analytical deflection curve: rays expand out to lens impact parameter b, then bend inward by α̂(b) = 4GM / (c²b)
    const alpha = lensingOn ? Math.min(2.15, (0.48 * dmPower) / Math.max(0.55, impactB)) : 0;
    const preLensR = 0.52 + (impactB - 0.52) * Math.min(1, s * 1.85);
    const postLensDrop = s > 0.53 ? (s - 0.53) * 2.12 * alpha : 0;
    const r = Math.max(0.18, preLensR - postLensDrop);
    out[0] = r * Math.cos(phi);
    out[1] = r * Math.sin(phi);
    out[2] = z;
  };

  const tmpPt: [number, number, number] = [0, 0, 0];

  const update = (elapsed: number, params: LabParams) => {
    const dmPower = params.haloRatio * 0.42;
    einsteinRing.visible = params.lensingEnabled;
    einsteinRing.scale.setScalar(params.lensingEnabled ? 0.65 + Math.sqrt(params.haloRatio) * 0.36 : 0.4);

    contourRings.forEach((ring, idx) => {
      const pulse = 1 + 0.04 * Math.sin(elapsed * 1.8 + idx);
      const scale = idx < 2 ? 1 : (0.85 + params.haloRatio * 0.06) * pulse;
      ring.scale.setScalar(scale);
    });

    const pPos = photonStreaks.pos;
    const pCol = photonStreaks.col;

    for (let i = 0; i < rayCount; i++) {
      const meta = rayMeta[i];
      const phi = meta.phi + elapsed * 0.08;
      const gAttr = meta.geo.attributes.position as THREE.BufferAttribute;

      for (let st = 0; st < guideSteps; st++) {
        evalPath(st / (guideSteps - 1), phi, meta.impactB, dmPower, params.lensingEnabled, tmpPt);
        gAttr.setXYZ(st, tmpPt[0], tmpPt[1], tmpPt[2]);
      }
      gAttr.needsUpdate = true;

      // Glowing light streak surfing along the curved geodesic
      const headS = (elapsed * 0.42 + (i % 7) / 7) % 1;
      const streakSpan = 0.18;
      _colorHead.setHex(i % 2 === 0 ? 0x7dd3fc : 0xf9a8d4);

      for (let s = 0; s < streakSegs; s++) {
        const s0 = Math.max(0, headS - (s / streakSegs) * streakSpan);
        const s1 = Math.max(0, headS - ((s + 1) / streakSegs) * streakSpan);
        const fade0 = Math.pow(1 - s / streakSegs, 1.5);
        const fade1 = Math.pow(1 - (s + 1) / streakSegs, 1.5);
        const base = (i * streakSegs + s) * 6;

        evalPath(s0, phi, meta.impactB, dmPower, params.lensingEnabled, tmpPt);
        pPos[base] = tmpPt[0];
        pPos[base + 1] = tmpPt[1];
        pPos[base + 2] = tmpPt[2];

        evalPath(s1, phi, meta.impactB, dmPower, params.lensingEnabled, tmpPt);
        pPos[base + 3] = tmpPt[0];
        pPos[base + 4] = tmpPt[1];
        pPos[base + 5] = tmpPt[2];

        pCol[base] = _colorHead.r * fade0;
        pCol[base + 1] = _colorHead.g * fade0;
        pCol[base + 2] = _colorHead.b * fade0;
        pCol[base + 3] = _colorHead.r * fade1;
        pCol[base + 4] = _colorHead.g * fade1;
        pCol[base + 5] = _colorHead.b * fade1;
      }
    }
    (photonStreaks.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (photonStreaks.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  };

  update(0, initialParams);

  return {
    group,
    update,
    dispose: () => disposeObjectTree(group),
  };
}

/**
 * LAB 4: Helical Solar System Vortex (Non-Stationary Sol in Galactic Motion)
 * Equations:
 *   R_⊙(t) = v_⊙ · t   (Sol moves ~230 km/s toward Solar Apex along +Z)
 *   r_i(t) = R_⊙(t) + R_i * [cos(ω_i t), sin(ω_i t) * cos(60.2°), sin(ω_i t) * sin(60.2°)]
 * Demonstrates planets spiraling in 3D corkscrew helices of light behind the moving Sun.
 */
function buildHelicalSolScene(initialParams: LabParams): LabSceneHandle {
  const group = new THREE.Group();

  // 1. Moving Sun (blazing forward along +Z galactic apex) + Corona
  const sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.32, 28, 28),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  group.add(sunMesh);

  const coronaMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.48, 24, 24),
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  group.add(coronaMesh);

  // Sol's Galactic Apex Trajectory Beam (shows forward motion through space)
  const apexSegs = 28;
  const sunStreak = createStreakSegments(1, apexSegs, 0.95);
  group.add(sunStreak.mesh);

  // 2. Ambient Galactic Star Streaks streaming past Sol
  const bgCount = 65;
  const bgStreak = createStreakSegments(bgCount, 2, 0.45);
  group.add(bgStreak.mesh);
  const bgSeeds = new Float32Array(bgCount * 3);
  for (let i = 0; i < bgCount; i++) {
    bgSeeds[i * 3] = (Math.random() - 0.5) * 9.5;
    bgSeeds[i * 3 + 1] = (Math.random() - 0.5) * 6.5;
    bgSeeds[i * 3 + 2] = Math.random() * 14 - 9;
  }

  // 3. Planets orbiting in the ~60.2° tilted ecliptic plane & tracing long helical light streaks
  const planets = [
    { name: 'Mercury', r: 0.58, omega: 4.1, color: 0x94a3b8, size: 0.05 },
    { name: 'Venus', r: 0.85, omega: 2.6, color: 0xfde047, size: 0.075 },
    { name: 'Earth', r: 1.18, omega: 1.9, color: 0x38bdf8, size: 0.085 },
    { name: 'Mars', r: 1.52, omega: 1.35, color: 0xf87171, size: 0.065 },
    { name: 'Jupiter', r: 2.15, omega: 0.72, color: 0xfbba74, size: 0.145 },
    { name: 'Saturn', r: 2.75, omega: 0.48, color: 0xfef3c7, size: 0.12 },
  ];

  const planetMeshes = planets.map((p) => {
    const m = new THREE.Mesh(
      new THREE.SphereGeometry(p.size, 16, 16),
      new THREE.MeshBasicMaterial({ color: p.color })
    );
    group.add(m);
    return m;
  });

  // Helical light streaks: 70 curved segments per planet trailing behind the moving Sun
  const helixSegs = 70;
  const helixStreaks = createStreakSegments(planets.length, helixSegs, 0.96);
  group.add(helixStreaks.mesh);

  // Instantaneous tilted orbital plane ring around Sol (helps read the 60.2° plane tilt)
  const eclipticPlaneRing = new THREE.Mesh(
    new THREE.RingGeometry(2.73, 2.77, 72),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  // Tilt ecliptic ring ~60.2° relative to galactic trajectory (+Z)
  eclipticPlaneRing.position.set(0, 0, 1.8);
  group.add(eclipticPlaneRing);

  const tiltRad = THREE.MathUtils.degToRad(60.2);
  const cosTilt = Math.cos(tiltRad);
  const sinTilt = Math.sin(tiltRad);

  const update = (elapsed: number, params: LabParams) => {
    const vSol = params.galacticSpeed * 1.45; // Galactic velocity along +Z
    const spinMult = 0.75 + params.spinOrScale * 0.65;
    const sunZ = 1.95; // Keep Sol near forward focal plane while universe/trails sweep cleanly backward along -Z

    sunMesh.position.set(0, 0, sunZ);
    coronaMesh.position.set(0, 0, sunZ);
    coronaMesh.scale.setScalar(1 + 0.08 * Math.sin(elapsed * 3.5));
    eclipticPlaneRing.position.set(0, 0, sunZ);
    eclipticPlaneRing.rotation.x = tiltRad - Math.PI / 2;

    // Update Sol's forward apex streak trailing backward along -Z
    const apexPos = sunStreak.pos;
    const apexCol = sunStreak.col;
    const trailSpan = 6.2;
    _colorHead.setHex(0xfef08a);
    for (let s = 0; s < apexSegs; s++) {
      const z0 = sunZ - (s / apexSegs) * (vSol > 0.02 ? trailSpan : 0.2);
      const z1 = sunZ - ((s + 1) / apexSegs) * (vSol > 0.02 ? trailSpan : 0.2);
      const f0 = Math.pow(1 - s / apexSegs, 1.4);
      const f1 = Math.pow(1 - (s + 1) / apexSegs, 1.4);
      const b = s * 6;
      apexPos[b] = 0;
      apexPos[b + 1] = 0;
      apexPos[b + 2] = z0;
      apexPos[b + 3] = 0;
      apexPos[b + 4] = 0;
      apexPos[b + 5] = z1;

      apexCol[b] = _colorHead.r * f0;
      apexCol[b + 1] = _colorHead.g * f0;
      apexCol[b + 2] = _colorHead.b * f0;
      apexCol[b + 3] = _colorHead.r * f1;
      apexCol[b + 4] = _colorHead.g * f1;
      apexCol[b + 5] = _colorHead.b * f1;
    }
    (sunStreak.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (sunStreak.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    // Ambient background stars streaking backwards along -Z as Sol speeds forward
    const bgPos = bgStreak.pos;
    const bgCol = bgStreak.col;
    _colorWork.setHex(0x94a3b8);
    for (let i = 0; i < bgCount; i++) {
      const x = bgSeeds[i * 3];
      const y = bgSeeds[i * 3 + 1];
      const z = ((bgSeeds[i * 3 + 2] - elapsed * vSol * 1.8) % 14 + 14) % 14 - 10;
      const len = 0.05 + vSol * 0.42;
      const b = i * 12;
      bgPos[b] = x;
      bgPos[b + 1] = y;
      bgPos[b + 2] = z;
      bgPos[b + 3] = x;
      bgPos[b + 4] = y;
      bgPos[b + 5] = z - len * 0.5;
      bgPos[b + 6] = x;
      bgPos[b + 7] = y;
      bgPos[b + 8] = z - len * 0.5;
      bgPos[b + 9] = x;
      bgPos[b + 10] = y;
      bgPos[b + 11] = z - len;

      for (let k = 0; k < 4; k++) {
        const f = 1 - k * 0.25;
        bgCol[b + k * 3] = _colorWork.r * f;
        bgCol[b + k * 3 + 1] = _colorWork.g * f;
        bgCol[b + k * 3 + 2] = _colorWork.b * f;
      }
    }
    (bgStreak.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (bgStreak.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    // Update Planets + 3D Corkscrew Helical Light Streaks
    const hPos = helixStreaks.pos;
    const hCol = helixStreaks.col;
    const historyDuration = 5.2;

    for (let pi = 0; pi < planets.length; pi++) {
      const p = planets[pi];
      _colorHead.setHex(p.color);

      const tNow = elapsed * spinMult;
      const angNow = p.omega * tNow;
      const pxNow = p.r * Math.cos(angNow);
      const pPlaneY = p.r * Math.sin(angNow);
      // Apply 60.2° ecliptic tilt relative to Sol's galactic velocity vector (+Z)
      const pyNow = pPlaneY * cosTilt;
      const pzNow = sunZ + pPlaneY * sinTilt;
      planetMeshes[pi].position.set(pxNow, pyNow, pzNow);

      for (let s = 0; s < helixSegs; s++) {
        const tau0 = (s / helixSegs) * historyDuration;
        const tau1 = ((s + 1) / helixSegs) * historyDuration;

        const a0 = p.omega * (tNow - tau0);
        const a1 = p.omega * (tNow - tau1);

        const yPlane0 = p.r * Math.sin(a0);
        const yPlane1 = p.r * Math.sin(a1);

        const x0 = p.r * Math.cos(a0);
        const y0 = yPlane0 * cosTilt;
        const z0 = sunZ - vSol * tau0 + yPlane0 * sinTilt;

        const x1 = p.r * Math.cos(a1);
        const y1 = yPlane1 * cosTilt;
        const z1 = sunZ - vSol * tau1 + yPlane1 * sinTilt;

        const f0 = Math.pow(1 - s / helixSegs, 1.35);
        const f1 = Math.pow(1 - (s + 1) / helixSegs, 1.35);

        const base = (pi * helixSegs + s) * 6;
        hPos[base] = x0;
        hPos[base + 1] = y0;
        hPos[base + 2] = z0;
        hPos[base + 3] = x1;
        hPos[base + 4] = y1;
        hPos[base + 5] = z1;

        hCol[base] = _colorHead.r * f0;
        hCol[base + 1] = _colorHead.g * f0;
        hCol[base + 2] = _colorHead.b * f0;
        hCol[base + 3] = _colorHead.r * f1;
        hCol[base + 4] = _colorHead.g * f1;
        hCol[base + 5] = _colorHead.b * f1;
      }
    }
    (helixStreaks.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (helixStreaks.geo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  };

  update(0, initialParams);

  return {
    group,
    update,
    dispose: () => disposeObjectTree(group),
  };
}

function MiniWebGLViewport({
  mode,
  params,
}: {
  mode: DarkMatterLabMode;
  params: LabParams;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const paramsRef = useRef<LabParams>(params);
  paramsRef.current = params;

  const sceneHandleRef = useRef<LabSceneHandle | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const threeSceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(container.clientWidth, 280);
    const height = Math.max(container.clientHeight, 220);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x020204, 1);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 100);
    camera.position.set(0, 3.4, 6.2);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.4;
    controls.maxDistance = 15.0;

    rendererRef.current = renderer;
    threeSceneRef.current = scene;
    cameraRef.current = camera;
    controlsRef.current = controls;

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 240);
      const h = Math.max(container.clientHeight, 200);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const elapsed = clock.getElapsedTime();
      sceneHandleRef.current?.update(elapsed, paramsRef.current);
      controls.update();
      renderer.render(scene, camera);
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };
    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      if (sceneHandleRef.current) {
        scene.remove(sceneHandleRef.current.group);
        sceneHandleRef.current.dispose();
        sceneHandleRef.current = null;
      }
      controls.dispose();
      renderer.dispose();
      rendererRef.current = null;
      threeSceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    const scene = threeSceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!scene || !camera || !controls) return;

    if (sceneHandleRef.current) {
      scene.remove(sceneHandleRef.current.group);
      sceneHandleRef.current.dispose();
      sceneHandleRef.current = null;
    }

    let handle: LabSceneHandle;
    if (mode === 'blackhole') {
      handle = buildBlackHoleMetricScene(paramsRef.current);
      camera.position.set(0, 2.9, 5.6);
      controls.target.set(0, -0.3, 0);
    } else if (mode === 'rotation') {
      handle = buildRotationHaloScene(paramsRef.current);
      camera.position.set(2.2, 3.1, 6.4);
      controls.target.set(0.8, 0.7, 0);
    } else if (mode === 'lensing') {
      handle = buildNegativeSpaceLensingScene(paramsRef.current);
      camera.position.set(5.2, 2.1, 5.6);
      controls.target.set(0, 0, -0.2);
    } else {
      handle = buildHelicalSolScene(paramsRef.current);
      camera.position.set(5.8, 2.4, 3.6);
      controls.target.set(0, 0, -0.6);
    }
    controls.update();

    scene.add(handle.group);
    sceneHandleRef.current = handle;
  }, [mode]);

  return (
    <div
      ref={mountRef}
      onWheel={(e) => e.stopPropagation()}
      className="w-full h-[250px] sm:h-[270px] rounded-lg overflow-hidden border border-white/10 bg-[#020204] cursor-grab active:cursor-grabbing"
    />
  );
}

export function DarkMatterWorkbenchPanel({ catalog, onFlyToObject }: DarkMatterWorkbenchPanelProps) {
  const [selectedMassId, setSelectedMassId] = useState<string>(() => {
    return (
      catalog.find((c) => c.id === 'dso-sgr-a')?.id ||
      catalog.find((c) => c.category === 'black_hole')?.id ||
      catalog[0]?.id ||
      'sol-sun'
    );
  });
  const [haloMassMult, setHaloMassMult] = useState<number>(5.4);
  const [massScale, setMassScale] = useState<number>(1.25);
  const [spinOrScale, setSpinOrScale] = useState<number>(1.2);
  const [galacticSpeed, setGalacticSpeed] = useState<number>(1.0);
  const [lensingEnabled, setLensingEnabled] = useState<boolean>(true);
  const [viewMode, setViewMode] = useState<DarkMatterLabMode>('blackhole');

  const selectedObject = catalog.find((c) => c.id === selectedMassId) || catalog[0];

  const derivedMetrics = useMemo(() => {
    const baseMassSolar =
      selectedObject?.massUnit === 'M_sun' && selectedObject.massValue
        ? selectedObject.massValue
        : selectedObject?.massUnit === 'M_earth' && selectedObject.massValue
        ? selectedObject.massValue * 3.003e-6
        : 4.15e6;
    const effectiveMass = baseMassSolar * massScale;
    const rsKm = effectiveMass * 2.95325;
    const einsteinArcsec = 0.9 * Math.sqrt(Math.max(1, haloMassMult));
    const lumPct = (1 / haloMassMult) * 100;
    const dmPct = ((haloMassMult - 1) / haloMassMult) * 100;
    const solarSpeedKmS = Math.round(galacticSpeed * 230);
    return { effectiveMass, rsKm, einsteinArcsec, lumPct, dmPct, solarSpeedKmS };
  }, [selectedObject, massScale, haloMassMult, galacticSpeed]);

  return (
    <div className="space-y-4 py-1 text-slate-200">
      {/* Header */}
      <div className="space-y-1.5 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2 text-sky-300 text-[10.5px] font-mono tracking-wider uppercase">
          <Orbit className="w-3.5 h-3.5" />
          <span>Algorithmic WebGL Physics &amp; Dark Matter Lab</span>
        </div>
        <h2 className="text-[18px] font-light text-white leading-snug">
          Relativistic Streaks, Halos, Lensing &amp; Helical Sol
        </h2>
        <p className="text-[11.5px] text-slate-400 leading-relaxed">
          Equation-driven Three.js light-streak simulations: compare flat dark-matter velocities against Keplerian decay, trace null-geodesic Einstein rings, or inspect Sol&apos;s moving 3D helical vortex.
        </p>
      </div>

      {/* 4-Lab Switcher */}
      <div className="grid grid-cols-4 gap-1 p-0.5 bg-white/[0.03] border border-white/10 rounded-lg text-[10.5px]">
        <button
          type="button"
          onClick={() => setViewMode('blackhole')}
          className={`py-2 px-1 rounded-md font-normal transition-colors cursor-pointer truncate ${
            viewMode === 'blackhole' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Black Hole
        </button>
        <button
          type="button"
          onClick={() => setViewMode('rotation')}
          className={`py-2 px-1 rounded-md font-normal transition-colors cursor-pointer truncate ${
            viewMode === 'rotation' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          NFW Halo
        </button>
        <button
          type="button"
          onClick={() => setViewMode('lensing')}
          className={`py-2 px-1 rounded-md font-normal transition-colors cursor-pointer truncate ${
            viewMode === 'lensing' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Lensing
        </button>
        <button
          type="button"
          onClick={() => setViewMode('helix')}
          className={`py-2 px-1 rounded-md font-normal transition-colors cursor-pointer truncate ${
            viewMode === 'helix' ? 'bg-white/12 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Helical Sol
        </button>
      </div>

      {/* Live Equation Header + Interactive Mini WebGL Display */}
      <div className="rounded-xl bg-[#050505] border border-white/10 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11.5px] font-medium text-white">
            {viewMode === 'blackhole'
              ? 'Schwarzschild Horizon & Light Streaks'
              : viewMode === 'rotation'
              ? 'Flat Halo Streaks (Cyan) vs Kepler Decay (Red)'
              : viewMode === 'lensing'
              ? 'Negative Space Well & Einstein Caustic Streaks'
              : 'Moving Sol Apex Vortex & Helical Orbits'}
          </span>
          <span className="text-[10px] font-mono text-sky-300">
            {viewMode === 'blackhole'
              ? 'r_s = 2GM/c² · ω = √(GM/r³)'
              : viewMode === 'rotation'
              ? 'v(r) = √(G(M_b + M_DM)/r)'
              : viewMode === 'lensing'
              ? 'α̂(b) = 4GM(<b)/(c²b)'
              : 'R_⊙(t) = v_⊙·t · i_ecl = 60.2°'}
          </span>
        </div>

        <MiniWebGLViewport
          mode={viewMode}
          params={{
            massScale,
            spinOrScale,
            haloRatio: haloMassMult,
            lensingEnabled,
            galacticSpeed,
          }}
        />

        {/* Real-time Algorithmic Telemetry */}
        <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[10px] tabular-nums">
          {viewMode === 'helix' ? (
            <>
              <div className="bg-black/60 border border-white/10 rounded-md px-2.5 py-1.5">
                <div className="text-slate-500">Sol Speed v_⊙</div>
                <div className="text-amber-300">{derivedMetrics.solarSpeedKmS} km/s</div>
              </div>
              <div className="bg-black/60 border border-white/10 rounded-md px-2.5 py-1.5">
                <div className="text-slate-500">Ecliptic Tilt</div>
                <div className="text-sky-300">60.2° to Plane</div>
              </div>
              <div className="bg-black/60 border border-white/10 rounded-md px-2.5 py-1.5">
                <div className="text-slate-500">Motion Mode</div>
                <div className="text-emerald-300">{galacticSpeed > 0.05 ? '3D Helix' : 'Planar Loop'}</div>
              </div>
            </>
          ) : (
            <>
              <div className="bg-black/60 border border-white/10 rounded-md px-2.5 py-1.5">
                <div className="text-slate-500">r_s Horizon</div>
                <div className="text-sky-300">
                  {derivedMetrics.rsKm >= 1e6
                    ? `${derivedMetrics.rsKm.toExponential(2)} km`
                    : `${Math.round(derivedMetrics.rsKm).toLocaleString()} km`}
                </div>
              </div>
              <div className="bg-black/60 border border-white/10 rounded-md px-2.5 py-1.5">
                <div className="text-slate-500">DM / Luminous</div>
                <div className="text-purple-300">
                  {derivedMetrics.dmPct.toFixed(1)}% / {derivedMetrics.lumPct.toFixed(1)}%
                </div>
              </div>
              <div className="bg-black/60 border border-white/10 rounded-md px-2.5 py-1.5">
                <div className="text-slate-500">Einstein θ_E</div>
                <div className="text-pink-300">{derivedMetrics.einsteinArcsec.toFixed(2)}″</div>
              </div>
            </>
          )}
        </div>

        {/* Interactive Parameter Sliders */}
        <div className="grid grid-cols-2 gap-3 pt-1 text-[11px]">
          {viewMode === 'blackhole' ? (
            <>
              <div className="space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>Mass Factor (M/M₀)</span>
                  <span className="font-mono text-sky-300">{massScale.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.4}
                  step={0.05}
                  value={massScale}
                  onChange={(e) => setMassScale(Number(e.target.value))}
                  className="cosmic-slider w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>Kerr Spin / Well</span>
                  <span className="font-mono text-amber-300">{spinOrScale.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={spinOrScale}
                  onChange={(e) => setSpinOrScale(Number(e.target.value))}
                  className="cosmic-slider w-full"
                />
              </div>
            </>
          ) : viewMode === 'helix' ? (
            <>
              <div className="space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>Galactic Speed (v_⊙)</span>
                  <span className="font-mono text-amber-300">{derivedMetrics.solarSpeedKmS} km/s</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2.0}
                  step={0.05}
                  value={galacticSpeed}
                  onChange={(e) => setGalacticSpeed(Number(e.target.value))}
                  className="cosmic-slider w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>Orbital Cadence</span>
                  <span className="font-mono text-sky-300">{spinOrScale.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.2}
                  step={0.05}
                  value={spinOrScale}
                  onChange={(e) => setSpinOrScale(Number(e.target.value))}
                  className="cosmic-slider w-full"
                />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>Halo Ratio (M_DM/M_b)</span>
                  <span className="font-mono text-purple-300">{haloMassMult.toFixed(1)}×</span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={12.0}
                  step={0.5}
                  value={haloMassMult}
                  onChange={(e) => setHaloMassMult(Number(e.target.value))}
                  className="cosmic-slider w-full"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>Scale Radius (R_s)</span>
                  <span className="font-mono text-sky-300">{spinOrScale.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.2}
                  step={0.05}
                  value={spinOrScale}
                  onChange={(e) => setSpinOrScale(Number(e.target.value))}
                  className="cosmic-slider w-full"
                />
              </div>
            </>
          )}
        </div>

        {(viewMode === 'blackhole' || viewMode === 'lensing') && (
          <label className="flex items-center gap-2 cursor-pointer pt-0.5 text-[11px] text-slate-300">
            <input
              type="checkbox"
              checked={lensingEnabled}
              onChange={(e) => setLensingEnabled(e.target.checked)}
              className="accent-pink-400 w-3.5 h-3.5 cursor-pointer"
            />
            <span>Render Relativistic Gravitational Lensing &amp; Einstein Ring</span>
          </label>
        )}
      </div>

      {/* Catalog Quick Selector */}
      {selectedObject && (
        <div className="space-y-2">
          <div className="text-[11px] text-slate-400">Target Catalog Body for Metric Calibration</div>
          <select
            aria-label="Select mass object"
            value={selectedMassId}
            onChange={(e) => setSelectedMassId(e.target.value)}
            className="w-full bg-white/[0.04] text-slate-100 border border-white/10 rounded-lg px-3 py-2 text-[12px] focus:outline-none focus:border-sky-300 cursor-pointer"
          >
            {catalog.map((c) => (
              <option key={c.id} value={c.id} className="bg-[#050505]">
                {c.name} ({c.category.replace(/_/g, ' ')})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onFlyToObject(selectedObject.id)}
            className="w-full py-2 px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-200 text-[11.5px] font-normal transition-colors cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Fly Camera to {selectedObject.name} in 3D Sky</span>
          </button>
        </div>
      )}
    </div>
  );
}
