import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  Radio,
  Server,
  ShieldAlert,
  Sparkles,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import type { AuthSessionUser, ManageableGuild } from "@shared/types";
import { guildIconUrl, guildInitials, userAvatarUrl } from "../lib/format";

export type DashboardSection =
  | "overview"
  | "streams"
  | "embeds"
  | "tickets"
  | "community"
  | "gateway";

const NAV_ITEMS: Array<{
  id: DashboardSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "streams", label: "Stream Alerts", icon: Radio },
  { id: "embeds", label: "Embed Composer", icon: Sparkles },
  { id: "tickets", label: "Tickets & Mod", icon: ShieldAlert },
  { id: "community", label: "Community Tools", icon: Wrench },
  { id: "gateway", label: "Gateway Server", icon: Server },
];

export function Layout({
  user,
  guild,
  section,
  onNavigateSection,
  onSwitchGuild,
  onLogout,
  children,
}: {
  user: AuthSessionUser;
  guild: ManageableGuild;
  section: DashboardSection;
  onNavigateSection: (section: DashboardSection) => void;
  onSwitchGuild: () => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const gIcon = guildIconUrl(guild.id, guild.icon);
  const uAvatar = userAvatarUrl(user.id, user.avatar);
  const displayUser = user.globalName ?? user.username;

  const handleNav = (id: DashboardSection) => {
    onNavigateSection(id);
    setDrawerOpen(false);
  };

  return (
    <div className="app-shell">
      <div className="mobile-topbar">
        <div className="row">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Open menu"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={20} />
          </button>
          <span className="brand-title">{guild.name}</span>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onSwitchGuild}
        >
          Servers
        </button>
      </div>

      <div
        className={`sidebar-backdrop ${drawerOpen ? "open" : ""}`}
        onClick={() => setDrawerOpen(false)}
      />

      <aside className={`sidebar ${drawerOpen ? "open" : ""}`}>
        <div className="row-between">
          <div className="brand-row">
            <div className="brand-mark">
              <Zap size={18} />
            </div>
            <div>
              <span className="brand-title">Matthew's Bot</span>
              <span className="brand-sub">Control Deck</span>
            </div>
          </div>
          {drawerOpen ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Close menu"
              onClick={() => setDrawerOpen(false)}
            >
              <X size={18} />
            </button>
          ) : null}
        </div>

        <button
          type="button"
          className="guild-switcher"
          onClick={onSwitchGuild}
          title="Switch Discord server"
        >
          <div className="guild-switcher-left">
            <div className="guild-avatar">
              {gIcon ? <img src={gIcon} alt="" /> : guildInitials(guild.name)}
            </div>
            <span className="guild-name-trunc">{guild.name}</span>
          </div>
          <ChevronDown size={15} color="#a1a8c2" />
        </button>

        <nav className="nav-list" aria-label="Dashboard sections">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`nav-link ${section === item.id ? "active" : ""}`}
                onClick={() => handleNav(item.id)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip">
            <div className="user-chip-left">
              {uAvatar ? (
                <img src={uAvatar} alt="" className="user-avatar" />
              ) : (
                <div className="user-avatar">
                  {displayUser.slice(0, 1).toUpperCase()}
                </div>
              )}
              <span className="user-name">{displayUser}</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onLogout}
              aria-label="Log out"
              title="Log out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main-content">{children}</main>
    </div>
  );
}
