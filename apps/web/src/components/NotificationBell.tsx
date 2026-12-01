import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { globalApi, type GlobalNotification } from "../api/global";
import { useAuth } from "../context/AuthContext";

const SEEN_KEY = "fms_notifications_seen_at";
const MARK_READ_EVENT = "fms:mark-notifications-read";

function nowStamp(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

function relativeTime(value: string): string {
  const parsed = new Date(value.includes("T") ? value : `${value.replace(" ", "T")}Z`).getTime();
  if (!Number.isFinite(parsed)) return value;
  const seconds = Math.max(0, Math.floor((Date.now() - parsed) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function severityDot(severity: string): string {
  if (severity === "critical") return "bg-signal-red";
  if (severity === "warning") return "bg-amber-400";
  return "bg-signal-green";
}

export default function NotificationBell() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isClient = user?.role === "client_user";
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<GlobalNotification[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [seenAt, setSeenAt] = useState(() => localStorage.getItem(SEEN_KEY) ?? "");
  const rootRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    globalApi
      .notifications()
      .then((res) => {
        setItems(res.data.items);
        setError(null);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Notifications unavailable"));
  }, []);

  useEffect(() => {
    load();
    const interval = window.setInterval(load, 60_000);
    window.addEventListener("focus", load);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", load);
    };
  }, [load]);

  useEffect(() => {
    function markAllRead() {
      const stamp = nowStamp();
      localStorage.setItem(SEEN_KEY, stamp);
      setSeenAt(stamp);
    }
    window.addEventListener(MARK_READ_EVENT, markAllRead);
    return () => window.removeEventListener(MARK_READ_EVENT, markAllRead);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const unread = items.filter((item) => item.created_at > seenAt).length;

  function markAllRead() {
    const stamp = nowStamp();
    localStorage.setItem(SEEN_KEY, stamp);
    setSeenAt(stamp);
  }

  function openItem(item: GlobalNotification) {
    setOpen(false);
    navigate(item.href);
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="relative flex h-9 w-9 items-center justify-center rounded-md border border-base-700 bg-base-900 text-ink-300 transition-colors hover:border-base-600 hover:text-ink-100"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}
        aria-expanded={open}
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.8}
            d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"
          />
        </svg>
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex min-w-[1.05rem] items-center justify-center rounded-full bg-signal-red px-1 text-[11px] font-bold leading-4 text-base-950">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-lg border border-base-700 bg-base-900 shadow-2xl">
          <div className="flex items-center justify-between border-b border-base-700 px-3 py-2">
            <div>
              <div className="text-xs font-semibold text-ink-100">Notifications</div>
              <div className="text-[11px] text-ink-500">{unread > 0 ? `${unread} unread` : "All caught up"}</div>
            </div>
            <button
              type="button"
              onClick={markAllRead}
              className="text-[11px] text-brand transition-colors hover:text-brand-strong"
            >
              Mark all read
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto">
            {error ? (
              <div className="px-3 py-6 text-center text-xs text-ink-500">{error}</div>
            ) : items.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-ink-500">No open exceptions or unacknowledged alerts.</div>
            ) : (
              items.map((item) => (
                <button
                  key={`${item.kind}:${item.id}`}
                  type="button"
                  onClick={() => openItem(item)}
                  className={`flex w-full items-start gap-2 border-b border-base-800 px-3 py-2.5 text-left transition-colors last:border-0 hover:bg-base-800/70 ${
                    item.created_at > seenAt ? "bg-base-800/40" : ""
                  }`}
                >
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${severityDot(item.severity)}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-ink-100">{item.title}</span>
                    <span className="mt-0.5 block line-clamp-2 text-[11px] text-ink-500">{item.message}</span>
                    <span className="mt-1 flex items-center gap-2 text-[11px] text-ink-500">
                      <span className="capitalize">{item.kind}</span>
                      <span aria-hidden="true">·</span>
                      <span>{relativeTime(item.created_at)}</span>
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              navigate(isClient ? "/telemetry" : "/exceptions");
            }}
            className="w-full border-t border-base-700 px-3 py-2 text-center text-[11px] text-ink-400 transition-colors hover:bg-base-800 hover:text-ink-100"
          >
            {isClient ? "Open live status" : "Open Exception Centre"}
          </button>
        </div>
      )}
    </div>
  );
}
