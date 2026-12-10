// The notice box (ED-09, D-134): a set-off box with a symbol, a line of its own and any blocks nested
// below it. Its kind picks the symbol and the tone. The five kinds are the ones Markdown alerts know,
// so a Markdown export and import keep them (crates/notiz-core export/markdown.rs and
// import/markdown.rs). Enter in the box's text starts its sub-blocks; Enter in an empty last
// sub-block leaves the box.
import { createReactBlockSpec, type ReactCustomBlockRenderProps } from "@blocknote/react";
import { Menu, UnstyledButton } from "@mantine/core";
import {
  Check,
  Info,
  Lightbulb,
  type LucideIcon,
  MessageSquareWarning,
  OctagonAlert,
  TriangleAlert,
} from "lucide-react";
import { CALLOUT_KINDS, type CalloutKind } from "../../core/ydoc/pageFormat";
import { useOptionalI18n } from "../../i18n/I18nProvider";
import classes from "./CalloutBlock.module.css";
import { useEditable } from "./pageLock";

export const CALLOUT_SYMBOLS: Record<CalloutKind, LucideIcon> = {
  note: Info,
  tip: Lightbulb,
  important: MessageSquareWarning,
  warning: TriangleAlert,
  caution: OctagonAlert,
};

const config = {
  type: "callout",
  propSchema: { kind: { default: "note", values: CALLOUT_KINDS } },
  content: "inline",
} as const;

type Props = ReactCustomBlockRenderProps<typeof config>;
type Translate = NonNullable<ReturnType<typeof useOptionalI18n>>["t"];

const SYMBOL_PX = 18;

function KindMenu(props: { kind: CalloutKind; choose: (kind: CalloutKind) => void; t: Translate }) {
  const { kind, choose, t } = props;
  const KindSymbol = CALLOUT_SYMBOLS[kind];
  return (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>
        <UnstyledButton
          className={classes.symbolButton}
          aria-label={t("callout.kindButton", { kind: t(`callout.kind.${kind}`) })}
          // Keeps the caret in the text while the menu opens.
          onMouseDown={(event) => event.preventDefault()}
        >
          <KindSymbol size={SYMBOL_PX} aria-hidden />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{t("callout.kinds")}</Menu.Label>
        {CALLOUT_KINDS.map((one) => {
          const OneSymbol = CALLOUT_SYMBOLS[one];
          return (
            <Menu.Item
              key={one}
              leftSection={<OneSymbol size={16} className={classes.menuSymbol} data-kind={one} />}
              rightSection={one === kind ? <Check size={14} aria-hidden /> : null}
              aria-current={one === kind || undefined}
              onClick={() => choose(one)}
            >
              {t(`callout.kind.${one}`)}
            </Menu.Item>
          );
        })}
      </Menu.Dropdown>
    </Menu>
  );
}

function CalloutView({ block, editor, contentRef }: Props) {
  // Outside the app (the rows of the read view, D-88) there are no texts and no menus: the symbol
  // only shows the kind there.
  const i18n = useOptionalI18n();
  const editable = useEditable(editor);
  const kind = block.props.kind;
  const KindSymbol = CALLOUT_SYMBOLS[kind];
  const choose = (next: CalloutKind) => {
    if (next !== kind && editor.getBlock(block.id)) {
      editor.updateBlock(block.id, { props: { kind: next } });
    }
    editor.focus();
  };
  return (
    <div className={classes.callout} data-kind={kind}>
      <span className={classes.symbol} contentEditable={false}>
        {i18n && editable ? (
          <KindMenu kind={kind} choose={choose} t={i18n.t} />
        ) : (
          <KindSymbol
            size={SYMBOL_PX}
            role={i18n ? "img" : undefined}
            aria-label={i18n?.t(`callout.kind.${kind}`)}
            aria-hidden={i18n ? undefined : true}
          />
        )}
      </span>
      <div ref={contentRef} className={classes.text} />
    </div>
  );
}

export const calloutBlock = createReactBlockSpec(config, {
  // Not a boundary for editing, like the library's own text blocks. Otherwise the caret could stop
  // before the box at the very start of a page, and typing there would start a new block.
  meta: { isolating: false },
  render: CalloutView,
  experimental_keyboard: { enter: "into-children", emptyChildEnter: "exit-at-end" },
  // Other programs know no such box; a quote is the nearest they show.
  toExternalHTML: ({ contentRef }) => (
    <blockquote>
      <p ref={contentRef} />
    </blockquote>
  ),
});
