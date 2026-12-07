// One view's frame in the page stack: a loader while the view's code arrives (views load on first use)
// and, should the view fail while rendering, a notice in its place. The failure stays with that view:
// the sidebar, the tabs and every other open page keep working, and what was saved stays saved.
import { Button, Group, Loader, Stack, Text } from "@mantine/core";
import { AlertTriangle } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode, Suspense } from "react";
import { useI18n } from "../i18n/I18nProvider";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ViewBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // The only trace of the failure for a bug report; it holds no note content.
    console.error("view failed", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <ViewFailed
          message={this.state.error.message}
          onRetry={() => this.setState({ error: null })}
        />
      );
    }
    return <Suspense fallback={<ViewLoading />}>{this.props.children}</Suspense>;
  }
}

function ViewLoading() {
  const { t } = useI18n();
  return <Loader size="sm" aria-label={t("view.loading")} />;
}

function ViewFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <Stack role="alert" gap="sm" align="flex-start" maw={560}>
      <Group gap="xs" wrap="nowrap" c="var(--bw-danger)">
        <AlertTriangle size={16} aria-hidden />
        <Text fw={600} inherit>
          {t("view.failed")}
        </Text>
      </Group>
      <Text size="sm">{t("view.failedText")}</Text>
      <Text size="sm" c="var(--bw-text-muted)">
        {t("view.failedDetails", { message })}
      </Text>
      <Button variant="default" onClick={onRetry}>
        {t("view.retry")}
      </Button>
    </Stack>
  );
}
