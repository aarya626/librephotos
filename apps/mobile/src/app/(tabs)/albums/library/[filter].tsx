import { useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { FilterScreen } from "@/features/photos/FilterScreen";
import { libraryView } from "@/features/photos/libraryViews";
import { HiddenLock } from "@/features/hidden/HiddenLock";
import { StubScreen } from "@/components/StubScreen";

/** One library view (favorites, videos, trash, …), opened from Collections. */
export default function LibraryViewRoute() {
  const { t } = useTranslation();
  const { filter } = useLocalSearchParams<{ filter: string }>();
  const view = libraryView(filter);
  if (!view) return <StubScreen title={t("library.unknown")} />;
  const screen = <FilterScreen filter={view.filter} title={t(view.titleKey)} />;
  // Hidden opens only after the fingerprint or screen lock.
  if (view.filter === "hidden") return <HiddenLock title={t(view.titleKey)}>{screen}</HiddenLock>;
  return screen;
}
