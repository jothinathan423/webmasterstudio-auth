/* eslint-disable @next/next/no-img-element -- plain <img srcset> on purpose: pre-sized WebP files, no image-optimizer round trip */
import { preload } from "react-dom";

/*
 * Fast version (branch perf/image-background): the logo and the page background
 * are pre-rendered images instead of live three.js scenes. No WebGL, no 3D
 * library in the page bundle, nothing is drawn every frame, so the sign-in page
 * paints immediately and stays smooth on weak devices.
 *
 * The files are WebP, made from the 4K masters. Each screen downloads only the
 * width it needs (srcset), up to 3840 px for 4K displays.
 */

const BG_SRCSET = [1280, 1920, 2560, 3840].map((w) => `/images/bg-navy-${w}.webp ${w}w`).join(", ");
const LOGO_SRCSET = [160, 320, 480].map((w) => `/images/logo-w-${w}.webp ${w}w`).join(", ");

/* ---------- Logo: chrome-glass "W" ---------- */

export function LogoMark({ className }: { className?: string }) {
  return (
    <img
      src="/images/logo-w-320.webp"
      srcSet={LOGO_SRCSET}
      sizes="(min-width: 768px) 90px, 56px"
      width={480}
      height={260}
      alt="WebMasterStudio logo"
      decoding="async"
      className={`inline-block aspect-[1.85/1] w-auto shrink-0 drop-shadow-[0_0_10px_rgba(70,150,255,0.55)] ${className ?? "h-7 md:h-11 xl:h-[3.2rem]"}`}
    />
  );
}

export function Brand({ compact = false }: { compact?: boolean }) {
  // compact: a smaller logo + name that fits inside a narrow sidebar
  return (
    <div className={`flex min-w-0 items-center ${compact ? "gap-2" : "gap-2.5 md:gap-4"}`}>
      <LogoMark className={compact ? "h-8" : undefined} />
      <span
        className={`leading-none font-bold tracking-[-0.03em] [text-shadow:0_2px_10px_rgba(0,0,0,0.35)] ${
          compact ? "truncate text-lg" : "text-xl md:text-[2rem] xl:text-[2.25rem]"
        }`}
      >
        WebMasterStudio
      </span>
    </div>
  );
}

/* ---------- Background: crystal ribbon ---------- */

export function Ribbon({ className }: { className?: string }) {
  // Start downloading the right-sized background as early as possible.
  preload("/images/bg-navy-1920.webp", {
    as: "image",
    imageSrcSet: BG_SRCSET,
    imageSizes: "100vw",
    fetchPriority: "high",
  });

  return (
    <div
      className={className ?? "pointer-events-none absolute inset-0 z-0 overflow-hidden select-none"}
      aria-hidden="true"
    >
      <img
        src="/images/bg-navy-1920.webp"
        srcSet={BG_SRCSET}
        sizes="100vw"
        alt=""
        decoding="async"
        fetchPriority="high"
        className="h-full w-full object-cover object-right-top"
      />
    </div>
  );
}
