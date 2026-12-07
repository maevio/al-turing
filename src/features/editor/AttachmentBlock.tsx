// File attachments as blocks (MED-02, D-65): name, type and size from the attachment store, and
// buttons to open the file with the system's app or show it in its folder. Both go through a
// read-only copy that Rust writes; files that would run a program are only shown, never opened.
// The block keeps the library's file block format (type "file", props name/url/caption), so
// documents, exports and the drop and paste handling stay the same.
import { createFileBlockConfig, fileParse } from "@blocknote/core";
import { createReactBlockSpec, FileBlockWrapper } from "@blocknote/react";
import { Button, Text } from "@mantine/core";
import {
  File,
  FileArchive,
  FileImage,
  FileMusic,
  FileSpreadsheet,
  FileText,
  FileVideoCamera,
  FolderOpen,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  type AttachmentDetails,
  attachmentDetails,
  openAttachment,
  revealAttachment,
} from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import { formatSize } from "../../ui/format";
import classes from "./AttachmentBlock.module.css";
import { attachmentHash } from "./attachments";

const messageOf = (error: unknown) => String((error as { message?: unknown })?.message ?? error);
const kindOf = (error: unknown) => (error as { kind?: unknown })?.kind;

/** The ending of a file name in capitals ("PDF"), the usual way to name a file type. */
export function typeLabel(name: string): string | null {
  const ending = /\.([A-Za-z0-9]{1,10})$/.exec(name.trim())?.[1];
  return ending ? ending.toUpperCase() : null;
}

function iconFor(mime: string | undefined, name: string): LucideIcon {
  const type = mime ?? "";
  const ending = typeLabel(name) ?? "";
  if (type.startsWith("image/")) return FileImage;
  if (type.startsWith("audio/")) return FileMusic;
  if (type.startsWith("video/")) return FileVideoCamera;
  if (/zip|compressed|tar|gzip|x-7z/.test(type) || ["ZIP", "RAR", "7Z", "GZ"].includes(ending)) {
    return FileArchive;
  }
  if (
    /spreadsheet|excel|csv/.test(type) ||
    ["XLSX", "XLS", "CSV", "ODS", "NUMBERS"].includes(ending)
  ) {
    return FileSpreadsheet;
  }
  if (type.startsWith("text/") || /pdf|document|msword|rtf/.test(type)) return FileText;
  return File;
}

/** A stored file with its name, kind and size, to open or show in the file manager (also in the read view). */
export function AttachmentCard({ url, name }: { url: string; name: string }) {
  const { t, language } = useI18n();
  const hash = attachmentHash(url);
  const [details, setDetails] = useState<AttachmentDetails | null>(null);
  const [problem, setProblem] = useState<{ unsafe: boolean; message: string } | null>(null);

  useEffect(() => {
    if (!hash) return;
    let live = true;
    attachmentDetails(hash).then(
      (found) => live && setDetails(found),
      () => live && setDetails(null),
    );
    return () => {
      live = false;
    };
  }, [hash]);

  const shownName = name || details?.name || t("attachment.unnamed");
  const Icon = iconFor(details?.mime, shownName);
  const facts = [
    typeLabel(shownName) ?? t("attachment.typeUnknown"),
    details ? formatSize(details.size, language) : null,
  ].filter(Boolean);

  const act = (action: (hash: string, name: string) => Promise<void>) => async () => {
    if (!hash) return;
    setProblem(null);
    try {
      await action(hash, shownName);
    } catch (error) {
      setProblem(
        kindOf(error) === "unsafeType"
          ? { unsafe: true, message: t("attachment.unsafe") }
          : { unsafe: false, message: t("attachment.openError", { message: messageOf(error) }) },
      );
    }
  };

  return (
    <div className={classes.card} contentEditable={false} data-attachment={hash ?? "external"}>
      <Icon size={28} className={classes.icon} aria-hidden />
      <div className={classes.text}>
        <span className={classes.name}>{shownName}</span>
        <span className={classes.facts}>{hash ? facts.join(" · ") : t("attachment.external")}</span>
        {problem && (
          <Text size="sm" role="alert" className={classes.problem} data-unsafe={problem.unsafe}>
            {problem.message}
          </Text>
        )}
      </div>
      {hash && (
        <div className={classes.actions}>
          <Button size="compact-sm" variant="default" onClick={act(openAttachment)}>
            {t("attachment.open")}
          </Button>
          <Button
            size="compact-sm"
            variant="subtle"
            leftSection={<FolderOpen size={14} />}
            onClick={act(revealAttachment)}
          >
            {t("attachment.reveal")}
          </Button>
        </div>
      )}
    </div>
  );
}

export const attachmentBlock = createReactBlockSpec(createFileBlockConfig, {
  meta: { fileBlockAccept: ["*/*"] },
  parse: fileParse(),
  render: (props) => (
    <FileBlockWrapper {...props}>
      <AttachmentCard url={props.block.props.url} name={props.block.props.name} />
    </FileBlockWrapper>
  ),
  // Outside the app an "attachment:" address leads nowhere: other programs get the name.
  toExternalHTML: (props) => <p>{props.block.props.name || props.block.props.url}</p>,
});
