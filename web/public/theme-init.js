(function () {
  try {
    var saved = localStorage.getItem("fk_theme");
    if (saved === "light" || saved === "dark") {
      document.documentElement.setAttribute("data-theme", saved);
      var meta = document.querySelector('meta[name="color-scheme"]');
      if (meta) meta.setAttribute("content", saved);
    }
  } catch {
    // Storage may be unavailable in private browsing.
  }
})();
