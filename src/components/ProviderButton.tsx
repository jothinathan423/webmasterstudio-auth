import type { ProviderConfig } from "@/lib/providers";

type Props = {
  provider: ProviderConfig;
  size: "large" | "compact";
  busy: boolean;
  /** Another sign-in is running, so every button is locked. */
  locked: boolean;
  onSelect: (provider: ProviderConfig) => void;
};

const SIZES = {
  large:
    "min-h-12 gap-2 rounded-xl px-2 text-sm md:min-h-[3.6rem] md:gap-3 md:rounded-[0.9rem] md:px-4 md:text-lg",
  compact:
    "min-h-10 gap-1.5 rounded-lg px-1.5 text-[0.72rem] md:min-h-[2.9rem] md:gap-2.5 md:rounded-xl md:px-3 md:text-[0.95rem]",
} as const;

const ICONS = {
  large: "h-5 w-5 md:h-6 md:w-6",
  compact: "h-[1.1rem] w-[1.1rem] md:h-[1.35rem] md:w-[1.35rem]",
} as const;

export function ProviderButton({ provider, size, busy, locked, onSelect }: Props) {
  const { name, Icon, connected } = provider;
  return (
    <button
      type="button"
      disabled={locked}
      // Providers without a flow stay focusable so the "not set up yet" message can be read, but are announced as unavailable.
      aria-disabled={!connected || undefined}
      onClick={() => onSelect(provider)}
      aria-label={`Continue with ${name}`}
      className={`glass-btn flex items-center justify-center font-bold tracking-[-0.02em] transition duration-200
        hover:-translate-y-px hover:border-white hover:brightness-125 hover:shadow-[0_0_18px_rgba(79,216,245,0.35)]
        active:translate-y-0 active:scale-[0.99]
        focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-glow
        disabled:cursor-not-allowed disabled:opacity-60 ${SIZES[size]}`}
    >
      <Icon className={`shrink-0 ${ICONS[size]}`} />
      <span className="truncate">{busy ? "Connecting…" : name}</span>
    </button>
  );
}
