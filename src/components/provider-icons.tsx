import {
  siApple,
  siBitbucket,
  siDiscord,
  siFacebook,
  siGithub,
  siKakaotalk,
  siLine,
  siNotion,
  siSpotify,
  siTwitch,
  siX,
} from "simple-icons";

type IconProps = { className?: string };
type SimpleIconData = { path: string };

/** One-colour brand glyph from Simple Icons (CC0). Dark brand colours are drawn white so they read on the navy glass. */
function Glyph({ icon, color, className }: { icon: SimpleIconData; color: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill={color} className={className} aria-hidden="true">
      <path d={icon.path} />
    </svg>
  );
}

/** Rounded badge with a Simple Icons glyph inside, for brands whose mark is normally shown on a coloured tile. */
function Badge({
  icon,
  bg,
  fg = "#fff",
  className,
}: {
  icon: SimpleIconData;
  bg: string;
  fg?: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill={bg} />
      <g transform="translate(5 5) scale(0.583)" fill={fg}>
        <path d={icon.path} />
      </g>
    </svg>
  );
}

export const AppleIcon = ({ className }: IconProps) => <Glyph icon={siApple} color="#ffffff" className={className} />;
export const XIcon = ({ className }: IconProps) => <Glyph icon={siX} color="#ffffff" className={className} />;
export const GitHubIcon = ({ className }: IconProps) => <Glyph icon={siGithub} color="#ffffff" className={className} />;
export const DiscordBrandIcon = ({ className }: IconProps) => (
  <Glyph icon={siDiscord} color="#5865F2" className={className} />
);
export const BitbucketIcon = ({ className }: IconProps) => (
  <Glyph icon={siBitbucket} color="#2684FF" className={className} />
);
export const SpotifyIcon = ({ className }: IconProps) => <Badge icon={siSpotify} bg="#1ED760" fg="#0b1a10" className={className} />;
export const TwitchIcon = ({ className }: IconProps) => <Glyph icon={siTwitch} color="#9146FF" className={className} />;
export const FacebookIcon = ({ className }: IconProps) => <Badge icon={siFacebook} bg="#ffffff" fg="#0866FF" className={className} />;
export const ZoomIcon = ({ className }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="12" fill="#0B5CFF" />
    <rect x="4.6" y="8" width="9.2" height="8" rx="2" fill="#fff" />
    <path d="M15.4 10.6 19.6 8v8l-4.2-2.6z" fill="#fff" />
  </svg>
);
export const KakaoIcon = ({ className }: IconProps) => <Glyph icon={siKakaotalk} color="#FFCD00" className={className} />;
export const LineIcon = ({ className }: IconProps) => <Glyph icon={siLine} color="#06C755" className={className} />;
export const NotionIcon = ({ className }: IconProps) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="2" y="2" width="20" height="20" rx="3" fill="#ffffff" />
    <g transform="translate(4.2 4.2) scale(0.65)" fill="#000">
      <path d={siNotion.path} />
    </g>
  </svg>
);

/* The following three brands are not in Simple Icons, so they are drawn here. */

export function LinkedInIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="1" y="1" width="22" height="22" rx="3.2" fill="#0A66C2" />
      <rect x="4.6" y="9.4" width="3" height="9.6" fill="#fff" />
      <circle cx="6.1" cy="6.2" r="1.8" fill="#fff" />
      <path
        fill="#fff"
        d="M10.2 9.4h2.9v1.3c.5-.9 1.6-1.6 3.1-1.6 3 0 3.6 2 3.6 4.5V19h-3v-4.7c0-1.1 0-2.5-1.5-2.5s-1.7 1.2-1.7 2.4V19h-3z"
      />
    </svg>
  );
}

export function SlackIcon({ className }: IconProps) {
  // Four-colour pinwheel: each colour is one long pill plus one small round knob.
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <rect x="14.2" y="1.6" width="3.2" height="8" rx="1.6" fill="#36C5F0" />
      <circle cx="19.6" cy="3.2" r="1.6" fill="#36C5F0" />
      <rect x="14" y="14.2" width="8" height="3.2" rx="1.6" fill="#2EB67D" />
      <circle cx="20.8" cy="19.6" r="1.6" fill="#2EB67D" />
      <rect x="6.6" y="14" width="3.2" height="8" rx="1.6" fill="#ECB22E" />
      <circle cx="4.4" cy="20.8" r="1.6" fill="#ECB22E" />
      <rect x="2" y="6.6" width="8" height="3.2" rx="1.6" fill="#E01E5A" />
      <circle cx="3.2" cy="4.4" r="1.6" fill="#E01E5A" />
    </svg>
  );
}

export function FigmaIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path fill="#F24E1E" d="M8 1h4v7H8a3.5 3.5 0 0 1 0-7z" />
      <path fill="#FF7262" d="M12 1h4a3.5 3.5 0 0 1 0 7h-4z" />
      <path fill="#A259FF" d="M8 8h4v7H8a3.5 3.5 0 0 1 0-7z" />
      <circle cx="15.5" cy="11.5" r="3.5" fill="#1ABCFE" />
      <path fill="#0ACF83" d="M8 15h4v3.5A3.5 3.5 0 1 1 8 15z" />
    </svg>
  );
}

export function AmazonIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <text x="12" y="15.5" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fontSize="20" fill="#fff">
        a
      </text>
      <path d="M4 17.6c4.6 2.6 11 2.8 16.2-.2" fill="none" stroke="#FF9900" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M18.4 15.6l2.2 1.6-2.4 1.4" fill="none" stroke="#FF9900" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
