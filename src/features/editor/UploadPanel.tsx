// File panel of image blocks with only the upload tab: embedding by web address would load files
// from the network, which the app never does (docs/DEVELOPMENT.md, strict CSP).
import {
  type FilePanelProps,
  UploadTab,
  useComponentsContext,
  useDictionary,
} from "@blocknote/react";
import { useState } from "react";

export function UploadPanel({ blockId }: FilePanelProps) {
  const Components = useComponentsContext();
  const dict = useDictionary();
  const [loading, setLoading] = useState(false);
  const tab = dict.file_panel.upload.title;
  if (!Components) return null;
  return (
    <Components.FilePanel.Root
      className="bn-panel"
      defaultOpenTab={tab}
      openTab={tab}
      setOpenTab={() => {}}
      loading={loading}
      tabs={[{ name: tab, tabPanel: <UploadTab blockId={blockId} setLoading={setLoading} /> }]}
    />
  );
}
