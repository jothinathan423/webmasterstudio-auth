"use client";

import { useEffect, useRef } from "react";

/**
 * Full-screen 3D glass ribbon rendered live with three.js, so it is sharp at any
 * screen size and pixel density. A fresh <canvas> is created per effect run so
 * Next.js Activity / router-cache re-mounts never reuse a lost WebGL context.
 */
export function RibbonBackdrop() {
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = wrap.current;
    if (!container) return;

    let cancelled = false;
    let dispose: (() => void) | undefined;

    const canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full opacity-0 transition-opacity duration-700";
    container.appendChild(canvas);

    const start = async () => {
      try {
        const { createBackdrop } = await import("@/lib/three/scenes");
        if (cancelled) {
          canvas.remove();
          return;
        }
        const handle = createBackdrop(canvas, container);
        dispose = handle.dispose;
        requestAnimationFrame(() => {
          if (!cancelled) {
            canvas.classList.remove("opacity-0");
            canvas.classList.add("opacity-100");
          }
        });
      } catch {
        // No WebGL or context failure: remove canvas so CSS body gradient stays cleanly
        canvas.remove();
      }
    };

    start();

    return () => {
      cancelled = true;
      dispose?.();
      canvas.remove();
    };
  }, []);

  return <div ref={wrap} className="absolute inset-0 overflow-hidden" />;
}
