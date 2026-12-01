import * as THREE from "three";
import { RectAreaLightUniformsLib } from "three/addons/lights/RectAreaLightUniformsLib.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import {
  bokehTexture,
  buildEnvironment,
  chromeMaterial,
  glassMaterial,
  gradientBackground,
  nearestT,
  ribbonGeometry,
  smoothstep,
} from "./glass";

export type SceneHandle = { dispose: () => void };

/* Design space: 1376 x 768 mapped to 17.92 x 10 world units. */
const DESIGN_W = 17.92;
const DESIGN_H = 10;
const px = (x: number, y: number, z = 0) => new THREE.Vector3((x - 688) / 76.8, (384 - y) / 76.8, z);

let rectAreaInited = false;
function ensureRectAreaInit() {
  if (!rectAreaInited) {
    RectAreaLightUniformsLib.init();
    rectAreaInited = true;
  }
}

/* ------------------------------------------------------------------ */
/* Backdrop: ONE continuous flowing crystal glass ribbon              */
/* ------------------------------------------------------------------ */

export function createBackdrop(canvas: HTMLCanvasElement, container: HTMLElement): SceneHandle {
  ensureRectAreaInit();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: "high-performance",
  });
  const small = window.innerWidth < 768;
  const dpr = Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2);
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const bg = gradientBackground();
  scene.background = bg;
  const envTex = buildEnvironment(renderer, "glass");
  scene.environment = envTex;

  const FOV = 22;
  const camera = new THREE.PerspectiveCamera(FOV, 16 / 9, 0.1, 200);
  camera.position.z = DESIGN_H / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));

  const group = new THREE.Group();
  scene.add(group);
  const material = glassMaterial();
  const geometries: THREE.BufferGeometry[] = [];
  const extraDisposables: Array<{ dispose: () => void }> = [];

  const bokehTex = bokehTexture();
  extraDisposables.push(bokehTex);
  const bokehSpecs: Array<{ pos: [number, number]; scale: [number, number]; opacity: number }> = [
    { pos: [760, 100], scale: [2.4, 1.5], opacity: 0.09 },
    { pos: [950, 150], scale: [2.6, 1.7], opacity: 0.1 },
    { pos: [1150, 125], scale: [2.4, 1.6], opacity: 0.1 },
    { pos: [1270, 380], scale: [2.2, 2.5], opacity: 0.1 },
    { pos: [1230, 560], scale: [2.2, 1.6], opacity: 0.09 },
    { pos: [1380, 670], scale: [2.4, 1.5], opacity: 0.09 },
  ];
  for (const b of bokehSpecs) {
    const mat = new THREE.SpriteMaterial({
      map: bokehTex,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: b.opacity,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.copy(px(b.pos[0], b.pos[1], -4.2));
    sp.scale.set(b.scale[0], b.scale[1], 1);
    group.add(sp);
    extraDisposables.push(mat);
  }

  // ONE continuous flowing ribbon with clean V-valleys and a gradual half-turn in the tail
  const ribbonCurve = new THREE.CatmullRomCurve3(
    [
      px(668, 118, 0.16),
      px(708, 78, 0.28),
      px(762, 62, 0.22),   // Peak 1
      px(830, 86, 0.04),
      px(884, 138, -0.14),
      px(932, 186, -0.2),   // Valley 1
      px(984, 128, -0.06),
      px(1038, 76, 0.16),   // Peak 2
      px(1088, 124, 0.2),
      px(1132, 178, 0.08),  // Valley 2
      px(1178, 130, -0.04),
      px(1226, 66, 0.14),   // Peak 3
      px(1268, 120, 0.2),
      px(1288, 224, 0.12),
      px(1298, 330, -0.02),
      px(1282, 425, -0.14), // Gradual tail half-turn
      px(1240, 515, -0.08),
      px(1228, 580, 0.06),
      px(1280, 626, 0.16),
      px(1366, 658, 0.12),
      px(1468, 696, 0.04),
      px(1555, 732, 0.0),
    ],
    false,
    "centripetal",
  );

  const tV1 = nearestT(ribbonCurve, px(932, 186));
  const tV2 = nearestT(ribbonCurve, px(1132, 178));
  const tTail = nearestT(ribbonCurve, px(1282, 425));

  // Clean V-folds (0.58*PI edge-on turn, no teardrop loop) + long smooth half-turn in the tail
  const ribbonGeo = ribbonGeometry(ribbonCurve, {
    width: 0.78,
    thickness: 0.032,
    bow: 0.015,
    samples: 760,
    profile: 48,
    diagonalStart: 0.18,
    twist: (t) => {
      const f1 = smoothstep(tV1 - 0.026, tV1 + 0.026, t) * Math.PI * 0.65;
      const f2 = smoothstep(tV2 - 0.026, tV2 + 0.026, t) * Math.PI * 0.65;
      const tailTurn = smoothstep(tTail - 0.095, tTail + 0.095, t) * Math.PI * 0.85;
      return 0.24 + f1 - f2 + tailTurn;
    },
  });
  geometries.push(ribbonGeo);
  group.add(new THREE.Mesh(ribbonGeo, material));

  // Soft RectAreaLights illuminating all 3 peaks and the full S-tail evenly
  const rectWhite = new THREE.RectAreaLight("#ffffff", 3.2, 20, 3.5);
  rectWhite.position.set(5, 7, 7);
  rectWhite.lookAt(3.5, 1, 0);
  const rectCyan = new THREE.RectAreaLight("#4fd8f5", 3.0, 4.5, 16);
  rectCyan.position.set(10, 1, 7);
  rectCyan.lookAt(4.5, 0, 0);
  const rectTail = new THREE.RectAreaLight("#70c8ff", 2.0, 12, 5.0);
  rectTail.position.set(8, -5, 7);
  rectTail.lookAt(5, -2, 0);
  scene.add(rectWhite, rectCyan, rectTail);

  const composer = new EffectComposer(
    renderer,
    new THREE.WebGLRenderTarget(2, 2, {
      type: THREE.HalfFloatType,
      samples: small ? 2 : 4,
    }),
  );
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(2, 2),
    small ? 0.12 : 0.14,
    0.42,
    0.95,
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let visible = true;
  let contextLost = false;
  let hasSize = false;

  const layout = () => {
    const w = container.clientWidth;
    const h = container.clientHeight;
    hasSize = w > 0 && h > 0;
    if (!hasSize) return;
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const worldW = DESIGN_H * (w / h);
    const k = w / h >= 1.2 ? Math.min(worldW / DESIGN_W, 1) : 0.7;
    group.scale.setScalar(k);
    group.position.set(
      worldW / 2 - (k * DESIGN_W) / 2,
      DESIGN_H / 2 - (k * DESIGN_H) / 2 + 0.04 * k,
      0,
    );
  };

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf = 0;
  let last = 0;
  let disposed = false;

  const draw = (time: number) => {
    if (disposed || contextLost || !hasSize) return;
    const t = time / 1000;
    rectWhite.position.x = 5 + Math.sin(t * 0.35) * 1.4;
    rectCyan.position.y = 1 + Math.cos(t * 0.28) * 1.2;
    group.rotation.z = Math.sin(t * 0.18) * 0.007;
    composer.render();
  };

  const schedule = () => {
    if (disposed || reduce || raf || document.hidden || !visible || !hasSize || contextLost) return;
    raf = requestAnimationFrame(loop);
  };

  const pause = () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  const loop = (time: number) => {
    raf = 0;
    if (disposed || document.hidden || !visible || !hasSize || contextLost) return;
    if (time - last >= 1000 / 45) {
      last = time;
      draw(time);
    }
    schedule();
  };

  const onVisibility = () => {
    if (document.hidden) pause();
    else {
      last = performance.now();
      if (reduce) draw(0);
      else schedule();
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  const io = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? true;
    if (!visible) pause();
    else if (reduce) draw(0);
    else schedule();
  });
  io.observe(container);

  const ro = new ResizeObserver(() => {
    layout();
    if (!hasSize) pause();
    else if (reduce) draw(0);
    else {
      draw(performance.now());
      schedule();
    }
  });
  ro.observe(container);

  const onLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
    pause();
  };
  const onRestored = () => {
    contextLost = false;
    layout();
    if (reduce) draw(0);
    else schedule();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  layout();
  draw(0);
  if (!reduce) schedule();

  return {
    dispose() {
      disposed = true;
      pause();
      document.removeEventListener("visibilitychange", onVisibility);
      io.disconnect();
      ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      geometries.forEach((g) => g.dispose());
      extraDisposables.forEach((d) => d.dispose());
      [material, bg, envTex, composer, bloom].forEach((d) => d.dispose());
      renderer.dispose();
    },
  };
}

/* ------------------------------------------------------------------ */
/* Logo: glossy silver-to-blue curved "W" with clean bevels           */
/* ------------------------------------------------------------------ */

function buildWLogoGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-3.15, 0.95);
  shape.quadraticCurveTo(-2.75, 1.12, -2.25, 0.92);
  shape.lineTo(-1.32, -0.68);
  shape.quadraticCurveTo(-0.72, 0.42, -0.22, 0.98);
  shape.quadraticCurveTo(0.08, 1.18, 0.35, 0.88);
  shape.lineTo(1.28, -0.68);
  shape.lineTo(2.28, 0.85);
  shape.quadraticCurveTo(2.75, 1.18, 3.22, 1.05);
  shape.quadraticCurveTo(2.88, 0.68, 2.55, 0.12);
  shape.lineTo(1.58, -1.28);
  shape.quadraticCurveTo(1.25, -1.52, 0.92, -1.22);
  shape.lineTo(0.05, 0.28);
  shape.lineTo(-0.98, -1.25);
  shape.quadraticCurveTo(-1.32, -1.52, -1.65, -1.22);
  shape.lineTo(-2.72, 0.48);
  shape.quadraticCurveTo(-3.0, 0.82, -3.15, 0.95);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.28,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 10,
    curveSegments: 48,
  });
  geo.center();

  const pos = geo.getAttribute("position");
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const curveZ = 0.22 * Math.sin(x * 0.9) + 0.16 * Math.cos(y * 1.15);
    pos.setZ(i, z + curveZ);
    uvs[i * 2] = (x + 3.3) / 6.6;
    uvs[i * 2 + 1] = Math.min(1, Math.max(0, (z + 0.26) / 0.52));
  }
  pos.needsUpdate = true;
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function createLogo(canvas: HTMLCanvasElement, container: HTMLElement): SceneHandle {
  ensureRectAreaInit();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    premultipliedAlpha: true,
  });
  const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 2) * 1.25, 3);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const envTex = buildEnvironment(renderer, "chrome");
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(22, 1.85, 0.1, 100);
  camera.position.set(0, 0, 10.4);

  const geo = buildWLogoGeometry();
  const mat = chromeMaterial();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.set(0.18, -0.22, -0.03);
  scene.add(mesh);

  const rectTop = new THREE.RectAreaLight("#ffffff", 4.5, 12, 3.0);
  rectTop.position.set(-1, 7, 5);
  rectTop.lookAt(0, 0, 0);
  const key = new THREE.PointLight("#e4f5ff", 5, 40, 1.5);
  key.position.set(-4, 6, 7);
  const rim = new THREE.PointLight("#1f6bff", 28, 40, 1.5);
  rim.position.set(3, -5, 6);
  scene.add(rectTop, key, rim);

  let disposed = false;
  let contextLost = false;

  const resize = () => {
    if (disposed || contextLost) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (w <= 0 || h <= 0) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  };

  const onLost = (e: Event) => {
    e.preventDefault();
    contextLost = true;
  };
  const onRestored = () => {
    contextLost = false;
    resize();
  };
  canvas.addEventListener("webglcontextlost", onLost);
  canvas.addEventListener("webglcontextrestored", onRestored);

  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  return {
    dispose() {
      disposed = true;
      ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      geo.dispose();
      mat.dispose();
      envTex.dispose();
      renderer.dispose();
    },
  };
}
