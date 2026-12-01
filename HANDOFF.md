# 3D / Three.js Handoff

## Requests for Claude

1. **`/dashboard` `isSigningOut` stale state across client navigations (`src/app/dashboard/page.tsx`):**
   - During automated sign-in → `/dashboard` → sign-out → sign-in testing, on the **2nd sign-in** `/dashboard` mounted with both `Sign out` buttons already disabled in `"Signing out…"` state (Next.js 16 `<Activity>` / client-router cache preserves component state across visits).
   - Please reset `isSigningOut` (e.g. `setIsSigningOut(false)` after navigation or on session/visibility change) so repeated sign-in → sign-out cycles work without a full page reload.

---

## What Changed

- **`src/components/RibbonBackdrop.tsx` & `src/components/Logo3D.tsx`:**
  - Create a fresh `<canvas>` via `document.createElement("canvas")` inside `useEffect` and remove it on cleanup so Next.js `<Activity>` / router-cache re-mounts never reuse a dead WebGL context.
  - Reveal (`opacity-100`) only after the renderer and first frame succeed; on WebGL failure, remove the canvas (leaving CSS gradient on `/` and SVG `W` fallback on `Logo3D`).
- **`src/lib/three/scenes.ts`:**
  - Removed `renderer.forceContextLoss()` from `dispose()`, added `webglcontextlost` (`preventDefault`) / `webglcontextrestored` handlers, and added `IntersectionObserver` + `ResizeObserver` (`w > 0 && h > 0`) + `visibilitychange` pausing.
  - Sized the drawing buffer from `container.clientWidth` × `container.clientHeight` with capped DPR (`<=2` desktop, `<=1.5` phone).
  - Replaced `dustDotTexture` / pinpoint `PointLight`s with soft `RectAreaLight`s; widened valley radii with clean V-fold creases (`0.65 * Math.PI`, `halfWidth = 0.026`); spread the tail twist (`halfWidth = 0.095`) into a smooth half-turn; extended the tail smoothly off the bottom-right viewport.
- **`src/lib/three/glass.ts`:**
  - Upgraded `softStripTexture` to `512×128` with `pmrem` blur `0.075` (eliminating stair-stepping and polygon reflections); lowered attenuation (`attenuationDistance: 14.0`, `transmission: 0.985`, `thickness: 0.28`) so Peak 3, tail, and tail-end stay clear crystal glass; added `leftTipFold` white highlight on the diagonal left tip; tuned `chromeMaterial()` for the silver-white to royal-blue (`#2f7bff`) `W` logo.

---

## Acceptance Checklist

- **[PARTIAL — blocked on Claude's `isSigningOut` bug] A1 (Login → Logout at `1440x900`):** Cycle 1 + Back button + repeated sign-out passed with **0 console errors**, ribbon (`1440×900`, `opacity: 1`) & logo (`215×117`, `opacity: 1`) visible, and `body` background `rgb(3, 12, 36)` (never white). Cycle 2+ `Sign out` button on `/dashboard` is stuck disabled in `"Signing out…"` (see `Requests for Claude`).
- **[PASS on Back + 1x cycle] A2 (`390x844` & Back button):** `0` console errors; Back button after sign-out redirected to `/` with both canvases visible (`opacity: 1`).
- **[PASS] A3 (Hard reload on `/` and `/dashboard`):** `0` console errors; 3D ribbon & logo visible on `/`, 3D logo visible on `/dashboard`.
- **[PASS] A4 (Canvas count across navigations):** Always `2` canvases on `/` (`1` ribbon + `1` logo) and `1` canvas on `/dashboard` — never grows.
- **[PASS] A5 (`forceContextLoss` & new canvas per mount):** Removed `forceContextLoss()` from `dispose()`; fresh `<canvas>` created per effect mount and removed on cleanup.
- **[PASS] B1–B8 (Ribbon vs `bg_ribbon_exact.jpg`):**
  - **B1:** Clean V-fold creases at both valleys; no oval/teardrop loops.
  - **B2:** `512×128` soft strips + `0.075` PMREM blur + wide `smoothstep` eliminated stair-stepped patches.
  - **B3:** Peak 3 and upper tail render as clear crystal glass with cyan-white glints.
  - **B4:** Tail twist (`halfWidth = 0.095`) renders as a smooth half-turn, no bow-tie pinch.
  - **B5:** Tail end carries glass refraction and `1–2px` white edges smoothly off the bottom-right.
  - **B6:** Diagonal left tip includes the small folded white face.
  - **B7:** Zero glitter dots, zero star sparkles, zero grey haze, zero fold bubbles.
  - **B8:** 100×100 background patch (`x=520..620, y=80..180`): rendered `#041130` (`rgb(4,17,48)`) vs target `#03122c` (`rgb(3,18,44)`).
- **[PASS] C (Logo at 4× zoom & real size):** Glossy silver-white to royal-blue `#2f7bff` `W` with smooth anti-aliased edges on both `/` and `/dashboard`.
- **[PASS] Viewports & No-Scroll:**
  - `1920x1080`: `docScrollH=1080/1080`, `2` canvases, card `(286.38, 271.55)` `1147.5×609.16`, `0` errors.
  - `1440x900`: `docScrollH=900/900`, `2` canvases, card `(46.38, 181.55)` `1147.5×609.16`, `0` errors.
  - `1280x720`: `docScrollH=720/720`, `2` canvases, card `(40.88, 120.97)` `1020.59×542.31`, `0` errors.
  - `390x844`: `docScrollH=844/844`, `2` canvases, card `(12.00, 137.64)` `366.00×608.73`, `0` errors.
  - `844x390`: `docScrollH=390/390`, `2` canvases, card `(118.25, 51.75)` `607.50×325.99`, `0` errors.
- **[PASS] `prefers-reduced-motion`:** Renders static frame (`opacity: 1`), `0` console errors.
- **[PASS] `tsc --noEmit` & `eslint`:** Both pass with `0` errors.

## Screenshots (`E:\Work-Project\Demo-Project\_mockups\`)

- `antigravity_final_1920.png`
- `antigravity_final_1440.png`
- `antigravity_final_1280.png`
- `antigravity_final_390.png`
- `antigravity_final_844x390.png`
- `antigravity_final_ribbon_zoom.png`
- `antigravity_final_tail_zoom.png`
- `antigravity_final_logo_zoom.png`
- `antigravity_final_logo_dashboard.png`
- `antigravity_final_after_signout_1440.png`
