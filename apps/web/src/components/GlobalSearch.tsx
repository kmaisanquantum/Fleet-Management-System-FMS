import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import { searchApi, type SearchGroup } from "../api/search";
import { useAuth } from "../context/AuthContext";
import { visibleNavGroups } from "../navigation";

interface Row {
  key: string;
  group: string;
  title: string;
  subtitle: string | null;
  href: string;
}

interface Section {
  label: string;
  rows: Row[];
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
      <mark className="bg-amber-400/20 text-amber-300 rounded-sm">{text.slice(index, index + term.length)}</mark>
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
  const { user } = useAuth();
  const navigate = useNavigate();
  const isClientPortal = user?.role === "client_user";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [serverGroups, setServerGroups] = useState<SearchGroup[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const requestSeq = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const term = query.trim();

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
    if (pageRows.length > 0) {
      entitySections.push({ label: term ? "Pages & features" : "Quick navigation", rows: pageRows });
    }
    return entitySections;
  }, [serverGroups, pageRows, term]);

  const flatRows = useMemo(() => sections.flatMap((section) => section.rows), [sections]);
  const indexByKey = useMemo(() => new Map(flatRows.map((row, index) => [row.key, index])), [flatRows]);

  useEffect(() => {
    setActiveIndex(0);
  }, [term]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`global-search-row-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  function close() {
    requestSeq.current += 1;
    setOpen(false);
    setQuery("");
    setServerGroups([]);
    setLoading(false);
    setError(null);
    setActiveIndex(0);
  }

  function go(href: string) {
    close();
    navigate(href);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => Math.min(index + 1, Math.max(flatRows.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const row = flatRows[activeIndex];
      if (row) go(row.href);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full sm:w-96 items-center gap-2 rounded-md border border-base-700 bg-base-900 px-3 py-2 text-left text-xs text-ink-400 hover:border-base-600 hover:text-ink-200 transition-colors"
        aria-label="Open platform search"
      >
        <SearchIcon className="h-4 w-4 shrink-0" />
        <span className="flex-1 truncate">
          {isClientPortal ? "Search your vehicles and devices…" : "Search vehicles, drivers, devices…"}
        </span>
        <kbd className="hidden sm:inline rounded border border-base-600 px-1.5 py-0.5 text-[10px] text-ink-500">⌘K</kbd>
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-4 pt-[8vh]"
          onMouseDown={close}
        >
          <div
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
                placeholder={isClientPortal ? "Search your fleet…" : "Search the whole platform…"}
                aria-label={isClientPortal ? "Search your fleet" : "Search the whole platform"}
                className="flex-1 bg-transparent text-sm text-ink-100 outline-none placeholder:text-ink-500"
              />
              {loading && (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-base-600 border-t-amber-400" />
              )}
              <button
                type="button"
                onClick={close}
                className="rounded border border-base-600 px-1.5 py-0.5 text-[10px] text-ink-500 hover:text-ink-200"
              >
                Esc
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto py-2">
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
                  <div key={section.label} className="mb-2">
                    <div className="px-4 py-1 text-[10px] font-semibold uppercase tracking-widest text-ink-500">
                      {section.label}
                    </div>
                    {section.rows.map((row) => {
                      const index = indexByKey.get(row.key) ?? 0;
                      const active = index === activeIndex;
                      return (
                        <button
                          key={row.key}
                          id={`global-search-row-${index}`}
                          type="button"
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => go(row.href)}
                          className={`flex w-full items-start gap-3 px-4 py-2 text-left transition-colors ${
                            active ? "bg-base-800" : "hover:bg-base-800/60"
                          }`}
                        >
                          <span
                            className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${GROUP_ACCENT[row.group] ?? "bg-ink-500"}`}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm text-ink-100">
                              <Highlight text={row.title} term={term} />
                            </span>
                            {row.subtitle && (
                              <span className="mt-0.5 block truncate text-[11px] text-ink-500">
                                <Highlight text={row.subtitle} term={term} />
                              </span>
                            )}
                          </span>
                          <span className="mt-0.5 hidden shrink-0 text-[10px] uppercase tracking-wide text-ink-500 sm:block">
                            {row.group}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center gap-4 border-t border-base-700 px-4 py-2 text-[10px] text-ink-500">
              <span>↑↓ navigate</span>
              <span>↵ open</span>
              <span>Esc close</span>
              <span className="ml-auto hidden sm:inline">
                {isClientPortal
                  ? "Search covers your vehicles, devices and pages"
                  : "Search covers vehicles, drivers, devices, fuel cards, exceptions, cameras and pages"}
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
