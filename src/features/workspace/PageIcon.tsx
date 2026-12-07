// The sign of a page by its kind – text, collection or canvas –, the same wherever pages are listed.
import { FileText, PenLine, Table2 } from "lucide-react";
import type { PageKind } from "./tree";

export function PageIcon({ kind, size = 16 }: { kind: PageKind; size?: number }) {
  if (kind === "database") return <Table2 size={size} aria-hidden />;
  if (kind === "canvas") return <PenLine size={size} aria-hidden />;
  return <FileText size={size} aria-hidden />;
}
