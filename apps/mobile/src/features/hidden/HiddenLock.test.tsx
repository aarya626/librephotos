import { act, fireEvent, waitFor } from "@testing-library/react-native";
import { AppState, Text, type AppStateStatus } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import { HiddenLock } from "./HiddenLock";
import { jsonResponse, makeMockClient, renderWithProviders } from "@/test/test-utils";

jest.mock("expo-local-authentication", () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  getEnrolledLevelAsync: jest.fn(async () => 3),
  authenticateAsync: jest.fn(async () => ({ success: true })),
}));

const authenticate = jest.mocked(LocalAuthentication.authenticateAsync);
const enrolledLevel = jest.mocked(LocalAuthentication.getEnrolledLevelAsync);

function renderLock() {
  return renderWithProviders(
    <HiddenLock title="Hidden">
      <Text testID="hidden-photos">hidden photos</Text>
    </HiddenLock>,
    makeMockClient(async () => jsonResponse({}, 404))
  );
}

/** Captures the app-state listener so a test can send the app to the background. */
function captureAppState() {
  const handlers: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, handler) => {
    handlers.push(handler);
    return { remove: jest.fn() };
  });
  return (state: AppStateStatus) =>
    act(() => {
      for (const handler of handlers) handler(state);
    });
}

describe("HiddenLock", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    enrolledLevel.mockResolvedValue(LocalAuthentication.SecurityLevel.BIOMETRIC_STRONG);
    authenticate.mockResolvedValue({ success: true });
  });

  it("asks for the fingerprint or screen lock, then shows Hidden", async () => {
    const view = renderLock();
    expect(view.queryByTestId("hidden-photos")).toBeNull();
    await waitFor(() => expect(view.getByTestId("hidden-photos")).toBeTruthy());
    expect(authenticate).toHaveBeenCalledWith(expect.objectContaining({ disableDeviceFallback: false }));
  });

  it("stays locked when the prompt is cancelled, and unlocks from the button", async () => {
    authenticate.mockResolvedValueOnce({ success: false, error: "user_cancel" });
    const view = renderLock();
    await waitFor(() => expect(view.getByTestId("hidden-lock")).toBeTruthy());
    expect(view.queryByTestId("hidden-photos")).toBeNull();
    fireEvent.press(view.getByTestId("hidden-lock-action"));
    await waitFor(() => expect(view.getByTestId("hidden-photos")).toBeTruthy());
  });

  it("opens without a prompt on a phone that has no screen lock", async () => {
    enrolledLevel.mockResolvedValueOnce(LocalAuthentication.SecurityLevel.NONE);
    const view = renderLock();
    await waitFor(() => expect(view.getByTestId("hidden-photos")).toBeTruthy());
    expect(authenticate).not.toHaveBeenCalled();
  });

  it("locks again when the app goes to the background", async () => {
    const sendAppTo = captureAppState();
    const view = renderLock();
    await waitFor(() => expect(view.getByTestId("hidden-photos")).toBeTruthy());
    sendAppTo("background");
    expect(view.queryByTestId("hidden-photos")).toBeNull();
    expect(view.getByTestId("hidden-lock")).toBeTruthy();
  });

  it("does not lock behind the screen-lock prompt itself", async () => {
    const sendAppTo = captureAppState();
    let finish: (result: { success: true }) => void = () => {};
    authenticate.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const view = renderLock();
    await waitFor(() => expect(authenticate).toHaveBeenCalled());
    // The PIN screen sends the app to the background while it is up.
    sendAppTo("background");
    sendAppTo("active");
    await act(async () => finish({ success: true }));
    await waitFor(() => expect(view.getByTestId("hidden-photos")).toBeTruthy());
  });
});
