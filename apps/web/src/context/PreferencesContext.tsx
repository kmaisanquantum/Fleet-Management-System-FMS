import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export type ThemePreference = "dark" | "light";
export type DensityPreference = "comfortable" | "compact";

export const TIMEZONE_OPTIONS = [
  { value: "Pacific/Port_Moresby", label: "Port Moresby (PGT)" },
  { value: "UTC", label: "UTC" },
  { value: "Australia/Sydney", label: "Sydney" },
  { value: "Asia/Singapore", label: "Singapore" },
  { value: "Pacific/Auckland", label: "Auckland" },
] as const;

export interface Preferences {
  theme: ThemePreference;
  density: DensityPreference;
  timezone: string;
}

interface PreferencesContextValue extends Preferences {
  setTheme: (theme: ThemePreference) => void;
  setDensity: (density: DensityPreference) => void;
  setTimezone: (timezone: string) => void;
  toggleTheme: () => void;
  toggleDensity: () => void;
  reset: () => void;
}

const STORAGE_KEY = "fms_preferences";
const DEFAULTS: Preferences = {
  theme: "dark",
  density: "comfortable",
  timezone: "Pacific/Port_Moresby",
};

const PreferencesContext = createContext<PreferencesContextValue | undefined>(undefined);

function loadPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    return {
      theme: parsed.theme === "light" ? "light" : "dark",
      density: parsed.density === "compact" ? "compact" : "comfortable",
      timezone: typeof parsed.timezone === "string" && parsed.timezone ? parsed.timezone : DEFAULTS.timezone,
    };
  } catch {
    return DEFAULTS;
  }
}

function applyPreferences(preferences: Preferences) {
  document.documentElement.dataset.theme = preferences.theme;
  document.documentElement.dataset.density = preferences.density;
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<Preferences>(loadPreferences);

  useEffect(() => {
    applyPreferences(preferences);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  }, [preferences]);

  const setTheme = useCallback((theme: ThemePreference) => {
    setPreferences((current) => ({ ...current, theme }));
  }, []);
  const setDensity = useCallback((density: DensityPreference) => {
    setPreferences((current) => ({ ...current, density }));
  }, []);
  const setTimezone = useCallback((timezone: string) => {
    setPreferences((current) => ({ ...current, timezone }));
  }, []);
  const toggleTheme = useCallback(() => {
    setPreferences((current) => ({ ...current, theme: current.theme === "dark" ? "light" : "dark" }));
  }, []);
  const toggleDensity = useCallback(() => {
    setPreferences((current) => ({
      ...current,
      density: current.density === "comfortable" ? "compact" : "comfortable",
    }));
  }, []);
  const reset = useCallback(() => setPreferences(DEFAULTS), []);

  const value = useMemo(
    () => ({
      ...preferences,
      setTheme,
      setDensity,
      setTimezone,
      toggleTheme,
      toggleDensity,
      reset,
    }),
    [preferences, setTheme, setDensity, setTimezone, toggleTheme, toggleDensity, reset]
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error("usePreferences must be used within PreferencesProvider");
  return context;
}
