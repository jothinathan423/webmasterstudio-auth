"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { Brand } from "@/components/Brand";
import { LogoutIcon } from "@/components/icons";

export type SidebarAdminOrg = { orgId: string; orgName: string };

type Props = {
  /** Which menu item is highlighted. */
  active: "dashboard" | "profile" | "admin";
  /** The admin entry to highlight when active === "admin". */
  activeOrgId?: string;
  displayName: string;
  adminOrgs: SidebarAdminOrg[];
  /** On the dashboard these act in place; on other pages they are omitted and the items become links to the dashboard. */
  onDashboard?: () => void;
  onProfile?: () => void;
  onSignOut: () => void;
  leaving: boolean;
  /** False while the account is still loading (Profile is disabled until then). */
  loaded: boolean;
};

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

const itemBase = "flex flex-1 items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-bold transition focus-visible:outline-2 focus-visible:outline-sky-glow md:flex-none";
const itemOn = "bg-white/15 text-white";
const itemOff = "text-white/90 hover:bg-white/10";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

/** The left menu shared by the dashboard and the company admin panel. */
export function DashboardSidebar({ active, activeOrgId, displayName, adminOrgs, onDashboard, onProfile, onSignOut, leaving, loaded }: Props) {
  // Normal text sizes for these pages (the sign-in page uses a fit-to-screen size instead).
  useEffect(() => {
    document.documentElement.classList.add("dashboard-page");
    return () => document.documentElement.classList.remove("dashboard-page");
  }, []);

  const dashboardIcon = (
    <Icon>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </Icon>
  );
  const profileIcon = (
    <Icon>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" />
    </Icon>
  );

  return (
    <aside className="glass-card flex shrink-0 flex-col gap-4 rounded-3xl p-4 backdrop-blur-md md:w-72 md:p-5">
      <Brand compact />

      <nav aria-label="Dashboard menu" className="flex flex-row gap-2 md:flex-1 md:flex-col">
        {onDashboard ? (
          <button type="button" onClick={onDashboard} aria-current={active === "dashboard" ? "page" : undefined} className={`${itemBase} ${active === "dashboard" ? itemOn : itemOff}`}>
            {dashboardIcon}
            Dashboard
          </button>
        ) : (
          <Link href="/dashboard" className={`${itemBase} ${itemOff}`}>
            {dashboardIcon}
            Dashboard
          </Link>
        )}

        {onProfile ? (
          <button type="button" disabled={!loaded} onClick={onProfile} aria-haspopup="dialog" className={`${itemBase} ${active === "profile" ? itemOn : itemOff} disabled:opacity-60`}>
            {profileIcon}
            Profile
          </button>
        ) : (
          <Link href="/dashboard?profile=1" className={`${itemBase} ${itemOff}`}>
            {profileIcon}
            Profile
          </Link>
        )}

        {adminOrgs.map((o) => {
          const on = active === "admin" && o.orgId === activeOrgId;
          return (
            <Link
              key={`nav-admin-${o.orgId}`}
              href={`/org/${encodeURIComponent(o.orgId)}`}
              aria-current={on ? "page" : undefined}
              className={`${itemBase} ${on ? itemOn : itemOff}`}
            >
              <Icon>
                <path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h6" />
              </Icon>
              <span className="truncate">Admin panel</span>
            </Link>
          );
        })}
      </nav>

      <div className="flex items-center gap-3 border-t border-white/15 pt-4">
        <div aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-b from-[#58e3f8] to-[#2f7bff] text-sm font-extrabold text-[#04203a]">
          {initials(displayName)}
        </div>
        <p className="min-w-0 flex-1 truncate text-sm font-bold text-white">{displayName}</p>
        <button
          type="button"
          onClick={onSignOut}
          disabled={leaving}
          aria-label="Sign out"
          title="Sign out"
          className="glass-btn grid h-10 w-10 shrink-0 place-items-center rounded-xl transition hover:border-white hover:brightness-125 focus-visible:outline-2 focus-visible:outline-sky-glow disabled:opacity-60"
        >
          <LogoutIcon className="h-4 w-4" />
        </button>
      </div>
    </aside>
  );
}
