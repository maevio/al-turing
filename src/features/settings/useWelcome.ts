// First start (M5-5): whether the welcome view is due. It shows while the workspace is empty and
// the welcome was never answered; once there are pages – written or imported – it is done.
import { useEffect, useState } from "react";
import { finishWelcome, getSettings } from "../../core/ipc";
import { useWorkspace } from "../workspace/WorkspaceProvider";

export interface Welcome {
  show: boolean;
  /** Folder of the workspace, to tell where the notes live. */
  location: string | null;
  finish: () => void;
}

export function useWelcome(): Welcome {
  const workspace = useWorkspace();
  const [done, setDone] = useState<boolean | null>(null);
  const [location, setLocation] = useState<string | null>(null);

  useEffect(() => {
    getSettings().then(
      (settings) => {
        setDone(settings.welcomeDone);
        setLocation(settings.workspaceDir);
      },
      // Without settings there is nothing to welcome to; the app works as before.
      () => setDone(true),
    );
  }, []);

  const finish = () => {
    setDone(true);
    void finishWelcome().catch(() => undefined);
  };

  const hasPages = workspace.pages.size > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once pages appear; `finish` is stable in effect
  useEffect(() => {
    if (done === false && hasPages) finish();
  }, [done, hasPages]);

  return {
    show: done === false && workspace.status.kind === "ready" && !hasPages,
    location,
    finish,
  };
}
