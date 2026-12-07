// Carries the translucency the user chose (D-129) to the page: an attribute that clears the page's
// own background and how much of its color the frame keeps. Only where the window can show the
// desktop (macOS); elsewhere the frame stays opaque whatever is stored. Also whether spelling is
// checked (D-134): switched off, the attribute on the root reaches every field in the window, since
// fields inherit it unless they set their own.
import { useEffect } from "react";
import { windowTranslucencySupported } from "../core/ipc";
import { useAppearance } from "../ui/appearance";
import { useEditorText } from "../ui/editorText";

/** At the strongest setting the frame keeps a quarter of its color, so its text stays readable. */
export function frameCover(translucency: number): string {
  return `${Math.round(100 - translucency * 0.75)}%`;
}

export function AppearanceEffects() {
  const { translucency } = useAppearance();
  useEffect(() => {
    const root = document.documentElement;
    if (translucency > 0 && windowTranslucencySupported()) {
      root.setAttribute("data-translucent", "");
      root.style.setProperty("--bw-frame-cover", frameCover(translucency));
    } else {
      root.removeAttribute("data-translucent");
      root.style.removeProperty("--bw-frame-cover");
    }
  }, [translucency]);
  const { spellcheck } = useEditorText();
  useEffect(() => {
    const root = document.documentElement;
    if (spellcheck) root.removeAttribute("spellcheck");
    else root.setAttribute("spellcheck", "false");
  }, [spellcheck]);
  return null;
}
