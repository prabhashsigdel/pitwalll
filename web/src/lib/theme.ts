// The colour theme: "dark" (default) or "light", stored on <html data-theme> (index.html
// applies the saved choice before first paint) and in localStorage. Components that draw
// with resolved colours (charts, WebGL) subscribe through useTheme() and redraw on a switch.

import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

const KEY = "pitwall-theme";
const listeners = new Set<() => void>();

export function getTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function setTheme(theme: Theme): void {
  if (theme === "light") document.documentElement.dataset.theme = "light";
  else delete document.documentElement.dataset.theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // private mode: the switch still works for this visit
  }
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme, () => "dark");
}
