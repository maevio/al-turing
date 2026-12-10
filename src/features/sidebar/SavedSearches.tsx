// Saved searches in the sidebar (SR-12, D-148): one click opens the search with a saved input and
// its filters. The context menu of a row (right click or the context-menu key) renames the search
// or deletes it after a confirmation; deleting leaves a flag in the workspace document.
import { Button, Group, Menu, Modal, Stack, Text, TextInput } from "@mantine/core";
import { Pencil, Search, Trash2 } from "lucide-react";
import { type MouseEvent, useState } from "react";
import { useI18n } from "../../i18n/I18nProvider";
import { treeRowHeightPx } from "../../ui/tokens";
import { runSavedSearch } from "../search/GlobalSearch";
import {
  deleteSavedSearch,
  renameSavedSearch,
  type SavedSearch,
  SEARCH_NAME_MAX,
} from "../workspace/savedSearches";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import classes from "./Sidebar.module.css";

type MenuAt = { search: SavedSearch; x: number; y: number };

export function SavedSearches() {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [renaming, setRenaming] = useState<SavedSearch | null>(null);
  const [deleting, setDeleting] = useState<SavedSearch | null>(null);
  const searches = workspace.savedSearches;
  if (searches.length === 0 && !renaming && !deleting) return null;

  const openMenu = (event: MouseEvent<HTMLElement>, search: SavedSearch) => {
    event.preventDefault();
    // The context-menu key gives no pointer position: the menu then opens below the row.
    const bounds = event.currentTarget.getBoundingClientRect();
    const fromKeys = event.clientX === 0 && event.clientY === 0;
    setMenu({
      search,
      x: fromKeys ? bounds.left + bounds.width / 2 : event.clientX,
      y: fromKeys ? bounds.bottom : event.clientY,
    });
  };

  return (
    <nav className={classes.favorites} aria-label={t("savedSearches.title")}>
      <ul className={classes.favoriteList}>
        {searches.map((search) => (
          <li key={search.id}>
            <button
              type="button"
              className={classes.row}
              style={{ height: treeRowHeightPx }}
              title={search.query.trim() || undefined}
              onClick={() => runSavedSearch(search, workspace.pages)}
              onContextMenu={(event) => openMenu(event, search)}
            >
              <Search size={14} aria-hidden />
              <span className={classes.favoriteTitle}>{search.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <Menu
        opened={menu !== null}
        onChange={(opened) => !opened && setMenu(null)}
        position="bottom-start"
        withinPortal
        transitionProps={{ duration: 0 }}
      >
        <Menu.Target>
          <span
            className={classes.menuAnchor}
            style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
            aria-hidden
          />
        </Menu.Target>
        <Menu.Dropdown>
          {menu && (
            <>
              <Menu.Label>{menu.search.name}</Menu.Label>
              <Menu.Item
                leftSection={<Pencil size={14} />}
                onClick={() => setRenaming(menu.search)}
              >
                {t("savedSearches.rename")}
              </Menu.Item>
              <Menu.Item
                color="red"
                leftSection={<Trash2 size={14} />}
                onClick={() => setDeleting(menu.search)}
              >
                {t("savedSearches.delete")}
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
      {renaming && <RenameDialog search={renaming} onClose={() => setRenaming(null)} />}
      {deleting && <DeleteDialog search={deleting} onClose={() => setDeleting(null)} />}
    </nav>
  );
}

// Shown only while a search is chosen, so the title keeps its name until the dialog is gone.
function DeleteDialog({ search, onClose }: { search: SavedSearch; onClose: () => void }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  return (
    <Modal opened onClose={onClose} title={t("savedSearches.deleteTitle", { name: search.name })}>
      <Stack gap="md">
        <Text size="sm">{t("savedSearches.deleteText")}</Text>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("savedSearches.cancel")}
          </Button>
          <Button
            color="red"
            onClick={() => {
              workspace.changeSavedSearches((doc) => deleteSavedSearch(doc, search.id, Date.now()));
              onClose();
            }}
          >
            {t("savedSearches.deleteConfirm")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function RenameDialog({ search, onClose }: { search: SavedSearch; onClose: () => void }) {
  const { t } = useI18n();
  const workspace = useWorkspace();
  const [name, setName] = useState(search.name);
  const [taken, setTaken] = useState(false);
  const rename = () => {
    const result = workspace.changeSavedSearches((doc) => renameSavedSearch(doc, search.id, name));
    if (result === "taken") setTaken(true);
    else onClose();
  };
  return (
    <Modal opened onClose={onClose} title={t("savedSearches.renameTitle")}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          rename();
        }}
      >
        <Stack gap="md">
          <TextInput
            data-autofocus
            label={t("savedSearches.name")}
            value={name}
            maxLength={SEARCH_NAME_MAX}
            error={taken ? t("savedSearches.taken") : undefined}
            onChange={(event) => {
              setName(event.currentTarget.value);
              setTaken(false);
            }}
          />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              {t("savedSearches.cancel")}
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              {t("savedSearches.confirmSave")}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}
