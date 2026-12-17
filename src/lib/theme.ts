import type { EngineTheme } from "@/engine/types";

export const THEME_STORAGE_KEY = "bb-portfolio-theme";

/**
 * Resolves the visitor's initial theme:
 * 1. Explicit manual toggle saved in localStorage
 * 2. Local nighttime hours (7:00 PM - 6:59 AM -> dark)
 * 3. OS / browser prefers-color-scheme (dark -> dark, otherwise light)
 */
export function resolveInitialTheme(): EngineTheme {
  if (typeof window === "undefined") {
    return "light";
  }

  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") {
      return saved;
    }
  } catch {
    // Ignore storage access errors in restricted privacy contexts
  }

  const hour = new Date().getHours();
  if (hour < 7 || hour >= 19) {
    return "dark";
  }

  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
  ) {
    return "dark";
  }

  return "light";
}

export function saveThemePreference(theme: EngineTheme): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function hasSavedThemePreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "light" || saved === "dark";
  } catch {
    return false;
  }
}
