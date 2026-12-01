import { Logo3D } from "@/components/Logo3D";
import { RibbonBackdrop } from "@/components/RibbonBackdrop";

/* ---------- Logo: live 3D glass "W" (three.js, no image) ---------- */

export function LogoMark({ className }: { className?: string }) {
  return <Logo3D className={className} />;
}

export function Brand() {
  return (
    <div className="flex items-center gap-2.5 md:gap-4">
      <LogoMark />
      <span className="text-xl leading-none font-bold tracking-[-0.03em] [text-shadow:0_2px_10px_rgba(0,0,0,0.35)] md:text-[2rem]">
        WebMasterStudio
      </span>
    </div>
  );
}

/* ---------- Background: live 3D crystal ribbon (three.js, no image) ---------- */

export function Ribbon({ className }: { className?: string }) {
  return (
    <div
      className={className ?? "pointer-events-none absolute inset-0 z-0 select-none opacity-50 sm:opacity-70 lg:opacity-100"}
      aria-hidden="true"
    >
      <RibbonBackdrop />
    </div>
  );
}
