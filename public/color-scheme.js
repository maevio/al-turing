// Applies the chosen light or dark design before the app's code has loaded, so a dark window does
// not flash white at start (D-114). Mantine keeps the choice under this key; "auto" or nothing
// follows the system. Also names the system for the few rules that differ there (D-146): Windows
// draws its own scroll bars.
(() => {
  const platform = navigator.platform;
  document.documentElement.setAttribute(
    "data-platform",
    /^Win/.test(platform) ? "windows" : /Mac/.test(platform) ? "mac" : "other",
  );
  try {
    const stored = localStorage.getItem("mantine-color-scheme-value");
    const dark =
      stored === "dark" ||
      (stored !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.setAttribute("data-mantine-color-scheme", dark ? "dark" : "light");
  } catch {
    // Without storage the app decides once it runs.
  }
})();
