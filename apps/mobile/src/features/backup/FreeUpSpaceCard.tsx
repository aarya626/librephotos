import { useCallback, useState } from "react";
import { Alert, Pressable, Text } from "react-native";
import { useTranslation } from "react-i18next";
import * as MediaLibrary from "expo-media-library/legacy";
import { freeableAssetIds, freeableSummary, type FreeableSummary } from "@librephotos/local-db";
import { Card } from "@/components/Card";
import { useDb, useReactiveQuery } from "@/db/provider";
import { formatBytes } from "@/lib/format";
import { useToastStore } from "@/stores/toasts";
import { useTheme } from "@/theme";

/** Android asks once per call to delete; a thousand files is one confirmation. */
const DELETE_BATCH = 1000;
const NOTHING: FreeableSummary = { count: 0, bytes: 0 };

/**
 * Offers to delete from the phone the backed-up photos and videos whose bytes
 * the server keeps (`freeableSummary` says which). They stay in the app: once a
 * phone file is gone, the timeline shows the server copy instead.
 *
 * Android confirms each batch in a system dialog of its own, so nothing leaves
 * the phone without a second yes there. A batch declined in that dialog ends
 * the run. The device scan then drops the deleted files from the mirror.
 */
export function FreeUpSpaceCard({ onRemoved }: { onRemoved: () => void }) {
  const { t } = useTranslation();
  const theme = useTheme();
  const db = useDb();
  const pushToast = useToastStore((s) => s.push);
  const [busy, setBusy] = useState(false);
  const { data: freeable } = useReactiveQuery(["freeable-summary"], (d) => freeableSummary(d), NOTHING, {
    tables: ["local_asset", "remote_photo", "local_album", "local_album_asset"],
  });

  const remove = useCallback(async () => {
    setBusy(true);
    let removed = 0;
    try {
      const ids = await freeableAssetIds(db);
      for (let start = 0; start < ids.length; start += DELETE_BATCH) {
        const batch = ids.slice(start, start + DELETE_BATCH);
        if (!(await MediaLibrary.deleteAssetsAsync(batch))) break;
        removed += batch.length;
      }
    } catch {
      pushToast({ level: "error", message: t("freeUpSpace.failed") });
    } finally {
      setBusy(false);
    }
    if (removed > 0) {
      pushToast({ level: "info", message: t("freeUpSpace.done", { count: removed }) });
      onRemoved();
    }
  }, [db, onRemoved, pushToast, t]);

  const confirm = useCallback(() => {
    Alert.alert(t("freeUpSpace.confirmTitle", { count: freeable.count }), t("freeUpSpace.confirmBody"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("freeUpSpace.confirm"), style: "destructive", onPress: () => void remove() },
    ]);
  }, [freeable.count, remove, t]);

  if (freeable.count === 0) return null;
  return (
    <Card title={t("freeUpSpace.title")} testID="free-up-space">
      <Text testID="free-up-space-summary" style={{ color: theme.muted, fontSize: 13 }}>
        {t("freeUpSpace.summary", { count: freeable.count, size: formatBytes(freeable.bytes) })}
      </Text>
      <Pressable
        testID="free-up-space-button"
        accessibilityRole="button"
        onPress={confirm}
        disabled={busy}
        style={{
          opacity: busy ? 0.5 : 1,
          backgroundColor: theme.background,
          borderColor: theme.border,
          borderWidth: 1,
          borderRadius: 10,
          paddingVertical: 12,
          alignItems: "center",
        }}
      >
        <Text style={{ color: theme.brand, fontWeight: "600" }}>{t("freeUpSpace.action")}</Text>
      </Pressable>
    </Card>
  );
}
