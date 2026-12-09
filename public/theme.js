// theme.js – light / dark mode.
// Loaded in <head> (not at the end of <body>) so the right colours apply
// before the page is drawn, with no flash of the wrong theme.
//
// First visit: follow the device's setting. After the user clicks the
// switch, remember their choice in localStorage.

(function () {
  const KEY = "icy-theme";
  const root = document.documentElement;
  const systemLight = window.matchMedia("(prefers-color-scheme: light)");

  const saved = () => {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : null;
  };
  const apply = (theme) => {
    root.dataset.theme = theme;
    document.querySelectorAll("[data-theme-toggle]").forEach(label);
  };
  const label = (btn) => {
    const dark = root.dataset.theme === "dark";
    btn.textContent = dark ? "☀ Light" : "☾ Dark";
    btn.setAttribute("aria-label", `Switch to ${dark ? "light" : "dark"} mode`);
  };

  apply(saved() || (systemLight.matches ? "light" : "dark"));

  // If the user hasn't picked one, keep following the device setting.
  systemLight.addEventListener("change", (e) => {
    if (!saved()) apply(e.matches ? "light" : "dark");
  });

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      label(btn);
      btn.addEventListener("click", () => {
        const next = root.dataset.theme === "dark" ? "light" : "dark";
        localStorage.setItem(KEY, next);
        apply(next);
      });
    });
  });
})();
