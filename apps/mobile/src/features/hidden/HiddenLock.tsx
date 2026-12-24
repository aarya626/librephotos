import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import * as LocalAuthentication from "expo-local-authentication";
import { EmptyState } from "@/components/EmptyState";
import { ScreenHeader } from "@/components/ScreenHeader";
import { useTheme } from "@/theme";

type LockState = "checking" | "locked" | "open";

/**
 * Keeps the Hidden view closed until the phone's owner unlocks it with a
 * fingerprint, face or the screen lock (PIN, pattern or password).
 *
 * It asks on opening, and locks again whenever the app goes to the background,
 * so the phone handed to someone later does not show it. A phone with no screen
 * lock has nothing to check against, so there Hidden opens as before.
 *
 * This guards the app only. "Hidden" is a display flag on the server, and the
 * web app shows the Hidden view to anyone signed in to the account.
 */
export function HiddenLock({ title, children }: { title: string; children: ReactNode }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const [state, setState] = useState<LockState>("checking");
  // True while the system prompt is up: the screen-lock fallback is a screen of
  // its own, and the app is in the background behind it.
  const asking = useRef(false);

  const unlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const level = await LocalAuthentication.getEnrolledLevelAsync();
      if (level === LocalAuthentication.SecurityLevel.NONE) {
        setState("open");
        return;
      }
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: t("hiddenLock.prompt"),
        cancelLabel: t("common.cancel"),
        disableDeviceFallback: false,
      });
      setState(result.success ? "open" : "locked");
    } catch {
      setState("locked");
    } finally {
      asking.current = false;
    }
  }, [t]);

  useEffect(() => {
    void unlock();
  }, [unlock]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "background" && !asking.current) setState("locked");
    });
    return () => subscription.remove();
  }, []);

  if (state === "open") return children;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={["top"]}>
      <ScreenHeader title={title} fallback="/albums" testID="hidden-lock-title" />
      {state === "locked" ? (
        <EmptyState
          testID="hidden-lock"
          icon="lock"
          title={t("hiddenLock.title")}
          body={t("hiddenLock.hint")}
          actionLabel={t("hiddenLock.unlock")}
          onAction={() => void unlock()}
        />
      ) : null}
    </SafeAreaView>
  );
}
