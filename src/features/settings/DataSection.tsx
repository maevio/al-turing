// Export and import (IO-15 lossless archive, IO-11 Markdown, IO-13 HTML, D-84): exporting first, importing below, each
// with a short note, so that importing an export needs an empty workspace is known before the click.
import { Button, Group, Stack, Text } from "@mantine/core";
import { ArrowRightLeft, Download, FileCode, FileText, Upload } from "lucide-react";
import { useI18n } from "../../i18n/I18nProvider";
import type { DataActions } from "./dataActions";
import classes from "./settings.module.css";

export function DataSection({ data, onAppImport }: { data: DataActions; onAppImport: () => void }) {
  const { t } = useI18n();
  return (
    <Stack gap="lg">
      <Stack gap="xs" role="group" aria-labelledby="data-export">
        <Text fw={600} id="data-export">
          {t("data.exportTitle")}
        </Text>
        <Text className={classes.muted}>{t("data.exportHint")}</Text>
        <Group gap="xs">
          <Button
            variant="default"
            leftSection={<Download size={14} />}
            onClick={() => void data.exportAll()}
          >
            {t("data.export")}
          </Button>
          <Button
            variant="default"
            leftSection={<FileText size={14} />}
            onClick={() => void data.exportMarkdown()}
          >
            {t("data.markdown")}
          </Button>
          <Button
            variant="default"
            leftSection={<FileCode size={14} />}
            onClick={() => void data.exportHtml()}
          >
            {t("data.html")}
          </Button>
        </Group>
      </Stack>
      <Stack gap="xs" role="group" aria-labelledby="data-import">
        <Text fw={600} id="data-import">
          {t("data.importTitle")}
        </Text>
        <Text className={classes.muted}>{t("data.importHint")}</Text>
        <Group gap="xs">
          <Button
            variant="default"
            leftSection={<Upload size={14} />}
            onClick={() => void data.importArchive()}
          >
            {t("data.import")}
          </Button>
          <Button
            variant="default"
            leftSection={<Upload size={14} />}
            onClick={() => void data.importMarkdown()}
          >
            {t("data.importMarkdown")}
          </Button>
          <Button
            variant="default"
            leftSection={<ArrowRightLeft size={14} />}
            onClick={onAppImport}
          >
            {t("appImport.button")}
          </Button>
        </Group>
      </Stack>
    </Stack>
  );
}
