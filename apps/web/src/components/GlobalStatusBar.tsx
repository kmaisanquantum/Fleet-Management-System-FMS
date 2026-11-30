import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { globalApi, type GlobalSummary } from "../api/global";
import { useAuth } from "../context/AuthContext";
import { usePreferences } from "../context/PreferencesContext";

type ApiState = "checking" | "online" | "offline";

function StatusItem({
  label,
  value,
  tone,
  to,
}: {
  label: string;
  value: number | string;
  tone?: "critical" | "warning" | "muted";
  to?: string;
}) {
  const color =
    tone === "critical" ? "text-signal-red" : tone === "warning" ? "text-amber-400" : "text-ink-300";
  const content = (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span className="text-[10px] uppercase tracking-wide text-ink-500">{label}</span>
      <span className={`font-data text-xs font-semibold ${color}`}>{value}</span>
    </span>
  );
  return to ? (
    <Link to={to} className="transition-opacity hover:opacity-80">
      {content}
    </Link>
  ) : (
    content
  );
}

export default function GlobalStatusBar() {
  const { user } = useAuth();
  const { timezone } = usePreferences();
  const isClient = user?.role === "client_user";
  const [summary, setSummary] = useState<GlobalSummary | null>(null);
  const [apiState, setApiState] = useState<ApiState>("checking");
  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine);

  const load = useCallback(() => {
    globalApi
      .summary()
      .then((res) => setSummary(res.data))
      .catch(() => setSummary(null));
  }, []);

  const checkApi = useCallback(async () => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch("/health", { signal: controller.signal, cache: "no-store" });
      setApiState(res.ok ? "online" : "offline");
    } catch {
      setApiState("offline");
    } finally {
      window.clearTimeout(timeout);
    }
  }, []);

  useEffect(() => {
    load();
    void checkApi();
    const interval = window.setInterval(() => {
      load();
      void checkApi();
    }, 60_000);
    const onFocus = () => {
      load();
      void checkApi();
    };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [load, checkApi]);

  useEffect(() => {
    function online() {
      setBrowserOnline(true);
      void checkApi();
    }
    function offline() {
      setBrowserOnline(false);
    }
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
    };
  }, [checkApi]);

  const connected = browserOnline && apiState === "online";
  const updated = summary
    ? new Intl.DateTimeFormat("en-GB", {
        timeZone: timezone,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(new Date(summary.generatedAt))
    : null;

  return (
    <div className="flex items-center gap-4 overflow-x-auto py-0.5 text-[10px]">
      <span
        className={`inline-flex items-center gap-1.5 whitespace-nowrap ${
          connected ? "text-signal-green" : browserOnline ? "text-amber-400" : "text-signal-red"
        }`}
        title={apiState === "offline" ? "API health check failed" : undefined}
      >
        <span className={`beacon ${connected ? "beacon-green" : browserOnline ? "beacon-yellow" : "beacon-red"}`} />
        {connected ? "Online" : browserOnline ? "API unreachable" : "Offline"}
      </span>

      {summary ? (
        <>
          <StatusItem
            label="Critical"
            value={summary.exceptions.critical}
            tone={summary.exceptions.critical > 0 ? "critical" : "muted"}
            to={isClient ? "/telemetry" : "/exceptions?severity=critical&status=open"}
          />
          <StatusItem
            label="Warnings"
            value={summary.exceptions.warning}
            tone={summary.exceptions.warning > 0 ? "warning" : "muted"}
            to={isClient ? "/telemetry" : "/exceptions?severity=warning&status=open"}
          />
          <StatusItem
            label="Offline devices"
            value={summary.vehicles.offlineDevices}
            tone={summary.vehicles.offlineDevices > 0 ? "warning" : "muted"}
            to={isClient ? "/telemetry" : "/telemetry"}
          />
          <StatusItem
            label="Queued commands"
            value={summary.commands.pending}
            tone={summary.commands.pending > 0 ? "warning" : "muted"}
            to={isClient ? "/telemetry" : "/device-configurator"}
          />
          <StatusItem label="Unack. alerts" value={summary.alerts.unacknowledged} />
          {updated && (
            <span className="ml-auto whitespace-nowrap text-ink-500">
              Updated <span className="font-data">{updated}</span>
            </span>
          )}
        </>
      ) : (
        <span className="whitespace-nowrap text-ink-500">Status summary unavailable</span>
      )}
    </div>
  );
}
