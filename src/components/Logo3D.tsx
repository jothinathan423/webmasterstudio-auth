"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The glossy 3D "W" mark, rendered live with three.js.
 * Creates a fresh <canvas> per effect run so Next.js Activity / router-cache
 * re-mounts never reuse a lost WebGL context.
 */
export function Logo3D({ className }: { className?: string }) {
  const wrap = useRef<HTMLSpanElement>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const container = wrap.current;
    if (!container) return;

    let cancelled = false;
    let dispose: (() => void) | undefined;

    const canvas = document.createElement("canvas");
    canvas.className = "pointer-events-none absolute inset-0 block h-full w-full opacity-0 transition-opacity duration-500";
    container.appendChild(canvas);

    const start = async () => {
      try {
        const { createLogo } = await import("@/lib/three/scenes");
        if (cancelled) {
          canvas.remove();
          return;
        }
        const handle = createLogo(canvas, container);
        dispose = handle.dispose;
        requestAnimationFrame(() => {
          if (!cancelled) {
            setFallback(false);
            canvas.classList.remove("opacity-0");
            canvas.classList.add("opacity-100");
          }
        });
      } catch {
        canvas.remove();
        if (!cancelled) setFallback(true);
      }
    };

    start();

    return () => {
      cancelled = true;
      dispose?.();
      canvas.remove();
    };
  }, []);

  return (
    <span
      ref={wrap}
      role="img"
      aria-label="WebMasterStudio logo"
      className={`relative inline-block aspect-[1.85/1] shrink-0 drop-shadow-[0_0_10px_rgba(70,150,255,0.55)] ${className ?? "h-7 md:h-11"}`}
    >
      {fallback && (
        <svg viewBox="0 0 66 36" fill="none" className="absolute inset-0 h-full w-full" aria-hidden="true">
          <path d="M4 5 L17 31 L33 9 L49 31 L62 5" stroke="#8fc4ff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  );
}
