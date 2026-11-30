import { useEffect, useRef, useState, type ReactNode } from "react";
import { TIMEZONE_OPTIONS, usePreferences } from "../context/PreferencesContext";

function OptionButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs transition-colors ${
        active ? "bg-base-800 text-ink-100" : "text-ink-300 hover:bg-base-800/60 hover:text-ink-100"
      }`}
    >
      {children}
      {active && <span className="text-amber-400">✓</span>}
    </button>
  );
}

export default function PreferencesMenu() {
  const { theme, density, timezone, setTheme, setDensity, setTimezone, reset } = usePreferences();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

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

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex h-9 w-9 items-center justify-center rounded-md border border-base-700 bg-base-900 text-ink-300 transition-colors hover:border-base-600 hover:text-ink-100"
        aria-label="Display preferences"
        aria-expanded={open}
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.8}
            d="M10.5 6h9m-9 6h9m-9 6h9M4.5 6h.01M4.5 12h.01M4.5 18h.01"
          />
        </svg>
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-64 rounded-lg border border-base-700 bg-base-900 p-3 shadow-2xl">
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-ink-500">Display</div>
          <div className="space-y-3">
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wide text-ink-500">Theme</div>
              <div className="grid grid-cols-2 gap-1">
                <OptionButton active={theme === "dark"} onClick={() => setTheme("dark")}>
                  Dark
                </OptionButton>
                <OptionButton active={theme === "light"} onClick={() => setTheme("light")}>
                  Light
                </OptionButton>
              </div>
            </div>
            <div>
              <div className="mb-1 text-[10px] uppercase tracking-wide text-ink-500">Density</div>
              <div className="grid grid-cols-2 gap-1">
                <OptionButton active={density === "comfortable"} onClick={() => setDensity("comfortable")}>
                  Comfortable
                </OptionButton>
                <OptionButton active={density === "compact"} onClick={() => setDensity("compact")}>
                  Compact
                </OptionButton>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[10px] uppercase tracking-wide text-ink-500" htmlFor="fms-timezone">
                Display timezone
              </label>
              <select
                id="fms-timezone"
                value={timezone}
                onChange={(event) => setTimezone(event.target.value)}
                className="w-full rounded border border-base-700 bg-base-950 px-2 py-1.5 text-xs text-ink-200 outline-none focus:border-amber-400"
              >
                {TIMEZONE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="button"
            onClick={reset}
            className="mt-3 w-full border-t border-base-700 pt-2 text-left text-[10px] text-ink-500 transition-colors hover:text-ink-300"
          >
            Reset display preferences
          </button>
        </div>
      )}
    </div>
  );
}
