"use client";

import { useEffect, useRef, useState } from "react";

type Theme = "system" | "light" | "dark";
const themeKey = "afterword:theme";

function applyTheme(theme: Theme) {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.dataset.theme = theme;
}

export default function ThemeSelector() {
  const [theme, setTheme] = useState<Theme>("system");
  const [error, setError] = useState("");
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    restoreTimer.current = setTimeout(() => {
      try {
        const saved = localStorage.getItem(themeKey);
        if (saved === "light" || saved === "dark" || saved === "system") {
          setTheme(saved);
          applyTheme(saved);
        }
      } catch (failure) {
        console.error("[afterword:theme] Could not read theme preference.", failure instanceof Error ? failure.name : "Unknown error");
        setError("Could not load your saved theme preference.");
      }
    }, 0);
    return () => { if (restoreTimer.current !== null) clearTimeout(restoreTimer.current); };
  }, []);

  function changeTheme(value: Theme) {
    if (restoreTimer.current !== null) clearTimeout(restoreTimer.current);
    setTheme(value);
    applyTheme(value);
    try {
      localStorage.setItem(themeKey, value);
      setError("");
    } catch (failure) {
      console.error("[afterword:theme] Could not save theme preference.", failure instanceof Error ? failure.name : "Unknown error");
      setError("Could not save your theme preference on this device.");
    }
  }
  return <div className="theme-control">
    <label htmlFor="theme-select">Theme</label>
    <select id="theme-select" aria-label="Color theme" value={theme} onChange={(event) => changeTheme(event.target.value as Theme)}>
      <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
    </select>
    {error && <span className="theme-error" role="status">{error}</span>}
  </div>;
}
