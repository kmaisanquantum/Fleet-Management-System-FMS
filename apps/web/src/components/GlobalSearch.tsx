import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { searchApi, type SearchGroup } from "../api/search";
import { deviceInventoryApi, type DeviceInventoryItem } from "../api/deviceInventory";
import { telemetryApi } from "../api/telemetry";
import { useAuth } from "../context/AuthContext";
import { usePreferences } from "../context/PreferencesContext";
import { useToast } from "../context/ToastContext";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { visibleNavGroups } from "../navigation";

interface Row {
  key: string;
  group: string;
  title: string;
  subtitle: string | null;
  href?: string;
  run?: () => void;
  keywords?: string;
  danger?: boolean;
}

interface Section {
  label: string;
  rows: Row[];
}

interface IgnitionTarget {
  imei: string;
  vehicle: string;
  cut: boolean;
}

const GROUP_ACCENT: Record<string, string> = {
  Vehicles: "bg-amber-400",
  Drivers: "bg-blue-400",
  "Devices & IMEIs": "bg-emerald-400",
  "Fuel Cards": "bg-purple-400",
  Exceptions: "bg-red-400",
  Cameras: "bg-cyan-400",
  Users: "bg-pink-400",
  Pages: "bg-ink-500",
  "Quick actions": "bg-amber-400",
};

function SearchIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="m21 21-4.35-4.35M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z" />
    </svg>
  );
}

function Highlight({ text, term }: { text: string; term: string }) {
  if (!term) return <>{text}</>;
  const index = text.toLowerCase().indexOf(term.toLowerCase());
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <mark className="bg-amber-400/20 text-brand rounded-sm">{text.slice(index, index + term.length)}</mark>
      {text.slice(index + term.length)}
    </>
  );
}

/**
 * Platform-wide search palette. Entity results come from /api/v1/search
 * (tenant/role-scoped); page shortcuts are filtered locally from the same
 * navigation the sidebar uses.
 */
export default function GlobalSearch() {
  const { user, logout } = useAuth();
  const { toggleTheme, toggleDensity } = usePreferences();
  const toast = useToast();
  const navigate = useNavigate();
  const isClientPortal = user?.role === "client_user";
  const canCommand = user?.role === "admin" || user?.role === "fleet_manager";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [serverGroups, setServerGroups] = useState<SearchGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [ignitionTarget, setIgnitionTarget] = useState<IgnitionTarget | null>(null);
  const [ignitionPickerOpen, setIgnitionPickerOpen] = useState(false);
  const [ignitionDevices, setIgnitionDevices] = useState<DeviceInventoryItem[]>([]);
  const [ignitionDeviceFilter, setIgnitionDeviceFilter] = useState("");
  const [ignitionDevicesLoading, setIgnitionDevicesLoading] = useState(false);
  const [ignitionDevicesError, setIgnitionDevicesError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [force, setForce] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const requestSeq = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const reasonRef = useRef<HTMLInputElement>(null);
  const ignitionFilterRef = useRef<HTMLInputElement>(null);

  const term = query.trim();

  useEffect(() => {
    if (!ignitionTarget) return;
    const timer = window.setTimeout(() => reasonRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [ignitionTarget]);

  useEffect(() => {
    if (!ignitionPickerOpen) return;
    setIgnitionDeviceFilter("");
    setIgnitionDevicesError(null);
    setIgnitionDevicesLoading(true);
    const timer = window.setTimeout(() => ignitionFilterRef.current?.focus(), 0);
    let cancelled = false;
    deviceInventoryApi
      .list({ status: "active" })
      .then((res) => {
        if (cancelled) return;
        setIgnitionDevices(res.data.filter((device) => !!device.vehicle_id && !!device.adapter?.supports_commands));
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setIgnitionDevices([]);
        setIgnitionDevicesError(err instanceof Error ? err.message : "Could not load devices");
      })
      .finally(() => {
        if (!cancelled) setIgnitionDevicesLoading(false);
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [ignitionPickerOpen]);

  useEffect(() => {
    function onShortcut(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, []);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (term.length < 2) {
      requestSeq.current += 1;
      setServerGroups([]);
      setLoading(false);
      setError(null);
      return;
    }

    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      searchApi
        .query(term)
        .then((res) => {
          if (seq === requestSeq.current) setServerGroups(res.data.groups);
        })
        .catch((err: unknown) => {
          if (seq !== requestSeq.current) return;
          setServerGroups([]);
          setError(err instanceof Error ? err.message : "Search failed");
        })
        .finally(() => {
          if (seq === requestSeq.current) setLoading(false);
        });
    }, 180);

    return () => window.clearTimeout(timer);
  }, [open, term]);

  const pageRows = useMemo<Row[]>(() => {
    const needle = term.toLowerCase();
    const pages = visibleNavGroups(user?.role).flatMap((group) =>
      group.items.map((item) => ({
        key: `page:${item.to}`,
        group: "Pages",
        title: item.label,
        subtitle: group.title,
        href: item.to,
        keywords: (item.keywords ?? []).join(" ").toLowerCase(),
      }))
    );
    const matches = needle
      ? pages.filter(
          (page) =>
            page.title.toLowerCase().includes(needle) ||
            (page.subtitle ?? "").toLowerCase().includes(needle) ||
            page.keywords.includes(needle)
        )
      : pages;
    return matches.map((page) => ({
      key: page.key,
      group: page.group,
      title: page.title,
      subtitle: page.subtitle,
      href: page.href,
    }));
  }, [term, user?.role]);

  const close = useCallback(() => {
    requestSeq.current += 1;
    setOpen(false);
    setQuery("");
    setServerGroups([]);
    setLoading(false);
    setError(null);
    setActiveIndex(0);
    window.setTimeout(() => triggerRef.current?.focus(), 0);
  }, []);

  useFocusTrap(open, dialogRef, {
    initialFocusRef: inputRef,
    returnFocusRef: triggerRef,
    onEscape: close,
  });

  const openIgnition = useCallback((target: IgnitionTarget) => {
    setReason("");
    setForce(false);
    setIgnitionTarget(target);
  }, []);

  const chooseIgnition = useCallback((device: DeviceInventoryItem, cut: boolean) => {
    setIgnitionPickerOpen(false);
    openIgnition({
      imei: device.device_identifier,
      vehicle: device.vehicle_number ?? device.registration_number ?? device.device_identifier,
      cut,
    });
  }, [openIgnition]);

  const actionRows = useMemo<Row[]>(() => {
    const target =
      serverGroups.find((group) => group.type === "vehicles")?.results.find((result) => result.device_imei) ??
      serverGroups.find((group) => group.type === "devices")?.results.find((result) => result.device_imei);

    const actions: Row[] = [];
    if (canCommand) {
      actions.push({
        key: "action:ignition-control",
        group: "Quick actions",
        title: "Immobilizer / remote ignition",
        subtitle: "Choose a command-capable vehicle to cut or restore ignition",
        danger: true,
        keywords: "immobilizer immobiliser immobilize immobilise stop halt relay dout cut ignition",
        run: () => {
          close();
          setIgnitionPickerOpen(true);
        },
      });
    }
    if (canCommand && target?.device_imei) {
      actions.push({
        key: "action:ignition-cut",
        group: "Quick actions",
        title: `Cut ignition · ${target.title}`,
        subtitle: "Queue setdigout 1 1 · confirmation and reason required",
        danger: true,
        keywords: "immobilizer immobiliser immobilize immobilise stop halt relay dout cut ignition",
        run: () => {
          close();
          openIgnition({ imei: target.device_imei!, vehicle: target.title, cut: true });
        },
      });
      actions.push({
        key: "action:ignition-restore",
        group: "Quick actions",
        title: `Restore ignition · ${target.title}`,
        subtitle: "Queue setdigout 0 1 · confirmation required",
        keywords: "restore release relay dout ignition",
        run: () => {
          close();
          openIgnition({ imei: target.device_imei!, vehicle: target.title, cut: false });
        },
      });
    }

    if (!isClientPortal) {
      actions.push(
        {
          key: "action:register-vehicle",
          group: "Quick actions",
          title: "Register vehicle",
          subtitle: "Open the vehicle registration form",
          href: "/vehicles?new=1",
          keywords: "vehicle fleet register add create new",
        },
        {
          key: "action:add-driver",
          group: "Quick actions",
          title: "Add driver",
          subtitle: "Open the driver registration form",
          href: "/drivers?new=1",
          keywords: "driver employee register add create new",
        },
        {
          key: "action:create-allocation",
          group: "Quick actions",
          title: "Create vehicle allocation",
          subtitle: "Assign a vehicle to a driver or custodian",
          href: "/fleet-allocations?new=1",
          keywords: "allocation assignment custodian assign create",
        },
        {
          key: "action:log-fuel",
          group: "Quick actions",
          title: "Log vehicle fuel",
          subtitle: "Open the fuel log form",
          href: "/fleet-fuel?new=1",
          keywords: "fuel refuel receipt log create",
        },
        {
          key: "action:register-fuel-card",
          group: "Quick actions",
          title: "Register fuel card",
          subtitle: "Open the fuel card registration form",
          href: "/fuel-cards?new=1",
          keywords: "fuel card register add create new",
        },
        {
          key: "action:create-trip",
          group: "Quick actions",
          title: "Create trip",
          subtitle: "Open the trip log form",
          href: "/fleet-trips?new=1",
          keywords: "trip mileage journey create log",
        },
        {
          key: "action:new-inspection",
          group: "Quick actions",
          title: "New daily inspection",
          subtitle: "Open the vehicle inspection form",
          href: "/fleet-inspections?new=1",
          keywords: "inspection checklist daily create new",
        },
        {
          key: "action:schedule-maintenance",
          group: "Quick actions",
          title: "Schedule maintenance",
          subtitle: "Open the maintenance work order form",
          href: "/fleet-maintenance?new=1",
          keywords: "maintenance service repair work order schedule create",
        },
        {
          key: "action:register-device",
          group: "Quick actions",
          title: "Register device",
          subtitle: "Add a tracker or endpoint monitor to the inventory",
          href: "/device-inventory?new=1",
          keywords: "device tracker imei register add create new",
        },
        {
          key: "action:add-camera",
          group: "Quick actions",
          title: "Add camera feed",
          subtitle: "Open the camera feed form",
          href: "/cameras?new=1",
          keywords: "camera feed add register create new",
        }
      );
    }

    if (user?.role === "admin") {
      actions.push({
        key: "action:add-user",
        group: "Quick actions",
        title: "Add user",
        subtitle: "Open the user and role form",
        href: "/users?new=1",
        keywords: "user role access account register add create new",
      });
    }

    actions.push(
      {
        key: "action:mark-read",
        group: "Quick actions",
        title: "Mark all notifications read",
        subtitle: "Clear the unread badge",
        keywords: "notification alert read clear bell",
        run: () => {
          window.dispatchEvent(new Event("fms:mark-notifications-read"));
          toast.info("Notifications marked read");
          close();
        },
      },
      {
        key: "action:theme",
        group: "Quick actions",
        title: "Toggle light / dark theme",
        subtitle: "Switch the global display theme",
        keywords: "theme light dark display appearance",
        run: () => {
          toggleTheme();
          close();
        },
      },
      {
        key: "action:density",
        group: "Quick actions",
        title: "Toggle compact tables",
        subtitle: "Switch table row density",
        keywords: "density compact comfortable table",
        run: () => {
          toggleDensity();
          close();
        },
      },
      {
        key: "action:help",
        group: "Quick actions",
        title: "Help and keyboard shortcuts",
        subtitle: "Open the platform help panel",
        keywords: "help shortcuts keyboard accessibility",
        run: () => {
          window.dispatchEvent(new Event("fms:open-help"));
          close();
        },
      },
      {
        key: "action:refresh",
        group: "Quick actions",
        title: "Refresh current page",
        subtitle: "Reload the latest data",
        keywords: "refresh reload update data",
        run: () => window.location.reload(),
      },
      {
        key: "action:signout",
        group: "Quick actions",
        title: "Sign out",
        subtitle: "End this session",
        keywords: "logout sign out exit",
        run: () => {
          logout();
          navigate("/login");
        },
      }
    );

    const needle = term.toLowerCase();
    return needle
      ? actions.filter(
          (action) =>
            action.title.toLowerCase().includes(needle) ||
            (action.subtitle ?? "").toLowerCase().includes(needle) ||
            (action.keywords ?? "").includes(needle)
        )
      : actions;
  }, [
    canCommand,
    close,
    isClientPortal,
    logout,
    navigate,
    openIgnition,
    serverGroups,
    term,
    toast,
    toggleDensity,
    toggleTheme,
    user,
  ]);

  const filteredIgnitionDevices = useMemo(() => {
    const needle = ignitionDeviceFilter.trim().toLowerCase();
    if (!needle) return ignitionDevices;
    return ignitionDevices.filter((device) =>
      [
        device.vehicle_number,
        device.registration_number,
        device.device_identifier,
        device.device_model,
        device.vendor,
        device.adapter?.label,
      ].some((value) => value?.toLowerCase().includes(needle))
    );
  }, [ignitionDevices, ignitionDeviceFilter]);

  const sections = useMemo<Section[]>(() => {
    const entitySections = serverGroups.map((group) => ({
      label: group.label,
      rows: group.results.map((result) => ({
        key: `${group.type}:${result.id}`,
        group: group.label,
        title: result.title,
        subtitle: result.subtitle,
        href: result.href,
      })),
    }));
    const pageSection = pageRows.length > 0 ? [{ label: term ? "Pages & features" : "Quick navigation", rows: pageRows }] : [];
    const actionSection = actionRows.length > 0 ? [{ label: "Quick actions", rows: actionRows }] : [];
    if (!term) return [...actionSection, ...pageSection];
    return [...entitySections, ...pageSection, ...actionSection];
  }, [serverGroups, pageRows, actionRows, term]);

  const flatRows = useMemo(() => sections.flatMap((section) => section.rows), [sections]);
  const indexByKey = useMemo(() => new Map(flatRows.map((row, index) => [row.key, index])), [flatRows]);

  useEffect(() => {
    setActiveIndex(0);
  }, [term]);

  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(flatRows.length - 1, 0)));
  }, [flatRows.length]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`global-search-row-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function go(row: Row) {
    if (row.run) {
      row.run();
      return;
    }
    if (row.href) {
      close();
      navigate(row.href);
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, Math.max(flatRows.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Home") {
      event.preventDefault();
      setActiveIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActiveIndex(Math.max(flatRows.length - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const row = flatRows[activeIndex];
      if (row) go(row);
    }
  }

  async function submitIgnition(event: FormEvent) {
    event.preventDefault();
    if (!ignitionTarget) return;
    const trimmedReason = reason.trim();
    if (ignitionTarget.cut && !trimmedReason) return;
    setSubmitting(true);
    try {
      const res = await telemetryApi.commands.issue({
        imei: ignitionTarget.imei,
        type: "setdigout",
        params: { dout: ignitionTarget.cut ? 1 : 0 },
        ...(trimmedReason ? { reason: trimmedReason } : {}),
        ...(force && user?.role === "admin" ? { force: true } : {}),
      });
      toast.success(
        ignitionTarget.cut ? "Ignition cut queued" : "Ignition restore queued",
        res.message || `${ignitionTarget.vehicle} will receive the command at its next check-in.`
      );
      setIgnitionTarget(null);
      setReason("");
      setForce(false);
    } catch (err) {
      toast.error(
        "Device command failed",
        err instanceof Error ? err.message : "The command could not be queued."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md border border-base-700 bg-base-900 px-3 py-2 text-left text-xs text-ink-400 transition-colors hover:border-base-600 hover:text-ink-200 sm:w-72 sm:flex-none xl:w-96"
        aria-label="Open platform search"
      >
        <SearchIcon className="h-4 w-4 shrink-0" />
        <span className="flex-1 truncate">
          {isClientPortal ? "Search your vehicles and devices…" : "Search or run a command…"}
        </span>
        <kbd className="hidden sm:inline rounded border border-base-600 px-1.5 py-0.5 text-[11px] text-ink-500">⌘K</kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-4 pt-[8vh]"
          onMouseDown={close}
        >
          <div
            ref={dialogRef}
            tabIndex={-1}
            className="w-full max-w-2xl overflow-hidden rounded-xl border border-base-700 bg-base-900 shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="Platform search"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-base-700 px-4 py-3">
              <SearchIcon className="h-5 w-5 shrink-0 text-ink-500" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={isClientPortal ? "Search your fleet…" : "Search or run a command…"}
                aria-label={isClientPortal ? "Search your fleet" : "Search or run a command"}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={open}
                aria-controls="global-search-results"
                aria-activedescendant={flatRows.length > 0 ? `global-search-row-${activeIndex}` : undefined}
                className="flex-1 rounded-sm bg-transparent text-sm text-ink-100 outline-none placeholder:text-ink-500 focus-visible:ring-2 focus-visible:ring-brand"
              />
              {loading && (
                <span
                  className="h-4 w-4 animate-spin rounded-full border-2 border-base-600 border-t-amber-400"
                  role="status"
                  aria-label="Searching"
                />
              )}
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  className="rounded px-1.5 py-0.5 text-sm text-ink-500 hover:text-ink-100"
                  aria-label="Clear search"
                >
                  ×
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="rounded border border-base-600 px-1.5 py-0.5 text-[11px] text-ink-500 hover:text-ink-200"
              >
                Esc
              </button>
            </div>

            <span className="sr-only" role="status" aria-live="polite">
              {loading ? "Searching" : `${flatRows.length} result${flatRows.length === 1 ? "" : "s"}`}
            </span>

            {error && sections.length > 0 && (
              <div role="alert" className="border-b border-signal-red/30 bg-signal-red/10 px-4 py-2 text-xs text-signal-red">
                {error}
              </div>
            )}

            <div
              id="global-search-results"
              role="listbox"
              aria-label="Search results"
              aria-busy={loading}
              className="max-h-[60vh] overflow-y-auto py-2"
            >
              {sections.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-ink-500">
                  {loading
                    ? "Searching…"
                    : error
                      ? error
                      : term.length < 2
                        ? isClientPortal
                          ? "Type at least 2 characters to search your vehicles and devices."
                          : "Type at least 2 characters to search vehicles, drivers, devices and more."
                        : `No results for “${term}”.`}
                </div>
              ) : (
                sections.map((section) => (
                  <div key={section.label} role="group" aria-label={section.label} className="mb-2">
                    <div aria-hidden="true" className="px-4 py-1 text-[11px] font-semibold uppercase tracking-widest text-ink-500">
                      {section.label}
                    </div>
                    {section.rows.map((row) => {
                      const index = indexByKey.get(row.key) ?? 0;
                      const active = index === activeIndex;
                      return (
                        <div
                          key={row.key}
                          id={`global-search-row-${index}`}
                          role="option"
                          aria-selected={active}
                          tabIndex={-1}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => go(row)}
                          className={`flex w-full cursor-pointer items-start gap-3 px-4 py-2 text-left transition-colors ${
                            active ? "bg-base-800" : "hover:bg-base-800/60"
                          }`}
                        >
                          <span
                            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                              row.danger ? "bg-signal-red" : GROUP_ACCENT[row.group] ?? "bg-ink-500"
                            }`}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate text-sm ${row.danger ? "text-signal-red" : "text-ink-100"}`}>
                              <Highlight text={row.title} term={term} />
                            </span>
                            {row.subtitle && (
                              <span className="mt-0.5 block truncate text-xs text-ink-500">
                                <Highlight text={row.subtitle} term={term} />
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 hidden shrink-0 text-[11px] uppercase tracking-wide text-ink-500 sm:block">
                            {row.run ? "Action" : row.group}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center gap-4 border-t border-base-700 px-4 py-2 text-[11px] text-ink-500">
              <span>↑↓ navigate</span>
              <span>↵ open</span>
              <span>Esc close</span>
              <span className="ml-auto hidden sm:inline">
                {isClientPortal
                  ? "Search covers your vehicles, devices and pages"
                  : "Search covers entities, pages and permission-gated actions"}
              </span>
            </div>
          </div>
        </div>
      )}

      {ignitionPickerOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center bg-black/75 p-4 pt-[10vh]"
          onMouseDown={() => setIgnitionPickerOpen(false)}
        >
          <div
            className="flex max-h-[75vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-base-700 bg-base-900 shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="border-b border-base-700 px-5 py-4">
              <div className="text-[11px] font-semibold uppercase tracking-widest text-signal-red">
                Immobilizer / remote ignition
              </div>
              <h2 className="mt-1 text-lg font-semibold text-ink-100">Choose a command-capable vehicle</h2>
              <p className="mt-1 text-xs text-ink-400">
                Only active devices whose adapter supports remote commands are listed. Every cut requires a reason and confirmation.
              </p>
              <input
                ref={ignitionFilterRef}
                value={ignitionDeviceFilter}
                onChange={(event) => setIgnitionDeviceFilter(event.target.value)}
                className="input mt-3 text-xs"
                placeholder="Filter by vehicle, registration, IMEI or model…"
                aria-label="Filter command-capable vehicles"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto py-2">
              {ignitionDevicesLoading ? (
                <div className="px-5 py-8 text-center text-xs text-ink-500">Loading command-capable devices…</div>
              ) : ignitionDevicesError ? (
                <div className="px-5 py-8 text-center text-xs text-signal-red">{ignitionDevicesError}</div>
              ) : filteredIgnitionDevices.length === 0 ? (
                <div className="px-5 py-8 text-center text-xs text-ink-500">
                  No command-capable devices found. Check that the device adapter supports commands and is assigned to a vehicle.
                </div>
              ) : (
                filteredIgnitionDevices.map((device) => (
                  <div
                    key={device.id}
                    className="flex items-center gap-3 border-b border-base-800 px-5 py-3 last:border-b-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-ink-100">
                        {device.vehicle_number ?? device.registration_number ?? device.device_identifier}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-ink-500">
                        {[device.registration_number, device.device_identifier, device.adapter?.label].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => chooseIgnition(device, true)}
                      className="btn-secondary shrink-0 border-signal-red/40 px-2 py-1 text-[11px] text-signal-red hover:border-signal-red"
                    >
                      Cut
                    </button>
                    <button
                      type="button"
                      onClick={() => chooseIgnition(device, false)}
                      className="btn-secondary shrink-0 px-2 py-1 text-[11px]"
                    >
                      Restore
                    </button>
                  </div>
                ))
              )}
            </div>
            <div className="flex justify-end border-t border-base-700 px-5 py-3">
              <button type="button" className="btn-secondary" onClick={() => setIgnitionPickerOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {ignitionTarget && (
        <div className="fixed inset-0 z-[80] flex items-start justify-center bg-black/75 p-4 pt-[10vh]" onMouseDown={() => setIgnitionTarget(null)}>
          <form
            onSubmit={submitIgnition}
            className="w-full max-w-md rounded-xl border border-base-700 bg-base-900 p-5 shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className={`text-[11px] font-semibold uppercase tracking-widest ${ignitionTarget.cut ? "text-signal-red" : "text-brand"}`}>
              {ignitionTarget.cut ? "High-risk device command" : "Device command"}
            </div>
            <h2 className="mt-1 text-lg font-semibold text-ink-100">
              {ignitionTarget.cut ? "Cut ignition" : "Restore ignition"} for {ignitionTarget.vehicle}?
            </h2>
            <p className="mt-2 text-xs text-ink-400">
              {ignitionTarget.cut
                ? "This queues setdigout 1 1 through the tracker bridge. It is blocked while the vehicle is moving unless an admin forces it."
                : "This queues setdigout 0 1 through the tracker bridge."}
            </p>
            <label className="mt-4 block text-[11px] uppercase tracking-wide text-ink-500" htmlFor="ignition-reason">
              Reason {ignitionTarget.cut ? "(required)" : "(optional)"}
            </label>
            <input
              id="ignition-reason"
              ref={reasonRef}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              className="input mt-1 text-xs"
              placeholder="Why is this command being issued?"
            />
            {ignitionTarget.cut && user?.role === "admin" && (
              <label className="mt-3 flex items-start gap-2 text-xs text-ink-400">
                <input
                  type="checkbox"
                  checked={force}
                  onChange={(event) => setForce(event.target.checked)}
                  className="mt-0.5 accent-amber-400"
                />
                Force the cut while the vehicle is moving (admin override; audited)
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setIgnitionTarget(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={(ignitionTarget.cut && !reason.trim()) || submitting}>
                {submitting ? "Queuing…" : ignitionTarget.cut ? "Queue ignition cut" : "Queue ignition restore"}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
