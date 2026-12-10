// The picture at the head of a page (ED-35), across the whole width above the title. Which part of it
// shows moves up and down: drag the picture, or use the arrow keys on its position control. Changing
// and removing it are at hand while the pointer or the focus is on the picture. Pages keep it in the
// page tree, records through the core; `useCover` is the same for both.
import { ActionIcon, FileButton, Tooltip } from "@mantine/core";
import { ImageUp, MoveVertical, Trash2 } from "lucide-react";
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { showNotice } from "../../ui/notice";
import { uploadFile } from "./attachments";
import { type HistoryAction, historyAction } from "./historyKeys";
import classes from "./PageCover.module.css";
import { usePictureUrl } from "./usePictureUrl";

/** The picture of a page's head, and which part of it shows: 0 its top, 100 its bottom. */
export interface CoverValue {
  url: string;
  y: number;
}

/** A new picture shows its middle. */
const MIDDLE = 50;
/** How far one arrow key moves the part shown. */
const KEY_STEP = 5;
/** A moved position that did not arrive (the save failed) falls back after this long. */
const SETTLE_MS = 1500;
/**
 * The arrow keys save once they rest this long: a run of presses is one step to undo, for a page as
 * for a record, and one write.
 */
const KEY_SAVE_MS = 400;
/** How long the focus waits for the band or the button that is about to appear. */
const FOCUS_WAIT_MS = 3000;

export const clampCoverY = (y: number) => Math.min(100, Math.max(0, Math.round(y)));

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);

interface CoverOptions {
  cover: CoverValue | null;
  /** Writes the cover, or (null) takes it away. */
  save: (cover: CoverValue | null) => void;
  /** Undo and redo pressed on the cover's controls: they belong to where the cover is kept. */
  onHistory: (action: HistoryAction) => void;
  /** Beside a view (a record's peek) the band stays inside the panel. */
  inset?: boolean;
  /** A protected page (ED-40): the picture shows, nothing changes it. */
  locked?: boolean;
}

/**
 * The band with the cover (nothing without one) and the button that adds one (nothing with one), for
 * the caller to place: the band above everything, the button among the page's actions (D-127). The
 * button takes no room in the page itself, so the text starts where it does without a cover.
 */
export function useCover({ cover, save, onHistory, inset = false, locked = false }: CoverOptions): {
  band: ReactNode;
  add: ReactNode;
} {
  const { t } = useI18n();
  // Where the focus goes once the cover has come or gone through the controls: the button or the
  // band that takes the place of the one used, so that undo works on with the next key.
  const pendingFocus = useRef<{ to: "band" | "add"; at: number } | null>(null);
  const focusNext = (to: "band" | "add") => {
    pendingFocus.current = { to, at: Date.now() };
  };
  const claimFocus = (to: "band" | "add") => {
    const pending = pendingFocus.current;
    if (pending?.to !== to || Date.now() - pending.at > FOCUS_WAIT_MS) return false;
    pendingFocus.current = null;
    return true;
  };

  const choose = (file: File) => {
    if (!file.type.startsWith("image/")) {
      showNotice(t("cover.notImage"));
      return;
    }
    uploadFile(file)
      .then((url) => {
        focusNext("band");
        save({ url, y: MIDDLE });
      })
      .catch((error: unknown) => showNotice(t("cover.failed", { message: messageOf(error) })));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const action = historyAction(event);
    if (!action) return;
    event.preventDefault();
    // Undoing brings a cover back or takes it away: the focus follows to what appears.
    focusNext(cover ? "add" : "band");
    onHistory(action);
  };

  if (locked) {
    return { band: cover && <LockedCover cover={cover} inset={inset} />, add: null };
  }
  if (!cover) {
    return {
      band: null,
      add: (
        <AddCoverButton
          claimFocus={() => claimFocus("add")}
          onChoose={choose}
          onKeyDown={onKeyDown}
        />
      ),
    };
  }
  return {
    band: (
      <PageCover
        cover={cover}
        inset={inset}
        claimFocus={() => claimFocus("band")}
        onChoose={choose}
        onMove={(y) => save({ url: cover.url, y })}
        onRemove={() => {
          focusNext("add");
          save(null);
        }}
        onKeyDown={onKeyDown}
      />
    ),
    add: null,
  };
}

/** The picture alone, at the part chosen for it. */
function LockedCover({ cover, inset }: { cover: CoverValue; inset: boolean }) {
  const { t } = useI18n();
  const picture = usePictureUrl(cover.url);
  return (
    <div
      className={classes.cover}
      role="img"
      aria-label={t("cover.label")}
      data-inset={inset || undefined}
    >
      {picture && (
        <img
          className={classes.picture}
          src={picture}
          alt=""
          draggable={false}
          style={{ objectPosition: `50% ${cover.y}%` }}
        />
      )}
    </div>
  );
}

interface CoverProps {
  cover: CoverValue;
  inset: boolean;
  /** Whether the band takes the focus as it appears. */
  claimFocus: () => boolean;
  onChoose: (file: File) => void;
  onMove: (y: number) => void;
  onRemove: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

function PageCover({
  cover,
  inset,
  claimFocus,
  onChoose,
  onMove,
  onRemove,
  onKeyDown,
}: CoverProps) {
  const { t } = useI18n();
  const picture = usePictureUrl(cover.url);
  const image = useRef<HTMLImageElement>(null);
  const slider = useRef<HTMLDivElement>(null);
  const claim = useRef(claimFocus);
  claim.current = claimFocus;
  useEffect(() => {
    if (claim.current()) slider.current?.focus();
  }, []);
  const drag = useRef<{ pointer: number; from: number; start: number; room: number } | null>(null);
  // The part shown while it is being moved, and until the new position has arrived.
  const [moved, setMoved] = useState<number | null>(null);
  const y = moved ?? cover.y;

  // A position set with the keys and not saved yet. Saved before anything else happens to the
  // cover (undo, another picture, removing it) and when the page is left.
  const pending = useRef<{ y: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  const saved = useRef({ onMove, y: cover.y });
  saved.current = { onMove, y: cover.y };
  const flush = useCallback(() => {
    const waiting = pending.current;
    if (!waiting) return;
    clearTimeout(waiting.timer);
    pending.current = null;
    if (waiting.y !== saved.current.y) saved.current.onMove(waiting.y);
  }, []);
  useEffect(() => flush, [flush]);

  useEffect(() => {
    if (moved === null || drag.current) return;
    if (moved === cover.y) {
      setMoved(null);
      return;
    }
    const later = setTimeout(() => setMoved(null), SETTLE_MS);
    return () => clearTimeout(later);
  }, [moved, cover.y]);

  /** How far the picture reaches beyond the band, from top to bottom, in pixels. */
  const room = () => {
    const shown = image.current;
    if (!shown?.naturalWidth) return 0;
    const height = (shown.naturalHeight * shown.clientWidth) / shown.naturalWidth;
    return Math.max(0, height - shown.clientHeight);
  };
  const move = (next: number, later = false) => {
    const value = clampCoverY(next);
    setMoved(value);
    if (pending.current) clearTimeout(pending.current.timer);
    pending.current = { y: value, timer: setTimeout(flush, KEY_SAVE_MS) };
    if (!later) flush();
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("button, [role=slider]")) return;
    const space = room();
    if (space <= 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { pointer: event.pointerId, from: event.clientY, start: y, room: space };
    setMoved(y);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    // Pulling the picture down brings more of its top into the band.
    setMoved(clampCoverY(current.start - ((event.clientY - current.from) / current.room) * 100));
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    move(moved ?? current.start);
  };
  const onPositionKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const next =
      event.key === "ArrowUp"
        ? y - KEY_STEP
        : event.key === "ArrowDown"
          ? y + KEY_STEP
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? 100
              : null;
    if (next === null) return;
    event.preventDefault();
    move(next, true);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: the picture and its controls under one name, not a form's fieldset.
    <div
      className={classes.cover}
      role="group"
      aria-label={t("cover.label")}
      data-inset={inset || undefined}
      data-dragging={drag.current ? true : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={(event) => {
        if (historyAction(event)) {
          // What undo goes back from is saved first; then the band shows what is stored.
          flush();
          setMoved(null);
        }
        onKeyDown(event);
      }}
    >
      {picture && (
        <img
          ref={image}
          className={classes.picture}
          src={picture}
          alt=""
          draggable={false}
          style={{ objectPosition: `50% ${y}%` }}
        />
      )}
      <div className={classes.actions}>
        <Tooltip label={t("cover.position")}>
          <div
            ref={slider}
            role="slider"
            tabIndex={0}
            className={classes.position}
            aria-label={t("cover.position")}
            aria-orientation="vertical"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={y}
            aria-valuetext={t("cover.positionValue", { percent: y })}
            onKeyDown={onPositionKey}
          >
            <MoveVertical size={16} aria-hidden />
          </div>
        </Tooltip>
        <FileButton
          accept="image/*"
          onChange={(file) => {
            flush();
            if (file) onChoose(file);
          }}
        >
          {(props) => (
            <Tooltip label={t("cover.change")}>
              <ActionIcon {...props} variant="default" aria-label={t("cover.change")}>
                <ImageUp size={16} />
              </ActionIcon>
            </Tooltip>
          )}
        </FileButton>
        <Tooltip label={t("cover.remove")}>
          <ActionIcon
            variant="default"
            aria-label={t("cover.remove")}
            onClick={() => {
              flush();
              onRemove();
            }}
          >
            <Trash2 size={16} />
          </ActionIcon>
        </Tooltip>
      </div>
    </div>
  );
}

interface AddProps {
  /** Whether the button takes the focus as it appears. */
  claimFocus: () => boolean;
  onChoose: (file: File) => void;
  onKeyDown: (event: KeyboardEvent) => void;
}

function AddCoverButton({ claimFocus, onChoose, onKeyDown }: AddProps) {
  const { t } = useI18n();
  const button = useRef<HTMLButtonElement>(null);
  const claim = useRef(claimFocus);
  claim.current = claimFocus;
  useEffect(() => {
    if (claim.current()) button.current?.focus();
  }, []);
  return (
    <FileButton accept="image/*" onChange={(file) => file && onChoose(file)}>
      {(props) => (
        <Tooltip label={t("cover.add")}>
          <ActionIcon
            {...props}
            ref={button}
            variant="subtle"
            color="gray"
            aria-label={t("cover.add")}
            onKeyDown={onKeyDown}
          >
            <ImageUp size={16} />
          </ActionIcon>
        </Tooltip>
      )}
    </FileButton>
  );
}
