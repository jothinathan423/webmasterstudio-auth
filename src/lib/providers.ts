import type { ComponentType } from "react";
import type { ProviderInfo } from "@/lib/auth-client";
import { DiscordIcon, GitLabIcon, GoogleIcon, MicrosoftIcon } from "@/components/icons";
import {
  AmazonIcon,
  AppleIcon,
  BitbucketIcon,
  FacebookIcon,
  FigmaIcon,
  GitHubIcon,
  KakaoIcon,
  LinkedInIcon,
  LineIcon,
  NotionIcon,
  SlackIcon,
  SpotifyIcon,
  TwitchIcon,
  XIcon,
  ZoomIcon,
} from "@/components/provider-icons";

export type ProviderConfig = {
  id: string;
  name: string;
  Icon: ComponentType<{ className?: string }>;
  /** Rendered at all. Disabled ones are hidden. */
  enabled: boolean;
  /** Which block of the sign-in card the button sits in. */
  group: "primary" | "more";
  /**
   * true  = this frontend/server has a real sign-in flow for the provider.
   * false = shown for layout only; clicking explains it is not set up and never signs anyone in.
   */
  connected: boolean;
};

/** Icon & layout metadata for all 19 providers in reference order. */
export const providers: ProviderConfig[] = [
  // The four configured providers: the large block at the top.
  { id: "google", name: "Google", Icon: GoogleIcon, enabled: true, group: "primary", connected: true },
  { id: "microsoft", name: "Microsoft", Icon: MicrosoftIcon, enabled: true, group: "primary", connected: true },
  { id: "gitlab", name: "GitLab", Icon: GitLabIcon, enabled: true, group: "primary", connected: true },
  { id: "discord", name: "Discord", Icon: DiscordIcon, enabled: true, group: "primary", connected: true },

  // "More options": shown in reference order; connected status is driven by GET /api/auth/providers.
  { id: "apple", name: "Apple", Icon: AppleIcon, enabled: true, group: "more", connected: false },
  { id: "x", name: "X", Icon: XIcon, enabled: true, group: "more", connected: false },
  { id: "linkedin", name: "LinkedIn", Icon: LinkedInIcon, enabled: true, group: "more", connected: false },
  { id: "github", name: "GitHub", Icon: GitHubIcon, enabled: true, group: "more", connected: false },
  { id: "facebook", name: "Facebook", Icon: FacebookIcon, enabled: true, group: "more", connected: false },
  { id: "slack", name: "Slack", Icon: SlackIcon, enabled: true, group: "more", connected: false },
  { id: "zoom", name: "Zoom", Icon: ZoomIcon, enabled: true, group: "more", connected: false },
  { id: "figma", name: "Figma", Icon: FigmaIcon, enabled: true, group: "more", connected: false },
  { id: "notion", name: "Notion", Icon: NotionIcon, enabled: true, group: "more", connected: false },
  { id: "bitbucket", name: "Bitbucket", Icon: BitbucketIcon, enabled: true, group: "more", connected: false },
  { id: "spotify", name: "Spotify", Icon: SpotifyIcon, enabled: true, group: "more", connected: false },
  { id: "twitch", name: "Twitch", Icon: TwitchIcon, enabled: true, group: "more", connected: false },
  { id: "kakao", name: "Kakao", Icon: KakaoIcon, enabled: true, group: "more", connected: false },
  { id: "amazon", name: "Amazon", Icon: AmazonIcon, enabled: true, group: "more", connected: false },
  { id: "line", name: "LINE", Icon: LineIcon, enabled: true, group: "more", connected: false },
];

export function mergeServerProviders(serverProviders: ProviderInfo[]): ProviderConfig[] {
  const byId = new Map(serverProviders.map((p) => [p.id, p]));
  return providers.map((p) => {
    const srv = byId.get(p.id);
    if (srv) {
      return {
        ...p,
        name: srv.name || p.name,
        group: srv.featured ? "primary" : "more",
        connected: srv.enabled,
      };
    }
    return {
      ...p,
      connected: false,
    };
  });
}

export const LIVE_PROVIDER_IDS = new Set(["google", "microsoft", "gitlab", "discord"]);

export const providerName = (id: string): string => providers.find((p) => p.id === id)?.name ?? (id || "that provider");
