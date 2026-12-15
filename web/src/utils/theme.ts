export type Theme = "light" | "dark" | "system";

const STORAGE_KEY = "fk_theme";
const listeners = new Set<() => void>();

let theme: Theme = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === "light" || saved === "dark" ? saved : "system";
  } catch {
    return "system";
  }
})();

/** Shared theme state so every theme control shows the same choice. */
export function subscribeTheme(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTheme(): Theme {
  return theme;
}

function applyTheme(next: Theme) {
  if (typeof document === "undefined") return;
  if (next === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", next);
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute("content", next === "system" ? "light dark" : next);
}

export function setTheme(next: Theme) {
  theme = next;
  applyTheme(next);
  try {
    if (next === "system") localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // localStorage may be unavailable (private browsing); theme just won't persist.
  }
  listeners.forEach((listener) => listener());
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next: Theme = event.newValue === "light" || event.newValue === "dark" ? event.newValue : "system";
    if (next === theme) return;
    theme = next;
    applyTheme(next);
    listeners.forEach((listener) => listener());
  });
}
