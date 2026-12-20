import { useEffect, useState } from "react";

type Theme = "dark" | "light";
export type ThemePreference = Theme | "system";
const STORAGE_KEY = "tongqu-theme";

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === "light" || stored === "dark" || stored === "system") return stored;
  } catch { /* Storage may be unavailable. */ }
  return "dark";
}

function resolveTheme(preference: ThemePreference): Theme {
  if (preference !== "system") return preference;
  return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function applySavedTheme() {
  const theme = resolveTheme(readPreference());
  document.documentElement.dataset.theme = theme;
  return theme;
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => document.documentElement.dataset.theme === "light" ? "light" : "dark");
  const [preference, setPreference] = useState<ThemePreference>(readPreference);
  useEffect(() => {
    const update = () => {
      const nextPreference = readPreference();
      setPreference(nextPreference);
      setTheme(applySavedTheme());
    };
    const onPreferenceChange = (event: Event) => {
      const nextPreference = (event as CustomEvent<ThemePreference>).detail;
      if (nextPreference !== "dark" && nextPreference !== "light" && nextPreference !== "system") return;
      setPreference(nextPreference);
      setTheme(resolveTheme(nextPreference));
    };
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onMediaChange = () => {
      if (readPreference() === "system") update();
    };
    media.addEventListener("change", onMediaChange);
    window.addEventListener("storage", update);
    window.addEventListener("tongqu-theme-change", onPreferenceChange);
    return () => { media.removeEventListener("change", onMediaChange); window.removeEventListener("storage", update); window.removeEventListener("tongqu-theme-change", onPreferenceChange); };
  }, []);
  const setThemePreference = (preference: ThemePreference) => {
    try { localStorage.setItem(STORAGE_KEY, preference); } catch { /* The theme still works for this session. */ }
    const next = resolveTheme(preference);
    document.documentElement.dataset.theme = next;
    setTheme(next);
    setPreference(preference);
    window.dispatchEvent(new CustomEvent<ThemePreference>("tongqu-theme-change", { detail: preference }));
  };
  const toggleTheme = () => setThemePreference(theme === "dark" ? "light" : "dark");
  return { theme, preference, toggleTheme, setThemePreference };
}
