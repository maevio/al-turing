// Backlinks under a page (NAV-16): the blocks on other pages that link to it, each with its text and
// a jump to that block; below, pages naming its title without a link, with "Link" to turn the
// mention into a link. Read from the core's index (derived data, DS-09), asked again whenever the
// page is shown.
import { Button, UnstyledButton } from "@mantine/core";
import { type ReactNode, useEffect, useState } from "react";
import {
  type Backlink,
  backlinks,
  type Backlinks as Found,
  LINK_MARK,
  type Mention,
} from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { useI18n } from "../../i18n/I18nProvider";
import { linkFirstMention } from "../editor/linkMention";
import { toUtf16Ranges } from "../search/charRanges";
import { Marked } from "../search/Marked";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./Backlinks.module.css";

interface Props {
  pageId: string;
  /** Only the visible page asks the core (hidden pages stay mounted, BH-UR-06). */
  active: boolean;
}

/** Sources in the order the core gives them, each with its linking blocks. */
function bySource(links: Backlink[]): Backlink[][] {
  const groups = new Map<string, Backlink[]>();
  for (const link of links) {
    const group = groups.get(link.pageId) ?? [];
    group.push(link);
    groups.set(link.pageId, group);
  }
  return [...groups.values()];
}

export function Backlinks({ pageId, active }: Props) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [found, setFound] = useState<Found | null>(null);
  const [asked, setAsked] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` is the moment to ask again (after linking a mention).
  useEffect(() => {
    if (!active) return;
    let live = true;
    backlinks(pageId).then(
      (result) => live && setFound(result),
      () => live && setFound(null),
    );
    return () => {
      live = false;
    };
  }, [pageId, active, asked]);

  if (!found || (found.links.length === 0 && found.mentions.length === 0)) return null;

  const titleOf = (id: string) => workspace.pages.get(id)?.title || t("editor.titlePlaceholder");
  const open = (target: string, blockId?: string) => {
    workspace.select(target);
    workspace.requestEditorFocus(target, blockId ? { blockId } : {});
  };
  /** The block's text, with the page links in it shown by their current titles. */
  const context = (text: string) => {
    const parts: ReactNode[] = [];
    text.split(LINK_MARK).forEach((part, index) => {
      if (index % 2 === 0) {
        if (part) parts.push(part);
      } else {
        parts.push(
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text never move.
          <span key={index} className={classes.link}>
            {titleOf(part)}
          </span>,
        );
      }
    });
    return parts;
  };
  const link = async (mention: Mention) => {
    setProblem(null);
    const doc = await documents.acquire(mention.pageId);
    let linked = false;
    try {
      linked = linkFirstMention(doc, found.title, pageId);
    } finally {
      await documents.release(mention.pageId);
    }
    if (linked) setAsked((count) => count + 1);
    else setProblem(t("backlinks.notLinked", { title: mention.title }));
  };
  const heading = (path: string[], title: string) => (
    <>
      {path.length > 0 && <span className={classes.path}>{`${path.join(" › ")} › `}</span>}
      {title || t("editor.titlePlaceholder")}
    </>
  );

  return (
    <section className={classes.panel} aria-label={t("backlinks.label")}>
      {found.links.length > 0 && (
        <>
          <h2 className={classes.heading}>{t("backlinks.title", { count: found.links.length })}</h2>
          {bySource(found.links).map((group) => {
            const [first] = group;
            if (!first) return null;
            return (
              <div key={first.pageId} className={classes.source}>
                <UnstyledButton className={classes.page} onClick={() => open(first.pageId)}>
                  {heading(first.path, first.title)}
                </UnstyledButton>
                {group.map((place) => (
                  <UnstyledButton
                    key={place.blockId}
                    className={classes.place}
                    onClick={() => open(place.pageId, place.blockId || undefined)}
                  >
                    {context(place.context)}
                  </UnstyledButton>
                ))}
              </div>
            );
          })}
        </>
      )}
      {found.mentions.length > 0 && (
        <>
          <h2 className={classes.heading}>
            {t("backlinks.mentions", { count: found.mentions.length })}
          </h2>
          {found.mentions.map((mention) => (
            <div key={mention.pageId} className={classes.mention}>
              <div className={classes.source}>
                <UnstyledButton className={classes.page} onClick={() => open(mention.pageId)}>
                  {heading(mention.path, mention.title)}
                </UnstyledButton>
                <span className={classes.excerpt}>
                  <Marked
                    text={mention.excerpt}
                    marks={toUtf16Ranges(mention.excerpt, mention.excerptHighlights)}
                  />
                </span>
              </div>
              <Button
                size="compact-sm"
                variant="default"
                // The link would go into the other page: not while that page is protected (ED-40).
                disabled={workspace.pages.get(mention.pageId)?.readOnly === true}
                title={
                  workspace.pages.get(mention.pageId)?.readOnly ? t("readOnly.blocked") : undefined
                }
                onClick={() => void link(mention)}
              >
                {t("backlinks.link")}
              </Button>
            </div>
          ))}
          {problem && (
            <p role="alert" className={classes.problem}>
              {problem}
            </p>
          )}
        </>
      )}
    </section>
  );
}
