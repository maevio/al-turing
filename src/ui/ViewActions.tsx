// The actions of the view on screen, shown in the bar above it (D-127): a view says what its actions
// are, the window frame says where they stand. The frame renders the slot once; the visible view
// puts its buttons there through a portal, so they keep the view's own state and handlers.
import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import { createPortal } from "react-dom";

interface Slot {
  target: HTMLElement | null;
  setTarget: (element: HTMLElement | null) => void;
}

const SlotContext = createContext<Slot | null>(null);

export function ViewActionsProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const slot = useMemo(() => ({ target, setTarget }), [target]);
  return <SlotContext.Provider value={slot}>{children}</SlotContext.Provider>;
}

/** Where the actions appear; rendered once by the window frame. */
export function ViewActionsSlot({ className }: { className?: string }) {
  const slot = useContext(SlotContext);
  return <div ref={slot?.setTarget} className={className} />;
}

/**
 * The actions of a view. Only the view on screen shows them (`active`); pages kept mounted in the
 * background would otherwise all put their buttons into the same bar. Without a frame around it
 * (a test that renders one view) the actions stay where they are written.
 */
export function ViewActions({ active, children }: { active: boolean; children: ReactNode }) {
  const slot = useContext(SlotContext);
  if (!slot) return active ? children : null;
  if (!active || !slot.target) return null;
  return createPortal(children, slot.target);
}
