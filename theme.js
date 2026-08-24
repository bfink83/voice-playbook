// theme.js
// Light/dark theme toggle: defaults to the OS/browser preference, lets the
// user override via the header button, and remembers that override.

(function () {
  const STORAGE_KEY = "playbook-theme";
  const root = document.documentElement;
  const media = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)");

  function systemTheme() {
    return media && media.matches ? "dark" : "light";
  }

  function updateToggleButton(theme) {
    const btn = document.getElementById("themeToggle");
    if (!btn) return;
    btn.textContent = theme === "dark" ? "☀️" : "🌙";
    btn.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
  }

  function applyTheme(theme, persist) {
    root.dataset.theme = theme;
    updateToggleButton(theme);
    if (persist) localStorage.setItem(STORAGE_KEY, theme);
    document.dispatchEvent(new CustomEvent("themechange", { detail: { theme } }));
  }

  document.addEventListener("DOMContentLoaded", () => {
    const stored = localStorage.getItem(STORAGE_KEY);
    applyTheme(stored === "light" || stored === "dark" ? stored : systemTheme(), false);

    const btn = document.getElementById("themeToggle");
    btn.addEventListener("click", () => {
      const next = root.dataset.theme === "dark" ? "light" : "dark";
      applyTheme(next, true);
    });
  });

  if (media) {
    media.addEventListener("change", () => {
      if (!localStorage.getItem(STORAGE_KEY)) applyTheme(systemTheme(), false);
    });
  }
})();
