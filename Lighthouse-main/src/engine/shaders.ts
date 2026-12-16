import * as THREE from 'three';

/**
 * Custom GPU point-sprite shader producing physically inspired Airy-disk / Gaussian star cores
 * with soft chromatic bloom halos instead of harsh square pixels.
 */
export function createCosmicPointMaterial(
  baseSize: number,
  options?: { opacity?: number; sharpness?: number }
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: options?.opacity ?? 1.0 },
      uSizeScale: { value: baseSize },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uSharpness: { value: options?.sharpness ?? 3.6 },
    },
    vertexShader: `
      attribute float aSize;
      varying vec3 vColor;
      varying float vDepthFade;
      uniform float uSizeScale;
      uniform float uPixelRatio;

      void main() {
        vColor = color;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float viewDist = -mvPosition.z;
        // Only guard micro-clip right against camera near lens; never artificially fade stars out across depth
        vDepthFade = smoothstep(0.02, 0.06, viewDist);

        gl_Position = projectionMatrix * mvPosition;
        // Depth-tested meshes use camera.far, but depthless star/galaxy point sprites must never clip past far plane
        if (gl_Position.w > 0.0) {
          gl_Position.z = min(gl_Position.z, gl_Position.w * 0.998);
        }
        float ptSize = (aSize > 0.0 ? aSize : 1.0) * uSizeScale * uPixelRatio;
        gl_PointSize = clamp(ptSize, 1.2, 64.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vDepthFade;
      uniform float uOpacity;
      uniform float uSharpness;

      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv) * 2.0;
        if (d > 1.0) discard;

        // Crisp star core + restrained exponential halo (minimal glare)
        float core = exp(-d * d * uSharpness * 2.6);
        float halo = pow(max(0.0001, 1.0 - d), 2.8) * 0.22;
        float alpha = clamp(core + halo, 0.0, 1.0) * uOpacity * vDepthFade;
        vec3 col = mix(vColor, vec3(1.0), core * 0.16) * 0.68;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Animated stellar photosphere GLSL shader with boiling 3D FBM plasma granulation & limb darkening.
 */
export function createStarPhotosphereMaterial(coreHex: string, rimHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uCoreColor: { value: new THREE.Color(coreHex) },
      uRimColor: { value: new THREE.Color(rimHex) },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      void main() {
        vLocalPos = normalize(position);
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uCoreColor;
      uniform vec3 uRimColor;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0.0, 0.0, 0.0)), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
              mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
          mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
              mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          v += amp * noise3(p);
          p = p * 2.15 + vec3(0.17, -0.23, 0.31);
          amp *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 p = vLocalPos * 4.5 + vec3(uTime * 0.14, -uTime * 0.09, uTime * 0.11);
        float gran = fbm(p + fbm(p * 1.6));
        float ndotv = clamp(dot(normalize(vNormal), normalize(vViewPos)), 0.0001, 1.0);
        float limb = pow(ndotv, 0.55);

        vec3 plasma = mix(uRimColor, uCoreColor, clamp(gran * 1.1 + 0.14, 0.0, 1.0));
        vec3 hotSpot = vec3(1.0, 0.98, 0.92) * smoothstep(0.7, 0.96, gran) * 0.2;
        vec3 finalCol = (plasma + hotSpot) * (0.36 + 0.56 * limb);
        gl_FragColor = vec4(finalCol, uOpacity);
      }
    `,
    transparent: true,
    depthWrite: true,
  });
}

/**
 * Volumetric radial corona / halo billboard shader for stars and galactic nuclei.
 */
export function createCoronaHaloMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 0.83 },
      uTime: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float angle = atan(p.y, p.x);
        float rays = 0.88 + 0.12 * sin(angle * 8.0 + uTime * 0.6) * cos(angle * 5.0 - uTime * 0.4);
        float core = exp(-r * r * 10.5);
        float outer = pow(max(0.0001, 1.0 - r), 3.1) * 0.34 * rays;
        float intensity = core + outer;
        vec3 col = mix(uColor, vec3(1.0, 0.98, 0.92), core * 0.28);
        gl_FragColor = vec4(col * intensity * 0.56, clamp(intensity, 0.0, 1.0) * uOpacity * 0.64);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Rayleigh Fresnel atmospheric scattering shell for terrestrial & giant planets.
 */
export function createAtmosphereMaterial(colorHex: string, intensity = 0.75): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uIntensity: { value: intensity },
      uOpacity: { value: 1.0 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uOpacity;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        float rim = clamp(1.0 - max(0.0, dot(normalize(vNormal), normalize(vViewDir))), 0.0001, 1.0);
        float glow = pow(rim, 3.2) * uIntensity;
        gl_FragColor = vec4(uColor * 0.68, glow * uOpacity * 0.58);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
  });
}

/**
 * Procedural concentric planetary ring shader (Saturn Cassini Division + multi-band dust opacity).
 */
export function createPlanetaryRingMaterial(
  innerHex: string,
  outerHex: string,
  isSaturn: boolean
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uInnerColor: { value: new THREE.Color(innerHex) },
      uOuterColor: { value: new THREE.Color(outerHex) },
      uOpacity: { value: 0.85 },
      uIsSaturn: { value: isSaturn ? 1.0 : 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      void main() {
        vUv = uv;
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uInnerColor;
      uniform vec3 uOuterColor;
      uniform float uOpacity;
      uniform float uIsSaturn;
      varying vec3 vLocalPos;

      void main() {
        float r = length(vLocalPos.xy);
        // Normalized radial position across ring geometry (1.3 .. 2.45)
        float t = clamp((r - 1.3) / 1.15, 0.0, 1.0);

        float bands = 0.65 + 0.35 * sin(t * 72.0) * cos(t * 23.0);
        float fine = 0.85 + 0.15 * sin(t * 190.0);
        float alpha = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.92, 1.0, t));

        if (uIsSaturn > 0.5) {
          // Cassini Division gap around t = 0.62
          float cassini = 1.0 - smoothstep(0.58, 0.60, t) * (1.0 - smoothstep(0.65, 0.67, t)) * 0.92;
          // Encke Gap near t = 0.84
          float encke = 1.0 - smoothstep(0.83, 0.84, t) * (1.0 - smoothstep(0.85, 0.86, t)) * 0.7;
          alpha *= cassini * encke * (0.45 + 0.55 * bands);
        } else {
          // Faint narrow Uranus rings
          alpha *= 0.25 * (0.5 + 0.5 * sin(t * 48.0));
        }

        vec3 col = mix(uInnerColor, uOuterColor, t) * fine;
        gl_FragColor = vec4(col, alpha * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

/**
 * Relativistic black hole / quasar accretion disk shader with Keplerian spiral shear,
 * inner ISCO hot edge, and relativistic Doppler beaming (approaching side brighter & bluer).
 */
export function createAccretionDiskMaterial(
  primaryHex: string,
  secondaryHex: string
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uPrimaryColor: { value: new THREE.Color(primaryHex) },
      uSecondaryColor: { value: new THREE.Color(secondaryHex) },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uPrimaryColor;
      uniform vec3 uSecondaryColor;
      varying vec3 vLocalPos;

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
          mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float fbm2(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise2(p);
          p = p * 2.07 + vec2(1.3, -0.9);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        float r = length(vLocalPos.xy);
        // Normalized radius across ring geometry (0.34 .. 1.0)
        float t = clamp((r - 0.34) / 0.66, 0.0, 1.0);
        if (t <= 0.001 || t >= 0.999) discard;

        float angle = atan(vLocalPos.y, vLocalPos.x);
        // Keplerian differential orbital velocity: inner orbits spin much faster
        float swirl = angle + 4.8 / (t + 0.28) - uTime * (1.8 / (t + 0.35));
        float turb = fbm2(vec2(cos(swirl) * 2.6 + t * 5.0, sin(swirl) * 2.6 - uTime * 0.4));
        float rings = 0.58 + 0.42 * sin(t * 42.0 + turb * 5.0);

        // Relativistic Doppler beaming: approaching limb brighter & blue-shifted
        float doppler = 0.72 + 0.56 * cos(angle + 0.65);
        float iscoHot = exp(-t * 5.2) * 0.95;
        float edgeFade = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.58, 1.0, t));

        vec3 baseCol = mix(vec3(1.0, 0.96, 0.88), uPrimaryColor, smoothstep(0.04, 0.42, t));
        baseCol = mix(baseCol, uSecondaryColor, smoothstep(0.55, 0.95, t) * 0.45);
        vec3 col = mix(baseCol, vec3(0.75, 0.92, 1.0), clamp((doppler - 0.95) * 0.65, 0.0, 0.45));

        float intensity = (0.34 + 0.72 * turb * rings + iscoHot) * doppler;
        float alpha = clamp(edgeFade * intensity * 0.68, 0.0, 1.0) * uOpacity;
        gl_FragColor = vec4(col * intensity * 0.64, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Camera-aligned gravitational lensing halo & Event Horizon photon ring shader.
 * Renders the sharp golden photon sphere ring and warped lensed arc framing the black shadow.
 * Uses strictly NaN-safe squared distances (no pow(negative, 2.0)).
 */
export function createEinsteinLensingRingMaterial(primaryHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uColor: { value: new THREE.Color(primaryHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        float ang = atan(p.y, p.x);
        // Razor-sharp EHT-inspired photon ring just outside the shadow radius (r ~ 0.355)
        float dRing = (r - 0.355) / 0.032;
        float photonRing = exp(-(dRing * dRing));

        // Secondary gravitationally lensed accretion warp above/below shadow
        float dHalo = (r - 0.45) / 0.14;
        float lensedHalo = exp(-(dHalo * dHalo)) * (0.52 + 0.32 * sin(ang * 2.0 - uTime * 0.45));

        // Asymmetric Doppler brightening
        float asym = 0.78 + 0.42 * cos(ang + 0.7);
        float omr = max(0.0, 1.0 - r);
        float outerGlow = omr * omr * omr * 0.45;

        float intensity = (photonRing * 0.94 + lensedHalo * 0.44 + outerGlow * 0.52) * asym;
        // Keep interior event horizon pitch black (zero additive light inside r < 0.30)
        float shadowMask = smoothstep(0.295, 0.335, r);
        intensity *= shadowMask;

        vec3 col = mix(uColor, vec3(1.0, 0.96, 0.86), clamp(photonRing * 0.62, 0.0, 1.0));
        float alpha = clamp(intensity, 0.0, 1.0) * uOpacity;
        gl_FragColor = vec4(col * intensity * 0.64, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Collimated relativistic bipolar synchrotron jet shader for Quasars, AGN, and M87*.
 * Uses soft Fresnel edge falloff + animated outward-streaming plasma knots.
 */
export function createRelativisticJetMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        float along = vUv.y;
        float coreFade = smoothstep(0.0, 0.07, along) * pow(max(0.0001, 1.0 - along), 1.45);
        // Soft cylindrical volumetric falloff toward cone silhouettes
        float edgeSoft = pow(max(0.0001, abs(dot(normalize(vNormal), normalize(vViewDir)))), 0.75);
        // Outward-flowing relativistic plasma knots
        float knots = 0.62 + 0.38 * sin(along * 26.0 - uTime * 3.8) * cos(along * 11.0 - uTime * 2.1);
        float fine = 0.82 + 0.18 * sin(vUv.x * 18.8495 + along * 8.0);
        float intensity = coreFade * edgeSoft * knots * fine;

        vec3 col = mix(uColor, vec3(0.94, 0.98, 1.0), (1.0 - along) * 0.42);
        gl_FragColor = vec4(col * 0.74, clamp(intensity * 0.54, 0.0, 1.0) * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * True 3D Volumetric Raymarched Nebula, Molecular Gas Field, and Supernova Remnant Shader.
 * Rendered on a unit SphereGeometry with side: THREE.BackSide so rays march cleanly through the
 * 3D volume both from outside AND when orbiting right up to or inside the outer wisps —
 * zero flat card seams, zero clipping, genuine 360-degree orbital parallax, and physically inspired
 * radiative transfer (dark dust absorption silhouettes + luminous multi-band ionized emission).
 */
export function createVolumetricNebulaMaterial(
  primaryHex: string,
  secondaryHex: string,
  mode: 'nebula' | 'gas_cloud' | 'snr',
  seed = 1.0
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uPrimaryColor: { value: new THREE.Color(primaryHex) },
      uSecondaryColor: { value: new THREE.Color(secondaryHex) },
      uSeed: { value: seed },
      uMode: { value: mode === 'snr' ? 2.0 : mode === 'gas_cloud' ? 1.0 : 0.0 },
      uCameraLocal: { value: new THREE.Vector3(0, 0, 3) },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uPrimaryColor;
      uniform vec3 uSecondaryColor;
      uniform float uSeed;
      uniform float uMode;
      uniform vec3 uCameraLocal;
      varying vec3 vLocalPos;

      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i + vec3(0.0, 0.0, 0.0)), hash3(i + vec3(1.0, 0.0, 0.0)), f.x),
              mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
          mix(mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x),
              mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z
        );
      }

      // Fast 4-octave 3D FBM normalized & contrast-ready
      float fbm3(vec3 p) {
        float v = 0.0;
        float a = 0.52;
        for (int i = 0; i < 4; i++) {
          v += a * noise3(p);
          p = p * 2.06 + vec3(0.31, -0.47, 0.29);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 ro = uCameraLocal;
        vec3 rd = normalize(vLocalPos - ro);

        // Exact analytic ray-sphere intersection with unit bounding sphere |p| <= 1
        float b = dot(ro, rd);
        float c = dot(ro, ro) - 1.0;
        float disc = b * b - c;
        if (disc <= 0.0) discard;

        float sqrtD = sqrt(disc);
        float tNear = max(0.0, -b - sqrtD);
        float tFar = -b + sqrtD;
        if (tFar <= tNear) discard;

        const int STEPS = 24;
        float marchLen = tFar - tNear;
        float dt = marchLen / float(STEPS);

        // Screen-space hash dithering removes volumetric banding completely
        float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        float t = tNear + jitter * dt;

        vec3 seedOff = vec3(uSeed * 2.13, uSeed * 1.47 - 1.3, uSeed * 0.89 + 2.4);
        vec3 drift = vec3(uTime * 0.015, -uTime * 0.01, uTime * 0.012);

        vec3 accumRgb = vec3(0.0);
        float accumA = 0.0;

        for (int i = 0; i < STEPS; i++) {
          if (accumA > 0.96) break;
          vec3 p = ro + rd * t;
          float r = length(p);

          if (r < 0.995) {
            // Subtle asymmetric sculptural stretch so each cloud has an organic 3D silhouette
            vec3 q = p * vec3(2.25, 2.55, 2.25) + seedOff;
            float w = fbm3(q * 0.72 + drift);
            vec3 warped = q + vec3(w - 0.5, (0.5 - w) * 0.85, w - 0.45) * 1.65;
            float n1 = fbm3(warped);
            float n2 = fbm3(warped * 1.65 + vec3(3.1, -2.4, 1.8));

            // Contrast-stretch FBM from its natural [0.28..0.72] band onto full [0..1] dynamic range
            float c1 = clamp((n1 - 0.30) * 2.35, 0.0, 1.0);
            float c2 = clamp((n2 - 0.30) * 2.35, 0.0, 1.0);

            float radialFalloff = smoothstep(1.0, 0.12, r);
            float sampleDensity = 0.0;
            vec3 sampleCol = vec3(0.0);

            if (uMode > 1.5) {
              // Supernova Remnant: expanding filamentary shockwave shell + central synchrotron wind
              float dShell = (r - 0.68) / 0.21;
              float shell = exp(-(dShell * dShell));
              float ridge = 1.0 - abs(c1 * 2.0 - 1.0);
              float filaments = ridge * ridge * (0.55 + 0.75 * c2);
              float innerWind = exp(-(r * r) * 5.2) * (0.45 + 0.55 * c2);

              sampleDensity = (shell * (0.28 + 1.15 * filaments) + innerWind * 0.65) * smoothstep(1.0, 0.84, r);
              vec3 shellCol = mix(uPrimaryColor, uSecondaryColor, smoothstep(0.32, 0.85, r));
              vec3 windCol = mix(uPrimaryColor, vec3(0.82, 0.95, 1.0), 0.55);
              sampleCol = mix(shellCol * 1.35, windCol * 1.55, clamp(innerWind * 1.4, 0.0, 1.0));
            } else if (uMode > 0.5) {
              // Interstellar Molecular Gas Field: billowing dense dark dust pillars + backlit ionized rims
              float cloudShape = smoothstep(0.14, 0.86, c1 * 0.78 + c2 * 0.28) * radialFalloff;
              // Dense dust core blocks light while bright ionized ionization fronts rim the silhouette
              float dustCore = smoothstep(0.42, 0.82, c1) * smoothstep(0.88, 0.18, r);
              float rimIon = smoothstep(0.18, 0.58, c1) * (1.0 - dustCore * 0.68) * (0.5 + 0.5 * c2);
              float warmGlow = exp(-(r * r) * 2.6) * 0.38;

              sampleDensity = cloudShape * 1.35 + warmGlow * 0.35;
              vec3 darkDust = uSecondaryColor * 0.16 + vec3(0.03, 0.015, 0.01);
              vec3 litRim = mix(uSecondaryColor * 1.25, uPrimaryColor * 1.55, clamp(c2 * 1.15, 0.0, 1.0));
              vec3 backlit = mix(uPrimaryColor, vec3(1.0, 0.88, 0.76), 0.35) * warmGlow;
              sampleCol = mix(litRim, darkDust, dustCore * 0.78) + backlit * 0.65;
            } else {
              // H-II / Planetary Emission Nebula: billowing luminous ionized gas + glowing core cavity
              float wisps = smoothstep(0.12, 0.88, c1 * 0.68 + c2 * 0.42);
              float coreGlow = exp(-(r * r) * 3.4);
              float ridge = 1.0 - abs(c2 * 2.0 - 1.0);
              float tendrils = ridge * ridge * radialFalloff;

              sampleDensity = (radialFalloff * (wisps * 0.95 + tendrils * 0.55) + coreGlow * 0.52);
              vec3 bandCol = mix(uPrimaryColor, uSecondaryColor, clamp(c2 * 1.1 + r * 0.25, 0.0, 1.0));
              vec3 hotCore = mix(bandCol, vec3(1.0, 0.96, 0.99), coreGlow * 0.68);
              sampleCol = hotCore * (1.15 + 0.45 * tendrils + 0.5 * coreGlow);
            }

            // Radiative transfer step integration (front-to-back)
            float stepAlpha = 1.0 - exp(-sampleDensity * dt * 2.55);
            accumRgb += (1.0 - accumA) * sampleCol * stepAlpha;
            accumA += (1.0 - accumA) * stepAlpha;
          }

          t += dt;
        }

        float finalAlpha = clamp(accumA, 0.0, 0.96) * uOpacity;
        if (finalAlpha < 0.002) discard;
        // Divide out premultiplied alpha cleanly for standard NormalBlending (restrained glare)
        vec3 finalRgb = (accumRgb / max(accumA, 0.0001)) * 0.66;
        gl_FragColor = vec4(finalRgb, finalAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.BackSide,
  });
}

/**
 * Twin rotating synchrotron lighthouse beam shader for magnetized Pulsars.
 * Includes Fresnel soft cone falloff so beams appear genuinely volumetric.
 */
export function createPulsarBeamMaterial(colorHex: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1.0 },
      uColor: { value: new THREE.Color(colorHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;

      void main() {
        float along = vUv.y;
        float fade = smoothstep(0.0, 0.06, along) * pow(max(0.0001, 1.0 - along), 1.65);
        float edgeSoft = pow(max(0.0001, abs(dot(normalize(vNormal), normalize(vViewDir)))), 0.72);
        float pulse = 0.78 + 0.22 * sin(along * 18.0 - uTime * 9.0);
        vec3 col = mix(vec3(0.95, 0.98, 1.0), uColor, smoothstep(0.0, 0.55, along));
        gl_FragColor = vec4(col * 0.74, clamp(fade * edgeSoft * pulse * 0.54, 0.0, 1.0) * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Experimental Cosmological Warp Skysphere Shader.
 * Simulates FLRW expansion metric stretching, gravitational cosmic web warping,
 * and CMB temperature anisotropy fluctuations where observable horizons meet.
 */
export function createCosmicWarpSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uScaleFactor: { value: 1.0 },
      uWarpIntensity: { value: 0.35 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      void main() {
        vNormal = normalize(normalMatrix * normal);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uScaleFactor;
      uniform float uWarpIntensity;
      varying vec3 vWorldPos;
      varying vec3 vNormal;

      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i + vec3(0.0, 0.0, 0.0)), hash3(i + vec3(1.0, 0.0, 0.0)), f.x),
              mix(hash3(i + vec3(0.0, 1.0, 0.0)), hash3(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
          mix(mix(hash3(i + vec3(0.0, 0.0, 1.0)), hash3(i + vec3(1.0, 0.0, 1.0)), f.x),
              mix(hash3(i + vec3(0.0, 1.0, 1.0)), hash3(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z
        );
      }

      void main() {
        vec3 dir = normalize(vWorldPos);
        vec3 warpedDir = dir + vec3(
          noise3(dir * 3.5 + vec3(uTime * 0.03, 0.0, 0.0)),
          noise3(dir * 3.5 + vec3(0.0, uTime * 0.03, 0.0)),
          noise3(dir * 3.5 + vec3(0.0, 0.0, uTime * 0.03))
        ) * uWarpIntensity * (uScaleFactor - 0.5);

        float cmbAnis = noise3(warpedDir * 4.0);
        float webGrid = pow(abs(sin(warpedDir.x * 12.0) * cos(warpedDir.y * 12.0) * sin(warpedDir.z * 12.0)), 0.6);

        vec3 deepBlue = vec3(0.01, 0.02, 0.05);
        vec3 cosmicPurple = vec3(0.06, 0.02, 0.12);
        vec3 horizonGlow = vec3(0.12, 0.22, 0.45);

        vec3 col = mix(deepBlue, cosmicPurple, cmbAnis);
        col += horizonGlow * webGrid * 0.35 * uScaleFactor;

        float rim = 1.0 - abs(dot(vNormal, vec3(0.0, 1.0, 0.0)));
        col += vec3(0.18, 0.08, 0.28) * pow(rim, 3.0) * uScaleFactor;

        gl_FragColor = vec4(col, 0.85);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
  });
}

