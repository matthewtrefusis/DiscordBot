import { useCallback, useEffect, useState } from "react";
import type {
  AuthMeResponse,
  DiscordGuildMeta,
  GuildOverviewResponse,
  ManageableGuild,
} from "@shared/types";
import { api } from "./lib/api";
import { Layout, type DashboardSection } from "./components/Layout";
import { ToastStack, type ToastMessage } from "./components/Toast";
import { LandingPage } from "./pages/LandingPage";
import { GuildPickerPage } from "./pages/GuildPickerPage";
import { OverviewPage } from "./pages/OverviewPage";
import { StreamsPage } from "./pages/StreamsPage";
import { EmbedsPage } from "./pages/EmbedsPage";
import { TicketsReportsPage } from "./pages/TicketsReportsPage";
import { CommunityToolsPage } from "./pages/CommunityToolsPage";
import { GatewayPage } from "./pages/GatewayPage";
import { AppealFormPage } from "./pages/AppealFormPage";

const EMPTY_META: DiscordGuildMeta = {
  channels: [],
  voiceChannels: [],
  categories: [],
  roles: [],
};

function parseRoute(): {
  view: "landing" | "guilds" | "dashboard" | "appeal";
  guildId: string | null;
  section: DashboardSection;
} {
  const path = window.location.pathname;
  const appealMatch = /^\/appeal\/(\d{17,20})\/?$/.exec(path);
  if (appealMatch) {
    return { view: "appeal", guildId: appealMatch[1], section: "overview" };
  }
  const dashMatch = /^\/guilds\/(\d{17,20})(?:\/(overview|streams|embeds|tickets|community|gateway))?/.exec(
    path,
  );
  if (dashMatch) {
    return {
      view: "dashboard",
      guildId: dashMatch[1],
      section: (dashMatch[2] as DashboardSection | undefined) ?? "overview",
    };
  }
  if (path.startsWith("/guilds")) {
    return { view: "guilds", guildId: null, section: "overview" };
  }
  return { view: "landing", guildId: null, section: "overview" };
}

export function App() {
  const [auth, setAuth] = useState<AuthMeResponse | null>(null);
  const [route, setRoute] = useState(parseRoute);
  const [guilds, setGuilds] = useState<ManageableGuild[]>([]);
  const [guildsLoading, setGuildsLoading] = useState(false);

  const [overview, setOverview] = useState<GuildOverviewResponse | null>(null);
  const [meta, setMeta] = useState<DiscordGuildMeta>(EMPTY_META);
  const [dashLoading, setDashLoading] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((kind: "success" | "error", text: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, "", path);
    setRoute(parseRoute());
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    void api
      .authMe()
      .then((res) => {
        setAuth(res);
        if (res.authenticated && window.location.pathname === "/") {
          navigate("/guilds");
        }
      })
      .catch(() => {
        setAuth({
          authenticated: false,
          user: null,
          oauthConfigured: false,
          botClientId: null,
        });
      });
  }, [navigate]);

  const loadGuilds = useCallback(
    async (refresh = false) => {
      setGuildsLoading(true);
      try {
        const res = await api.listGuilds(refresh);
        setGuilds(res.guilds);
      } catch (error) {
        notify("error", error instanceof Error ? error.message : "Could not load servers.");
      } finally {
        setGuildsLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    if (auth?.authenticated && route.view !== "appeal") {
      void loadGuilds(false);
    }
  }, [auth?.authenticated, route.view, loadGuilds]);

  const loadDashboard = useCallback(
    async (guildId: string, refreshMeta = false) => {
      setDashLoading(true);
      try {
        const [ov, guildMeta] = await Promise.all([
          api.getOverview(guildId),
          api.getGuildMeta(guildId, refreshMeta).catch(() => EMPTY_META),
        ]);
        setOverview(ov);
        setMeta(guildMeta);
      } catch (error) {
        notify("error", error instanceof Error ? error.message : "Failed to load dashboard.");
      } finally {
        setDashLoading(false);
      }
    },
    [notify],
  );

  useEffect(() => {
    if (auth?.authenticated && route.view === "dashboard" && route.guildId) {
      void loadDashboard(route.guildId, false);
    }
  }, [auth?.authenticated, route.view, route.guildId, loadDashboard]);

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setAuth((prev) =>
      prev ? { ...prev, authenticated: false, user: null } : null,
    );
    setGuilds([]);
    setOverview(null);
    navigate("/");
  };

  const handleLogoutStay = async () => {
    await api.logout().catch(() => {});
    setAuth((prev) =>
      prev ? { ...prev, authenticated: false, user: null } : null,
    );
    setGuilds([]);
    setOverview(null);
  };

  if (!auth) {
    return (
      <div className="center-screen">
        <div className="spinner" />
      </div>
    );
  }

  const authError = new URLSearchParams(window.location.search).get("auth") === "error";

  if (route.view === "appeal" && route.guildId) {
    return (
      <>
        <AppealFormPage
          guildId={route.guildId}
          auth={auth}
          authError={authError}
          onLogoutStay={handleLogoutStay}
          notify={notify}
        />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  if (!auth.authenticated || !auth.user) {
    return (
      <>
        <LandingPage
          oauthConfigured={auth.oauthConfigured}
          authError={authError}
        />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  if (route.view !== "dashboard" || !route.guildId) {
    return (
      <>
        <GuildPickerPage
          user={auth.user}
          guilds={guilds}
          loading={guildsLoading}
          onRefresh={() => void loadGuilds(true)}
          onSelectGuild={(guild) => navigate(`/guilds/${guild.id}/overview`)}
          onLogout={() => void handleLogout()}
        />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const activeGuild: ManageableGuild = guilds.find((g) => g.id === route.guildId) ?? {
    id: route.guildId,
    name: `Server ${route.guildId.slice(-4)}`,
    icon: null,
    owner: false,
    permissions: "32",
    botInstalled: true,
    inviteUrl: null,
  };

  const reloadOverview = async () => {
    if (!route.guildId) return;
    const ov = await api.getOverview(route.guildId);
    setOverview(ov);
  };

  const refreshMeta = async () => {
    if (!route.guildId) return;
    try {
      const fresh = await api.getGuildMeta(route.guildId, true);
      setMeta(fresh);
      notify("success", "Synced live channels and roles from Discord.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not sync channels.");
    }
  };

  return (
    <>
      <Layout
        user={auth.user}
        guild={activeGuild}
        section={route.section}
        onNavigateSection={(sec) => navigate(`/guilds/${route.guildId}/${sec}`)}
        onSwitchGuild={() => navigate("/guilds")}
        onLogout={() => void handleLogout()}
      >
        {dashLoading || !overview ? (
          <div className="center-screen" style={{ minHeight: 360 }}>
            <div className="spinner" />
          </div>
        ) : route.section === "overview" ? (
          <OverviewPage
            key={route.guildId}
            guildId={route.guildId}
            overview={overview}
            meta={meta}
            onReload={reloadOverview}
            onRefreshMeta={refreshMeta}
            notify={notify}
          />
        ) : route.section === "streams" ? (
          <StreamsPage
            key={route.guildId}
            guildId={route.guildId}
            config={overview.config}
            meta={meta}
            onConfigSaved={reloadOverview}
            notify={notify}
          />
        ) : route.section === "embeds" ? (
          <EmbedsPage
            key={route.guildId}
            guildId={route.guildId}
            meta={meta}
            onChanged={reloadOverview}
            notify={notify}
          />
        ) : route.section === "tickets" ? (
          <TicketsReportsPage
            key={route.guildId}
            guildId={route.guildId}
            config={overview.config}
            meta={meta}
            onChanged={reloadOverview}
            notify={notify}
          />
        ) : route.section === "community" ? (
          <CommunityToolsPage
            key={route.guildId}
            guildId={route.guildId}
            meta={meta}
            onChanged={reloadOverview}
            notify={notify}
          />
        ) : (
          <GatewayPage
            key={route.guildId}
            guildId={route.guildId}
            config={overview.config}
            meta={meta}
            onChanged={reloadOverview}
            notify={notify}
          />
        )}
      </Layout>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </>
  );
}
