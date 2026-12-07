// A change through the core, from a view: errors show in the view, its rows follow, and it joins the
// history of the page (actionHistory.ts).
import { useCallback, useEffect } from "react";
import type { ActionHistory, Step } from "./actionHistory";

export function useRecordChange(
  history: ActionHistory,
  reload: () => Promise<unknown>,
  onError: (failure: unknown) => void,
  onStart: () => void,
) {
  useEffect(() => history.subscribe(reload), [history, reload]);
  return useCallback(
    async <T>(action: () => Promise<T>, step: (result: T) => Step): Promise<void> => {
      onStart();
      try {
        await history.perform(action, step);
      } catch (failure) {
        onError(failure);
      }
      await reload().catch(onError);
    },
    [history, reload, onError, onStart],
  );
}
