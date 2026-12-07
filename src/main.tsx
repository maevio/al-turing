import "@mantine/core/styles.css";
// The fonts, built in (D-105): titles in Space Grotesk, numbers and shortcuts in IBM Plex Mono.
import "@fontsource-variable/space-grotesk";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
// The few rules for the whole window; after the library's styles, so they hold.
import "./ui/global.css";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";

import { runsInDesktopApp, selftestScenario } from "./core/ipc";

// In a plain browser during development there is no Rust core: answer IPC with the in-memory fake.
// The dynamic import keeps the fake out of production builds.
if (import.meta.env.DEV && !runsInDesktopApp()) {
  const { installFakeBackend } = await import("./test/fake-backend");
  installFakeBackend();
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root element in index.html");
}

// No StrictMode: its double mount would bind two editors to one Yjs document (docs/DEVELOPMENT.md, spike S2),
// and StrictMode cannot be switched off for a part of the tree only.
createRoot(root).render(<App />);

// Debug builds of the desktop app can run a self-test scenario. It starts after the UI is shown,
// so scenarios can also drive the real interface (e.g. typing for DS-T15).
if (import.meta.env.DEV && runsInDesktopApp()) {
  const scenario = await selftestScenario();
  if (scenario) {
    const { runSelftest } = await import("./test/selftest");
    await runSelftest(scenario);
  }
}
