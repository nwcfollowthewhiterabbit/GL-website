import { useLayoutEffect, useState } from "react";

export type ColorTheme = "light" | "dark";

const storageKey = "green-leaf-theme";

function documentTheme(): ColorTheme {
  const applied = document.documentElement.dataset.theme;
  if (applied === "dark" || applied === "light") return applied;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved === "dark" || saved === "light") return saved;
  } catch { /* Browser storage may be unavailable. */ }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function useTheme() {
  const [theme, setTheme] = useState<ColorTheme>("light");

  useLayoutEffect(() => {
    const current = documentTheme();
    document.documentElement.dataset.theme = current;
    setTheme(current);
  }, []);

  function toggleTheme() {
    const nextTheme: ColorTheme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = nextTheme;
    setTheme(nextTheme);
    try {
      window.localStorage.setItem(storageKey, nextTheme);
    } catch {
      // Theme switching still works when browser storage is unavailable.
    }
  }

  return { theme, toggleTheme };
}
