import { ArrowRight, ExternalLink, LogOut, RefreshCw, Zap } from "lucide-react";
import type { AuthSessionUser, ManageableGuild } from "@shared/types";
import { guildIconUrl, guildInitials } from "../lib/format";
import { EmptyState } from "../components/EmptyState";

export function GuildPickerPage({
  user,
  guilds,
  loading,
  onRefresh,
  onSelectGuild,
  onLogout,
}: {
  user: AuthSessionUser;
  guilds: ManageableGuild[];
  loading: boolean;
  onRefresh: () => void;
  onSelectGuild: (guild: ManageableGuild) => void;
  onLogout: () => void;
}) {
  return (
    <div className="guild-grid-wrap">
      <header className="landing-nav" style={{ marginBottom: 34 }}>
        <div className="row">
          <div className="brand-mark">
            <Zap size={18} />
          </div>
          <div>
            <div className="brand-title">Matthew's Bot</div>
            <span className="brand-sub">
              Signed in as {user.globalName ?? user.username}
            </span>
          </div>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onRefresh}
            disabled={loading}
          >
            <RefreshCw size={14} />
            Refresh
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLogout}>
            <LogOut size={14} />
            Log out
          </button>
        </div>
      </header>

      <div className="page-header">
        <div>
          <h1 className="page-title">Choose a server</h1>
          <p className="page-subtitle">
            Showing servers where you hold Manage Server or Administrator permissions.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="card center-screen" style={{ minHeight: 220 }}>
          <div className="spinner" />
        </div>
      ) : guilds.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Zap size={20} />}
            title="No manageable servers found"
            description="Make sure you have Manage Server permission on at least one Discord server, then click Refresh."
            action={
              <button type="button" className="btn btn-secondary" onClick={onRefresh}>
                Refresh servers
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid-3">
          {guilds.map((guild) => {
            const icon = guildIconUrl(guild.id, guild.icon);
            return (
              <div key={guild.id} className="guild-card">
                <div className="row" style={{ flexWrap: "nowrap" }}>
                  <div className="guild-card-icon">
                    {icon ? <img src={icon} alt="" /> : guildInitials(guild.name)}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontWeight: 600,
                        fontSize: 15,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                      }}
                    >
                      {guild.name}
                    </div>
                    <div style={{ marginTop: 4 }}>
                      {guild.botInstalled ? (
                        <span className="badge badge-success">Bot active</span>
                      ) : (
                        <span className="badge badge-neutral">Not added</span>
                      )}
                    </div>
                  </div>
                </div>

                {guild.botInstalled ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => onSelectGuild(guild)}
                  >
                    Open Dashboard
                    <ArrowRight size={15} />
                  </button>
                ) : guild.inviteUrl ? (
                  <a
                    href={guild.inviteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-secondary"
                  >
                    Invite Bot
                    <ExternalLink size={14} />
                  </a>
                ) : (
                  <button type="button" className="btn btn-secondary" disabled>
                    Set Client ID to invite
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
