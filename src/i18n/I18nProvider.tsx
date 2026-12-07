import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { detectLanguage, isLanguage, type Language, type MessageKey, translate } from "./messages";

const STORAGE_KEY = "ui.language";

interface I18nContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

// The language is a per-device UI preference, not user data, so localStorage is acceptable here.
// Storage can be unavailable (privacy settings); the UI must work without it.
function readStoredLanguage(): Language | null {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    return isLanguage(stored) ? stored : null;
  } catch {
    return null;
  }
}

function storeLanguage(language: Language): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, language);
  } catch {
    // Not critical: the choice simply is not remembered.
  }
}

function initialLanguage(initial: Language | undefined): Language {
  if (initial) return initial;
  return readStoredLanguage() ?? detectLanguage(globalThis.navigator?.languages ?? []);
}

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Language }) {
  const [language, setLanguageState] = useState<Language>(() => initialLanguage(initial));

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback((next: Language) => {
    storeLanguage(next);
    setLanguageState(next);
  }, []);

  const value = useMemo<I18nContextValue>(
    () => ({ language, setLanguage, t: (key, params) => translate(language, key, params) }),
    [language, setLanguage],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside <I18nProvider>");
  return context;
}

/**
 * The texts where the app may not be around: the editor library draws some blocks outside of it
 * (the rows of the read view, D-88), and there this gives `null` instead of failing.
 */
export function useOptionalI18n(): I18nContextValue | null {
  return useContext(I18nContext);
}
