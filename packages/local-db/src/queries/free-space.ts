import { sql } from "drizzle-orm";
import type { AppDatabase } from "../types";

/** What "free up space" would remove from the phone: how many files, and their size. */
export type FreeableSummary = { count: number; bytes: number };

/**
 * Camera-roll files that are safe to delete from the phone because the server
 * holds the same bytes.
 *
 * - The match is by content: the phone file's hash is the server photo's image
 *   hash, which LibrePhotos derives from the file's bytes and its owner, so a
 *   file edited after upload no longer matches and stays.
 * - The server copy must still be kept: not in the server's trash, which empties
 *   itself, and not marked removed, which means its file went missing there.
 * - Only files the user backs up are offered: in an album set to back up, and in
 *   none set to exclude. A file kept out of backup on purpose stays on the phone
 *   even when the same bytes reached the server another way.
 */
const FREEABLE = sql`
  FROM local_asset la
  WHERE la.hash IS NOT NULL
    AND la.trashed_at IS NULL
    AND EXISTS (SELECT 1 FROM remote_photo rp
                WHERE rp.image_hash = la.hash AND rp.in_trashcan = 0 AND rp.removed = 0)
    AND EXISTS (SELECT 1 FROM local_album_asset laa JOIN local_album l ON l.id = laa.album_id
                WHERE laa.asset_id = la.id AND l.backup_selection = 1)
    AND NOT EXISTS (SELECT 1 FROM local_album_asset laa JOIN local_album l ON l.id = laa.album_id
                    WHERE laa.asset_id = la.id AND l.backup_selection = 2)`;

export async function freeableSummary(db: AppDatabase): Promise<FreeableSummary> {
  const row = await db.get<{ count: number; bytes: number | null } | undefined>(
    sql`SELECT COUNT(*) AS count, SUM(la.size_bytes) AS bytes ${FREEABLE}`
  );
  return { count: row?.count ?? 0, bytes: row?.bytes ?? 0 };
}

/** The ids of freeable files, oldest first: all of them, or at most `limit`. */
export async function freeableAssetIds(db: AppDatabase, limit = -1): Promise<string[]> {
  const rows = await db.all<{ id: string }>(sql`SELECT la.id ${FREEABLE} ORDER BY la.created_at, la.id LIMIT ${limit}`);
  return rows.map((row) => row.id);
}
