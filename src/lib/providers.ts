import type { ComponentType } from "react";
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
import type { ProviderId } from "@/lib/client-auth";

export type ProviderConfig = {
  id: ProviderId;
  name: string;
  Icon: ComponentType<{ className?: string }>;
  /** Rendered at all. Disabled ones are hidden. */
  enabled: boolean;
  /** Which block of the sign-in card the button sits in. */
  group: "primary" | "more";
  /**
   * true  = this frontend has a real sign-in flow for the provider.
   * false = shown for layout only; clicking explains it is not set up and never signs anyone in.
   */
  connected: boolean;
};

/** Add or remove providers here. The order is the order on screen. */
export const providers: ProviderConfig[] = [
  { id: "google", name: "Google", Icon: GoogleIcon, enabled: true, group: "primary", connected: true },
  { id: "microsoft", name: "Microsoft", Icon: MicrosoftIcon, enabled: true, group: "primary", connected: true },
  { id: "apple", name: "Apple", Icon: AppleIcon, enabled: true, group: "primary", connected: false },
  { id: "x", name: "X", Icon: XIcon, enabled: true, group: "primary", connected: false },

  { id: "linkedin", name: "LinkedIn", Icon: LinkedInIcon, enabled: true, group: "more", connected: false },
  { id: "github", name: "GitHub", Icon: GitHubIcon, enabled: true, group: "more", connected: false },
  { id: "discord", name: "Discord", Icon: DiscordIcon, enabled: true, group: "more", connected: true },
  { id: "facebook", name: "Facebook", Icon: FacebookIcon, enabled: true, group: "more", connected: false },
  { id: "slack", name: "Slack", Icon: SlackIcon, enabled: true, group: "more", connected: false },
  { id: "zoom", name: "Zoom", Icon: ZoomIcon, enabled: true, group: "more", connected: false },
  { id: "figma", name: "Figma", Icon: FigmaIcon, enabled: true, group: "more", connected: false },
  { id: "notion", name: "Notion", Icon: NotionIcon, enabled: true, group: "more", connected: false },
  { id: "gitlab", name: "GitLab", Icon: GitLabIcon, enabled: true, group: "more", connected: true },
  { id: "bitbucket", name: "Bitbucket", Icon: BitbucketIcon, enabled: true, group: "more", connected: false },
  { id: "spotify", name: "Spotify", Icon: SpotifyIcon, enabled: true, group: "more", connected: false },
  { id: "twitch", name: "Twitch", Icon: TwitchIcon, enabled: true, group: "more", connected: false },
  { id: "kakao", name: "Kakao", Icon: KakaoIcon, enabled: true, group: "more", connected: false },
  { id: "amazon", name: "Amazon", Icon: AmazonIcon, enabled: true, group: "more", connected: false },
  { id: "line", name: "LINE", Icon: LineIcon, enabled: true, group: "more", connected: false },
];

export const providerName = (id: string): string => providers.find((p) => p.id === id)?.name ?? "that provider";
