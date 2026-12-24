import { videoUrl } from "@librephotos/api-client";
import { videoPlaybackUri } from "./videoSource";

const BASE = "https://test.local";

describe("videoPlaybackUri", () => {
  it("leaves photos to the image path", () => {
    expect(videoPlaybackUri({ type: "image", image_hash: "h1", local_uri: null }, BASE)).toBeNull();
  });

  it("plays a video still on the phone from its own file", () => {
    const uri = "file:///storage/emulated/0/DCIM/Camera/VID_1.mp4";
    expect(videoPlaybackUri({ type: "video", image_hash: "h1", local_uri: uri }, BASE)).toBe(uri);
    expect(videoPlaybackUri({ type: "video", image_hash: null, local_uri: uri }, BASE)).toBe(uri);
  });

  it("keeps a still for a photo-library id the player cannot open", () => {
    expect(videoPlaybackUri({ type: "video", image_hash: "h1", local_uri: "ph://ABC" }, BASE)).toBeNull();
  });

  it("streams a video that is only on the server", () => {
    expect(videoPlaybackUri({ type: "video", image_hash: "h1", local_uri: null }, BASE)).toBe(videoUrl(BASE, "h1"));
  });

  it("has nothing to play without a file or a hash", () => {
    expect(videoPlaybackUri({ type: "video", image_hash: null, local_uri: null }, BASE)).toBeNull();
  });
});
