// The password generator (M23-3): length and kinds of characters; the password itself is drawn in
// the core from the operating system's randomness (generator.rs).
import {
  ActionIcon,
  Button,
  Group,
  Popover,
  Slider,
  Stack,
  Switch,
  Text,
  Tooltip,
} from "@mantine/core";
import { Dices, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { enigmaGenerate, type GeneratedPassword, type GeneratorOptions } from "../../core/ipc";
import { useI18n } from "../../i18n/I18nProvider";
import classes from "./enigma.module.css";
import { StrengthMeter } from "./StrengthMeter";

const OPTIONS_KEY = "ui.enigma.generator";
const DEFAULTS: GeneratorOptions = {
  length: 20,
  lower: true,
  upper: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: false,
};
const KINDS = ["lower", "upper", "digits", "symbols"] as const;

/** The options used last on this device (they say nothing about any password). */
function storedOptions(): GeneratorOptions {
  try {
    const stored = JSON.parse(globalThis.localStorage?.getItem(OPTIONS_KEY) ?? "null");
    return { ...DEFAULTS, ...(typeof stored === "object" ? stored : null) };
  } catch {
    return DEFAULTS;
  }
}

export function PasswordGenerator({ onUse }: { onUse: (password: string) => void }) {
  const { t } = useI18n();
  const [opened, setOpened] = useState(false);
  const [options, setOptions] = useState<GeneratorOptions>(storedOptions);
  const [generated, setGenerated] = useState<GeneratedPassword | null>(null);
  const [draws, setDraws] = useState(0);
  const anyKind = KINDS.some((kind) => options[kind]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `draws` asks for another password.
  useEffect(() => {
    if (!opened || !anyKind) return;
    let live = true;
    enigmaGenerate(options).then(
      (next) => live && setGenerated(next),
      () => live && setGenerated(null),
    );
    return () => {
      live = false;
    };
  }, [opened, options, draws, anyKind]);

  const change = (changes: Partial<GeneratorOptions>) => {
    const next = { ...options, ...changes };
    setOptions(next);
    try {
      globalThis.localStorage?.setItem(OPTIONS_KEY, JSON.stringify(next));
    } catch {
      // A setting of this device; without storage it is simply not remembered.
    }
  };
  const close = () => {
    setOpened(false);
    setGenerated(null);
  };

  return (
    <Popover
      opened={opened}
      onChange={(open) => (open ? setOpened(true) : close())}
      width={340}
      trapFocus
      withArrow
    >
      <Popover.Target>
        <Tooltip label={t("enigma.generator.open")}>
          <ActionIcon
            variant="default"
            size="lg"
            aria-label={t("enigma.generator.open")}
            onClick={() => (opened ? close() : setOpened(true))}
          >
            <Dices size={18} />
          </ActionIcon>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="sm" role="group" aria-label={t("enigma.generator.title")}>
          <Group gap="xs" wrap="nowrap" align="flex-start">
            <output className={classes.generated} aria-label={t("enigma.generator.result")}>
              {anyKind ? (generated?.password ?? "") : t("enigma.generator.noKind")}
            </output>
            <Tooltip label={t("enigma.generator.again")}>
              <ActionIcon
                variant="subtle"
                aria-label={t("enigma.generator.again")}
                disabled={!anyKind}
                onClick={() => setDraws((count) => count + 1)}
              >
                <RefreshCw size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
          <StrengthMeter score={anyKind && generated ? generated.strength : null} />
          <div>
            <Text size="sm">{t("enigma.generator.length", { length: options.length })}</Text>
            <Slider
              min={8}
              max={64}
              value={options.length}
              onChange={(length) => change({ length })}
              label={null}
              aria-label={t("enigma.generator.lengthLabel")}
            />
          </div>
          {KINDS.map((kind) => (
            <Switch
              key={kind}
              size="sm"
              label={t(`enigma.generator.${kind}`)}
              checked={options[kind]}
              onChange={(event) => change({ [kind]: event.currentTarget.checked })}
            />
          ))}
          <Switch
            size="sm"
            label={t("enigma.generator.avoidAmbiguous")}
            checked={options.avoidAmbiguous}
            onChange={(event) => change({ avoidAmbiguous: event.currentTarget.checked })}
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" size="xs" onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button
              size="xs"
              disabled={!anyKind || !generated}
              onClick={() => {
                if (generated) onUse(generated.password);
                close();
              }}
            >
              {t("enigma.generator.use")}
            </Button>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
