import { act, fireEvent, type RenderResult } from "@testing-library/react-native";
import { useVideoPlayer } from "expo-video";
import { PhotoViewerScreen } from "./PhotoViewerScreen";
import { useSettingsStore } from "@/stores/settings";
import { useAuthStore } from "@/stores/auth";
import { jsonResponse, makeMockClient, renderWithDb, settleDb } from "@/test/test-utils";
import {
  createTestDb,
  insertLocalAlbum,
  insertLocalAsset,
  remotePhoto,
  seedRemotePhotos,
  type TestDb,
} from "@librephotos/local-db/testing";
import SELF_USER from "../../../../../packages/api-client/src/__tests__/fixtures/user.json";

/** Edits would kick a real sync run; the engine is not under test here. */
jest.mock("@/sync/triggers", () => ({ notifyOutboxWrite: jest.fn<void, unknown[]>() }));
jest.mock("@/sync/run", () => ({ runSync: jest.fn(async () => null) }));
jest.mock("./useImagePixelSize", () => ({
  useImagePixelSize: jest.fn(() => ({ width: 1440, height: 1080 })),
}));

type VideoPlayerMock = ReturnType<typeof useVideoPlayer>;

function isPlayer(value: unknown): value is VideoPlayerMock {
  return typeof value === "object" && value !== null && "addListener" in value && "pause" in value;
}

/** The player of the video mounted last: only the slide on screen gets one. */
function lastPlayer(): VideoPlayerMock {
  const players: VideoPlayerMock[] = [];
  for (const result of jest.mocked(useVideoPlayer).mock.results) {
    const value: unknown = result.value;
    if (isPlayer(value) && !players.includes(value)) players.push(value);
  }
  const player = players.at(-1);
  if (!player) throw new Error("no video player was made");
  return player;
}

function fire(player: VideoPlayerMock, event: string, payload: object = {}) {
  for (const [name, listener] of [...jest.mocked(player.addListener).mock.calls]) {
    if (name === event) act(() => void Reflect.apply(listener, undefined, [payload]));
  }
}

/** A video slide is the one on screen when it plays: other video slides show a poster. */
function isPlaying(view: Pick<RenderResult, "getByTestId">, testID: string): boolean {
  return view.getByTestId(testID).props.player !== undefined;
}

/** The server answers with the user's own settings, seconds per photo included. */
function clientWithInterval(seconds: number) {
  return makeMockClient(async (url) => {
    if (url.includes("/user/1/")) return jsonResponse({ ...SELF_USER, id: 1, slideshow_interval: seconds });
    return jsonResponse({}, 404);
  });
}

describe("PhotoViewerScreen slideshow", () => {
  let t: TestDb;
  beforeEach(async () => {
    jest.clearAllMocks();
    useSettingsStore.setState({ serverUrl: "https://test.local" });
    useAuthStore.setState({ userId: 1 });
    globalThis.__mockSearchParams = { id: "hashA" };
    t = createTestDb();
    // Newest first: a photo, then a video, then the last photo.
    await seedRemotePhotos(t.db, [
      remotePhoto({ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", imageHash: "hashA", timestamp: Date.UTC(2024, 0, 3) }),
      remotePhoto({
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        imageHash: "hashV",
        type: "video",
        timestamp: Date.UTC(2024, 0, 2),
      }),
      remotePhoto({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", imageHash: "hashC", timestamp: Date.UTC(2024, 0, 1) }),
    ]);
  });
  afterEach(() => {
    jest.useRealTimers();
    t.close();
    globalThis.__mockSearchParams = undefined;
  });

  async function startSlideshow(seconds: number) {
    const view = await renderWithDb(<PhotoViewerScreen />, t.db, clientWithInterval(seconds));
    await settleDb();
    fireEvent.press(view.getByTestId("viewer-more"));
    jest.useFakeTimers();
    fireEvent.press(view.getByTestId("viewer-menu-slideshow"));
    return view;
  }

  it("shows each photo for the user's own interval, not a fixed one", async () => {
    const view = await startSlideshow(2);
    act(() => void jest.advanceTimersByTime(1_999));
    expect(isPlaying(view, "viewer-video-hashV")).toBe(false);
    act(() => void jest.advanceTimersByTime(1));
    expect(isPlaying(view, "viewer-video-hashV")).toBe(true);
  });

  it("plays a video to its end before moving on", async () => {
    const view = await startSlideshow(2);
    act(() => void jest.advanceTimersByTime(2_000));
    expect(isPlaying(view, "viewer-video-hashV")).toBe(true);
    // A minute on, the video is still playing: no timer cuts it off.
    act(() => void jest.advanceTimersByTime(60_000));
    expect(isPlaying(view, "viewer-video-hashV")).toBe(true);
    fire(lastPlayer(), "playToEnd");
    expect(isPlaying(view, "viewer-video-hashV")).toBe(false);
    // The last photo gets its time, then the slideshow ends and the controls come back.
    expect(view.queryByTestId("viewer-info")).toBeNull();
    act(() => void jest.advanceTimersByTime(2_000));
    expect(view.getByTestId("viewer-info")).toBeTruthy();
  });

  it("gives a video that cannot play a photo's time", async () => {
    const view = await startSlideshow(2);
    act(() => void jest.advanceTimersByTime(2_000));
    fire(lastPlayer(), "statusChange", { status: "error" });
    act(() => void jest.advanceTimersByTime(1_999));
    expect(isPlaying(view, "viewer-video-hashV")).toBe(true);
    act(() => void jest.advanceTimersByTime(1));
    expect(isPlaying(view, "viewer-video-hashV")).toBe(false);
  });

  it("stops when the user taps", async () => {
    const view = await startSlideshow(2);
    act(() => void jest.advanceTimersByTime(2_000));
    fireEvent.press(view.getByTestId("viewer-video-hashV"));
    fire(lastPlayer(), "playToEnd");
    expect(isPlaying(view, "viewer-video-hashV")).toBe(true);
    expect(view.getByTestId("viewer-info")).toBeTruthy();
  });
});

describe("PhotoViewerScreen videos still on the phone", () => {
  let t: TestDb;
  beforeEach(() => {
    jest.clearAllMocks();
    useSettingsStore.setState({ serverUrl: "https://test.local" });
    useAuthStore.setState({ userId: 1 });
    t = createTestDb();
  });
  afterEach(() => {
    t.close();
    globalThis.__mockSearchParams = undefined;
  });

  it("plays a camera-roll video from its own file", async () => {
    const uri = "file:///storage/emulated/0/DCIM/Camera/VID_1.mp4";
    await insertLocalAsset(t.db, { id: "L1", hash: null, type: "video", uri });
    await insertLocalAlbum(t.db, { id: "cam", backupSelection: 1, assetIds: ["L1"] });
    globalThis.__mockSearchParams = { id: "L1" };
    const view = await renderWithDb(<PhotoViewerScreen />, t.db);
    expect(isPlaying(view, "viewer-video-L1")).toBe(true);
    expect(jest.mocked(useVideoPlayer)).toHaveBeenCalledWith({ uri, headers: {} }, expect.any(Function));
  });

  it("keeps a still for a photo-library id the player cannot open", async () => {
    await insertLocalAsset(t.db, { id: "L2", hash: null, type: "video", uri: "ph://L2" });
    await insertLocalAlbum(t.db, { id: "cam", backupSelection: 1, assetIds: ["L2"] });
    globalThis.__mockSearchParams = { id: "L2" };
    const view = await renderWithDb(<PhotoViewerScreen />, t.db);
    expect(view.getByTestId("viewer-image-L2")).toBeTruthy();
  });
});
