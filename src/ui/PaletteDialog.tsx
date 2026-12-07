// The frame of the command palette and of the search through all text (D-127): a dialog without a
// title bar, named for assistive technology, that opens near the top – at once, so the first key
// typed lands in it – and is gone at once when something is chosen: the focus then already belongs
// to the page.
import { Modal } from "@mantine/core";
import { type ReactNode, useEffect, useRef } from "react";

interface Props {
  opened: boolean;
  onClose: () => void;
  /** The dialog's name; it has no visible title. */
  label: string;
  width: number;
  /** Whether closing puts the focus back where it was (Escape) or leaves it to the caller. */
  returnFocus: boolean;
  children: ReactNode;
}

export function PaletteDialog({ opened, onClose, label, width, returnFocus, children }: Props) {
  const content = useRef<HTMLDivElement>(null);
  // Mantine's focus trap moves the focus a moment after the dialog appears; keys typed in that moment
  // would still reach the page behind it. The field takes it right away instead – in an effect, which
  // runs after the dialog noted where the focus was, so that Escape still returns it there.
  useEffect(() => {
    const field = content.current?.querySelector<HTMLElement>("[data-autofocus]");
    if (opened) field?.focus({ preventScroll: true });
  }, [opened]);
  return (
    <Modal.Root
      opened={opened}
      onClose={onClose}
      size={width}
      padding={0}
      yOffset="12vh"
      returnFocus={returnFocus}
      // No movement: the palette is there with the key and gone with the choice.
      transitionProps={{ duration: 0 }}
    >
      <Modal.Overlay backgroundOpacity={0.4} />
      <Modal.Content ref={content} aria-label={label} radius="lg">
        <Modal.Body>{children}</Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
}
