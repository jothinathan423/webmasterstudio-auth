import * as THREE from "three";

/**
 * Shared building blocks for the 3D crystal glass ribbon and chrome-glass logo:
 *  - ribbonGeometry: sweeps a thin, square-beveled rounded-rectangle cross-section
 *                    (exponent 2/12) using parallel-transport (Bishop) frames,
 *                    with UVs (u = length, v = 0..1 across width).
 *  - buildEnvironment: high-res soft gradient-strip PMREM environment (no hard edges).
 *  - glassMaterial:  clear crystal glass with 1-2px light-modulated white edge lines,
 *                    silky gradient reflections, and folded white left tip.
 *  - chromeMaterial: glossy silver-white to royal-blue (#2f7bff) chrome-glass for the W logo.
 */

/* ------------------------------------------------------------------ */
/* Ribbon geometry (parallel-transport frames + width UVs)            */
/* ------------------------------------------------------------------ */

export type RibbonOptions = {
  width: number;
  thickness: number;
  /** Twist angle in radians along the ribbon, t in 0..1 */
  twist: (t: number) => number;
  samples: number;
  profile?: number;
  /** Subtle gutter bow across the band width in world units */
  bow?: number;
  /** Diagonal cut offset along the tangent at t = 0 */
  diagonalStart?: number;
};

export function ribbonGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  o: RibbonOptions,
): THREE.BufferGeometry {
  const n = o.samples;
  const m = o.profile ?? 48;
  const exp = 2 / 12;
  const positions = new Float32Array((n + 1) * m * 3);
  const uvs = new Float32Array((n + 1) * m * 2);

  const prevT = new THREE.Vector3();
  const T = new THREE.Vector3();
  const N0 = new THREE.Vector3();
  const B0 = new THREE.Vector3();
  const B = new THREE.Vector3();
  const N = new THREE.Vector3();
  const v = new THREE.Vector3();
  const first = new THREE.Vector3();
  const rot = new THREE.Quaternion();

  curve.getTangentAt(0, prevT).normalize();
  const ref = Math.abs(prevT.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  N0.copy(ref).addScaledVector(prevT, -ref.dot(prevT)).normalize();
  B0.crossVectors(prevT, N0).normalize();

  const halfW = o.width / 2;
  const halfT = o.thickness / 2;
  const diag = o.diagonalStart ?? 0;

  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = curve.getPointAt(t);
    if (i === 0) first.copy(p);
    curve.getTangentAt(t, T).normalize();

    if (i > 0) {
      rot.setFromUnitVectors(prevT, T);
      N0.applyQuaternion(rot).normalize();
      N0.addScaledVector(T, -N0.dot(T)).normalize();
      B0.crossVectors(T, N0).normalize();
      prevT.copy(T);
    }

    const th = o.twist(t);
    const c = Math.cos(th);
    const s = Math.sin(th);
    B.copy(B0).multiplyScalar(c).addScaledVector(N0, s);
    N.copy(N0).multiplyScalar(c).addScaledVector(B0, -s);

    const diagFade = diag !== 0 && t < 0.035 ? (1 - t / 0.035) ** 2 : 0;

    for (let j = 0; j < m; j++) {
      const phi = (j / m) * Math.PI * 2;
      const cp = Math.cos(phi);
      const sp = Math.sin(phi);
      const ex = Math.sign(cp) * Math.abs(cp) ** exp;
      const ey = Math.sign(sp) * Math.abs(sp) ** exp;
      const arc = (o.bow ?? 0) * (1 - ex * ex);
      v.copy(p)
        .addScaledVector(B, ex * halfW)
        .addScaledVector(N, ey * halfT + arc)
        .addScaledVector(T, ex * diag * diagFade);
      const k = (i * m + j) * 3;
      positions[k] = v.x;
      positions[k + 1] = v.y;
      positions[k + 2] = v.z;

      const uk = (i * m + j) * 2;
      uvs[uk] = t;
      uvs[uk + 1] = (ex + 1) * 0.5;
    }
  }

  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * m + j;
      const b = i * m + ((j + 1) % m);
      const c = (i + 1) * m + j;
      const d = (i + 1) * m + ((j + 1) % m);
      index.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();

  const nrm = geo.getAttribute("normal");
  const out = new THREE.Vector3(positions[0], positions[1], positions[2]).sub(first);
  if (out.dot(new THREE.Vector3(nrm.getX(0), nrm.getY(0), nrm.getZ(0))) < 0) {
    for (let i = 0; i < index.length; i += 3) {
      const tmp = index[i + 1];
      index[i + 1] = index[i + 2];
      index[i + 2] = tmp;
    }
    geo.setIndex(index);
    geo.computeVertexNormals();
  }
  return geo;
}

/** Find where along the curve (0..1) the point nearest to `target` (x/y) sits. */
export function nearestT(curve: THREE.Curve<THREE.Vector3>, target: THREE.Vector3): number {
  let best = 0;
  let bestD = Infinity;
  const steps = 1500;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = curve.getPointAt(t);
    const d = (p.x - target.x) ** 2 + (p.y - target.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = t;
    }
  }
  return best;
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* ------------------------------------------------------------------ */
/* Procedural studio lighting environment (high-res soft strips)      */
/* ------------------------------------------------------------------ */

function verticalGradientEnvTexture(
  topHex: string,
  midHex: string,
  botHex: string,
): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.48, midHex);
  grad.addColorStop(1, botHex);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** High-res elliptical gradient strip texture so reflections never stair-step. */
function softStripTexture(rgbaCenter: string): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const rg = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  rg.addColorStop(0, rgbaCenter);
  rg.addColorStop(0.35, rgbaCenter.replace(/[\d.]+\)$/, "0.42)"));
  rg.addColorStop(0.7, rgbaCenter.replace(/[\d.]+\)$/, "0.08)"));
  rg.addColorStop(1, "rgba(0,0,0,0)");
  g.save();
  g.translate(w / 2, h / 2);
  g.scale(1, h / w);
  g.translate(-w / 2, -h / 2);
  g.fillStyle = rg;
  g.fillRect(0, 0, w, w);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildEnvironment(
  renderer: THREE.WebGLRenderer,
  variant: "glass" | "chrome" = "glass",
): THREE.Texture {
  const env = new THREE.Scene();
  const domeTex =
    variant === "chrome"
      ? verticalGradientEnvTexture("#ffffff", "#2f7bff", "#071848")
      : verticalGradientEnvTexture("#071e4c", "#05163a", "#030c24");

  env.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(50, 32, 24),
      new THREE.MeshBasicMaterial({ map: domeTex, side: THREE.BackSide }),
    ),
  );

  const softWhite = softStripTexture("rgba(255,255,255,1)");
  const softCyan = softStripTexture("rgba(95,220,255,1)");
  const softBlue = softStripTexture("rgba(35,115,255,1)");

  const softPanel = (
    map: THREE.CanvasTexture,
    intensity: number,
    w: number,
    h: number,
    pos: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        map,
        color: new THREE.Color(intensity, intensity, intensity),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.set(...pos);
    mesh.lookAt(0, 0, 0);
    env.add(mesh);
  };

  if (variant === "chrome") {
    softPanel(softWhite, 12, 74, 16, [0, 34, 16]);
    softPanel(softWhite, 9, 48, 10, [-14, 24, 26]);
    softPanel(softCyan, 8, 12, 52, [30, 4, 14]);
    softPanel(softBlue, 12, 72, 24, [0, -32, 14]);
    const tex = pmrem(renderer, env, 0.02);
    [domeTex, softWhite, softCyan, softBlue].forEach((d) => d.dispose());
    return tex;
  }

  // Long, heavily blurred soft strips including upper-right so Peak 3 & tail stay clear & luminous
  softPanel(softWhite, 5.2, 80, 14, [0, 34, -4]);
  softPanel(softCyan, 4.8, 66, 16, [22, 24, 10]);
  softPanel(softWhite, 4.6, 14, 68, [30, 8, 8]);
  softPanel(softBlue, 4.5, 68, 22, [14, -28, 8]);
  softPanel(softCyan, 4.2, 14, 60, [-30, 6, 4]);
  const tex = pmrem(renderer, env, 0.075);
  [domeTex, softWhite, softCyan, softBlue].forEach((d) => d.dispose());
  return tex;
}

function pmrem(renderer: THREE.WebGLRenderer, env: THREE.Scene, blur = 0.025): THREE.Texture {
  const gen = new THREE.PMREMGenerator(renderer);
  const rt = gen.fromScene(env, blur);
  gen.dispose();
  env.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | undefined;
    if (mat) mat.dispose();
  });
  return rt.texture;
}

/* ------------------------------------------------------------------ */
/* Ribbon Glass Material (clear body + silky streaks + white tip)     */
/* ------------------------------------------------------------------ */

export function glassMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#dcefff"),
    emissive: new THREE.Color("#000000"),
    emissiveIntensity: 0,
    metalness: 0,
    roughness: 0.06,
    transmission: 0.985,
    thickness: 0.4,
    ior: 1.5,
    dispersion: 0.26,
    attenuationColor: new THREE.Color("#2b88ff"),
    attenuationDistance: 6.0,
    specularIntensity: 1.35,
    specularColor: new THREE.Color("#ffffff"),
    clearcoat: 1,
    clearcoatRoughness: 0.085,
    envMapIntensity: 1.75,
    iridescence: 0.16,
    iridescenceIOR: 1.33,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vRibbonUv;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRibbonUv = uv;");

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vRibbonUv;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // Crisp 1-2px white edge lines (v near 0 and 1), smoothed with fwidth
        float edgeDist = min(vRibbonUv.y, 1.0 - vRibbonUv.y);
        float aa = max(fwidth(edgeDist), 0.0024);
        float edgeLine = 1.0 - smoothstep(0.006, 0.006 + aa * 2.4, edgeDist);

        vec3 V = normalize(vViewPosition);
        vec3 N = normalize(normal);
        float ndv = clamp(abs(dot(V, N)), 0.0, 1.0);
        float fresnel = 1.0 - ndv;

        // Wide, silky reflection modulation (zero stair-stepping)
        vec3 R = reflect(-V, N);
        float stripReflect = smoothstep(-0.55, 1.0, R.y * 0.5 + R.x * 0.35 + 0.38) * 0.72
                           + 0.28 * smoothstep(-0.4, 1.0, -R.y * 0.35 + R.z * 0.65 + 0.25);
        float edgeMod = 0.18 + 0.82 * clamp(stripReflect, 0.0, 1.0) * (0.3 + 0.7 * fresnel);

        // Clear center; cyan-white glints at creases/edges; small folded white face on left tip
        float edgeBias = pow(abs(vRibbonUv.y - 0.5) * 2.0, 2.6);
        float foldWeight = smoothstep(0.18, 0.92, fresnel);
        float centerDist = abs(vRibbonUv.y - 0.5);
        float centerStreak = exp(-centerDist * centerDist * 20.0) * smoothstep(0.2, 0.98, stripReflect) * foldWeight;
        float leftTipFold = (1.0 - smoothstep(0.0, 0.032, vRibbonUv.x)) * (0.45 + 0.55 * vRibbonUv.y);

        vec3 electricBlue = mix(vec3(0.14, 0.48, 1.0), vec3(0.35, 0.84, 1.0), 0.5 + 0.5 * sin(vRibbonUv.x * 8.0 + 0.5));
        float rimSharp = smoothstep(0.55, 0.98, fresnel) * pow(fresnel, 3.0) * clamp(stripReflect, 0.0, 1.0);
        float rimSoft = pow(fresnel, 2.2) * (0.22 + 0.78 * edgeBias);

        totalEmissiveRadiance += vec3(0.96, 0.99, 1.0) * (edgeLine * edgeMod * 1.5 + rimSharp * 0.9 + leftTipFold * 0.55)
                              + electricBlue * (rimSoft * 0.55 + centerStreak * 0.3);`,
      );
  };
  return mat;
}

/* ------------------------------------------------------------------ */
/* Logo Material: silver-white top/tips -> royal-blue #2f7bff valleys */
/* ------------------------------------------------------------------ */

export function chromeMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color("#dbeeff"),
    metalness: 0.9,
    roughness: 0.15,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 2.8,
    iridescence: 0.12,
    side: THREE.DoubleSide,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLogoPos;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLogoPos = position;");

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLogoPos;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float hNorm = clamp((vLogoPos.y + 1.35) / 2.55, 0.0, 1.0);
        vec3 deepBlue = vec3(0.04, 0.14, 0.44);
        vec3 royalBlue = vec3(0.18, 0.48, 1.0);
        vec3 silverWhite = vec3(0.94, 0.97, 1.0);
        vec3 gradCol = mix(deepBlue, royalBlue, smoothstep(0.0, 0.42, hNorm));
        gradCol = mix(gradCol, silverWhite, smoothstep(0.45, 0.88, hNorm));
        diffuseColor.rgb *= gradCol;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec3 V = normalize(vViewPosition);
        vec3 N = normalize(normal);
        float ndv = clamp(abs(dot(V, N)), 0.0, 1.0);
        float fresnel = 1.0 - ndv;
        float hNormE = clamp((vLogoPos.y + 1.35) / 2.55, 0.0, 1.0);
        float tipWhite = smoothstep(0.72, 0.98, hNormE);
        float sharpRim = smoothstep(0.45, 0.95, fresnel) * pow(fresnel, 2.6);
        float valleyBlue = (1.0 - smoothstep(0.1, 0.65, hNormE)) * pow(fresnel, 1.5);
        totalEmissiveRadiance += vec3(0.95, 0.98, 1.0) * (sharpRim * 1.1 + tipWhite * 0.22)
                              + vec3(0.15, 0.45, 1.0) * (valleyBlue * 0.65);`,
      );
  };
  return mat;
}

/* ------------------------------------------------------------------ */
/* Procedural background gradient & subtle refraction bokeh           */
/* ------------------------------------------------------------------ */

export function gradientBackground(): THREE.CanvasTexture {
  const w = 1280;
  const h = 720;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  const base = g.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, "#030c24");
  base.addColorStop(0.55, "#051538");
  base.addColorStop(1, "#071c4a");
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  const glow = (x: number, y: number, r: number, rgba: string) => {
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, rgba);
    rg.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = rg;
    g.fillRect(0, 0, w, h);
  };
  glow(w * 0.84, h * 0.18, w * 0.42, "rgba(22,82,190,0.34)");
  glow(w * 0.9, h * 0.8, w * 0.36, "rgba(20,76,180,0.26)");
  glow(w * 0.06, h * 1.02, w * 0.48, "rgba(18,120,140,0.46)");
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function bokehTexture(): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const g = c.getContext("2d")!;
  const rg = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  rg.addColorStop(0, "rgba(95,210,255,0.38)");
  rg.addColorStop(0.45, "rgba(35,110,240,0.14)");
  rg.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = rg;
  g.fillRect(0, 0, s, s);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
