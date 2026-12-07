// Link toolbar with an "open" button that asks first and uses the system browser (ED-22) instead
// of the library's window.open, which would try to load the page inside the app's webview. The
// editor's actions open the link, so the library can keep this one component across renders.
import {
  DeleteLinkButton,
  EditLinkButton,
  LinkToolbar,
  type LinkToolbarProps,
  useComponentsContext,
} from "@blocknote/react";
import { ExternalLink } from "lucide-react";
import { useContext } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { EditorActionsContext } from "./editorActions";

export function SafeLinkToolbar(props: LinkToolbarProps) {
  const { t } = useI18n();
  const Components = useComponentsContext();
  const actions = useContext(EditorActionsContext);
  if (!Components) return null;
  return (
    <LinkToolbar {...props}>
      <EditLinkButton
        url={props.url}
        text={props.text}
        range={props.range}
        setToolbarOpen={props.setToolbarOpen}
        setToolbarPositionFrozen={props.setToolbarPositionFrozen}
      />
      <Components.LinkToolbar.Button
        className="bn-button"
        mainTooltip={t("link.openInBrowser")}
        label={t("link.openInBrowser")}
        icon={<ExternalLink size={16} />}
        onClick={() => actions?.openLink(props.url)}
      />
      <DeleteLinkButton range={props.range} setToolbarOpen={props.setToolbarOpen} />
    </LinkToolbar>
  );
}
