import { videoUrl } from "@librephotos/api-client";
import type { ViewerSlide } from "@librephotos/local-db";

/**
 * Where a video slide plays from, or null to show it as a still.
 *
 * A video still on the phone plays from its own file. Android's media library
 * hands out `file://` URIs, which the player opens directly, so a camera-roll
 * video plays offline and costs no download. iOS hands out `ph://` asset ids,
 * which the player cannot open, so those keep showing a still, as before. A
 * video that lives only on the server streams from it.
 */
export function videoPlaybackUri(
  slide: Pick<ViewerSlide, "type" | "image_hash" | "local_uri">,
  base: string
): string | null {
  if (slide.type !== "video") return null;
  if (slide.local_uri) return slide.local_uri.startsWith("file://") ? slide.local_uri : null;
  return slide.image_hash ? videoUrl(base, slide.image_hash) : null;
}
