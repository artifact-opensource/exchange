import * as THREE from 'three';
import type { CatalogObject } from '../types/astronomy';

function seededRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates crisp procedural equirectangular canvas PBR albedo textures for planets and moons
 * with zero external file dependencies and calibrated SRGBColorSpace.
 */
export function createPlanetAlbedoTexture(
  style: CatalogObject['visualStyle'],
  baseColorHex: string,
  seed: number,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRng(seed);
  const base = new THREE.Color(baseColorHex);

  if (style === 'terrestrial') {
    // Deep ocean gradient
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#dbeafe');
    grad.addColorStop(0.11, '#1d4ed8');
    grad.addColorStop(0.5, '#0f3c7c');
    grad.addColorStop(0.89, '#1d4ed8');
    grad.addColorStop(1, '#e2e8f0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Continents
    for (let i = 0; i < 34; i++) {
      const cx = rand() * width;
      const cy = height * (0.16 + rand() * 0.68);
      const rx = 18 + rand() * 58;
      const ry = 10 + rand() * 34;
      ctx.fillStyle = rand() > 0.3 ? 'rgba(56, 128, 72, 0.85)' : 'rgba(163, 137, 94, 0.72)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    // Polar caps
    ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.fillRect(0, 0, width, 16);
    ctx.fillRect(0, height - 16, width, 16);
  } else if (style === 'jovian') {
    const bandColors = ['#c8a27a', '#e3cfb4', '#a8744f', '#dfd1bd', '#b8835a', '#e9dec8', '#996a48', '#d4b898'];
    let y = 0;
    let idx = 0;
    while (y < height) {
      const h = 10 + rand() * 24;
      ctx.fillStyle = bandColors[idx % bandColors.length];
      ctx.fillRect(0, y, width, h + 2);
      // Turbulent eddy wisps
      ctx.fillStyle = 'rgba(255,245,230,0.16)';
      for (let k = 0; k < 10; k++) {
        ctx.beginPath();
        ctx.ellipse(rand() * width, y + h * 0.5, 16 + rand() * 32, 2 + rand() * 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      y += h;
      idx++;
    }
    // Great Red Spot
    ctx.fillStyle = '#c45b3b';
    ctx.beginPath();
    ctx.ellipse(width * 0.62, height * 0.62, 26, 14, 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(245, 224, 198, 0.7)';
    ctx.lineWidth = 3;
    ctx.stroke();
  } else if (style === 'saturnian') {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#9c947d');
    grad.addColorStop(0.2, '#e2cf9e');
    grad.addColorStop(0.45, '#f0e1b9');
    grad.addColorStop(0.6, '#d8be89');
    grad.addColorStop(0.8, '#e8d7aa');
    grad.addColorStop(1, '#8c8674');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,248,225,0.14)' : 'rgba(130,104,64,0.12)';
      ctx.fillRect(0, (i / 24) * height, width, 5);
    }
  } else if (style === 'martian') {
    ctx.fillStyle = '#b95434';
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 60; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(116, 46, 28, 0.45)' : 'rgba(222, 126, 82, 0.35)';
      ctx.beginPath();
      ctx.ellipse(rand() * width, rand() * height, 10 + rand() * 44, 6 + rand() * 24, rand() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(244, 240, 236, 0.86)';
    ctx.fillRect(0, 0, width, 11);
    ctx.fillRect(0, height - 10, width, 10);
  } else if (style === 'venusian') {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#d8b778');
    grad.addColorStop(0.5, '#f1d9a6');
    grad.addColorStop(1, '#c9a362');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = 'rgba(255, 245, 214, 0.22)';
      ctx.beginPath();
      ctx.ellipse(rand() * width, rand() * height, 40 + rand() * 80, 6 + rand() * 14, 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (style === 'ice_giant') {
    const c1 = `#${base.getHexString()}`;
    const lighter = base.clone().offsetHSL(0, -0.05, 0.14);
    const darker = base.clone().offsetHSL(0.02, 0.05, -0.14);
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, `#${darker.getHexString()}`);
    grad.addColorStop(0.35, c1);
    grad.addColorStop(0.55, `#${lighter.getHexString()}`);
    grad.addColorStop(1, `#${darker.getHexString()}`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0, rand() * height, width, 2 + rand() * 4);
    }
  } else if (style === 'icy') {
    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, width, height);
    // Ice tectonic lineae fractures
    ctx.strokeStyle = 'rgba(130, 96, 80, 0.42)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 36; i++) {
      ctx.beginPath();
      ctx.moveTo(rand() * width, rand() * height);
      ctx.lineTo(rand() * width, rand() * height);
      ctx.stroke();
    }
  } else {
    // Rocky cratered body
    ctx.fillStyle = `#${base.getHexString()}`;
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 90; i++) {
      const x = rand() * width;
      const y = rand() * height;
      const r = 2 + rand() * 14;
      ctx.fillStyle = rand() > 0.4 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(maxAnisotropy, 8);
  return texture;
}

/** Semi-transparent swirling cloud deck texture for Earth-like worlds */
export function createCloudDeckTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 512;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRng(99173);

  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < 120; i++) {
    const x = rand() * width;
    const y = rand() * height;
    const rx = 18 + rand() * 54;
    const ry = 5 + rand() * 15;
    ctx.fillStyle = `rgba(248, 252, 255, ${0.24 + rand() * 0.34})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (rand() - 0.5) * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = Math.min(maxAnisotropy, 8);
  return tex;
}
