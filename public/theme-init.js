// Apply saved theme preference before React loads to prevent flash.
// Explicit pref always wins. Otherwise default to dark on every route.
// Keep in sync with `getDefaultThemeForPath` in src/hooks/useTheme.ts.
try {
  var pref = localStorage.getItem("user-theme-preference");
  var root = document.documentElement;
  root.classList.remove("light", "dark");
  if (pref === "light" || pref === "dark") {
    root.classList.add(pref);
  } else {
    root.classList.add("dark");
  }
} catch (e) {}
try {
  // Mirror ThemeContext: apply saved interface style before React loads to
  // prevent a default-skin flash. ThemeContext.applyRemoteConfig overwrites
  // this with server truth once GET /api/theme lands.
  var uiStyle = localStorage.getItem("skypanelv2:ui-style");
  root.dataset.uiStyle = uiStyle === "neobrutalism" ? "neobrutalism" : "default";
} catch (e) {}
