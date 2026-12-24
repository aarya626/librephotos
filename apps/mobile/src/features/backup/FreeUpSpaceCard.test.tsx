import { fireEvent, waitFor } from "@testing-library/react-native";
import { Alert, type AlertButton } from "react-native";
import { sql } from "drizzle-orm";
import * as MediaLibrary from "expo-media-library/legacy";
import {
  createTestDb,
  insertLocalAlbum,
  insertLocalAsset,
  remotePhoto,
  seedRemotePhotos,
  type TestDb,
} from "@librephotos/local-db/testing";
import { renderWithDb } from "@/test/test-utils";
import { useToastStore } from "@/stores/toasts";
import { FreeUpSpaceCard } from "./FreeUpSpaceCard";

jest.mock("expo-media-library/legacy", () => ({
  deleteAssetsAsync: jest.fn(async () => true),
}));

const deleteAssets = jest.mocked(MediaLibrary.deleteAssetsAsync);

/** Press a button of the `Alert.alert` the card raised, by its label. */
function pressAlertButton(spy: jest.SpyInstance<void, Parameters<typeof Alert.alert>>, label: string) {
  const buttons: AlertButton[] = spy.mock.lastCall?.[2] ?? [];
  const button = buttons.find((b) => b.text === label);
  expect(button).toBeTruthy();
  button?.onPress?.();
}

describe("FreeUpSpaceCard", () => {
  let t: TestDb;
  beforeEach(async () => {
    jest.clearAllMocks();
    useToastStore.setState({ toasts: [] });
    t = createTestDb();
    await seedRemotePhotos(t.db, [remotePhoto({ imageHash: "on-server" })]);
  });
  afterEach(() => t.close());

  async function backedUpOnPhone(): Promise<void> {
    await insertLocalAsset(t.db, { id: "a", hash: "on-server" });
    await insertLocalAlbum(t.db, { id: "camera", backupSelection: 1, assetIds: ["a"] });
    await t.db.run(sql`UPDATE local_asset SET size_bytes = 2000000 WHERE id = 'a'`);
  }

  it("removes from the phone what the server keeps, after the user confirms", async () => {
    await backedUpOnPhone();
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const onRemoved = jest.fn<void, []>();
    const view = await renderWithDb(<FreeUpSpaceCard onRemoved={onRemoved} />, t.db);
    await waitFor(() => expect(view.getByTestId("free-up-space-summary")).toHaveTextContent(/2 MB/));

    fireEvent.press(view.getByTestId("free-up-space-button"));
    expect(deleteAssets).not.toHaveBeenCalled();
    pressAlertButton(alert, "Remove");

    await waitFor(() => expect(onRemoved).toHaveBeenCalled());
    expect(deleteAssets).toHaveBeenCalledWith(["a"]);
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(["Removed 1 item from this phone."]);
  });

  it("stops when the user declines Android's own delete dialog", async () => {
    await backedUpOnPhone();
    deleteAssets.mockResolvedValueOnce(false);
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    const onRemoved = jest.fn<void, []>();
    const view = await renderWithDb(<FreeUpSpaceCard onRemoved={onRemoved} />, t.db);
    await waitFor(() => expect(view.getByTestId("free-up-space-button")).toBeTruthy());

    fireEvent.press(view.getByTestId("free-up-space-button"));
    pressAlertButton(alert, "Remove");

    await waitFor(() => expect(deleteAssets).toHaveBeenCalled());
    expect(onRemoved).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it("shows nothing while no file is safely on the server", async () => {
    await insertLocalAsset(t.db, { id: "b", hash: "only-on-phone" });
    await insertLocalAlbum(t.db, { id: "camera", backupSelection: 1, assetIds: ["b"] });
    const view = await renderWithDb(<FreeUpSpaceCard onRemoved={jest.fn()} />, t.db);
    expect(view.queryByTestId("free-up-space")).toBeNull();
  });
});
