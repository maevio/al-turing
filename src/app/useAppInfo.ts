import { useEffect, useState } from "react";
import { type AppInfo, appInfo } from "../core/ipc";

/** Loads static information about the core once; null while loading or if IPC is unavailable. */
export function useAppInfo(): AppInfo | null {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    let active = true;
    appInfo()
      .then((result) => active && setInfo(result))
      .catch(() => active && setInfo(null));
    return () => {
      active = false;
    };
  }, []);
  return info;
}
