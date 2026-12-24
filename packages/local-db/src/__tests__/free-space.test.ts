import { sql } from "drizzle-orm";
import { createTestDb, type TestDb } from "../testing";
import { insertLocalAlbum, insertLocalAsset, remotePhoto, seedRemotePhotos } from "../fixtures";
import { freeableAssetIds, freeableSummary } from "../queries/free-space";

async function sized(t: TestDb, id: string, bytes: number): Promise<void> {
  await t.db.run(sql`UPDATE local_asset SET size_bytes = ${bytes} WHERE id = ${id}`);
}

describe("free up space", () => {
  let t: TestDb;
  beforeEach(async () => {
    t = createTestDb();
    await seedRemotePhotos(t.db, [
      remotePhoto({ imageHash: "on-server" }),
      remotePhoto({ imageHash: "in-server-trash", inTrashcan: true }),
      remotePhoto({ imageHash: "missing-on-server", removed: true }),
      remotePhoto({ imageHash: "hidden-on-server", hidden: true }),
    ]);
  });
  afterEach(() => t.close());

  it("offers backed-up files whose bytes the server keeps", async () => {
    await insertLocalAsset(t.db, { id: "a", hash: "on-server", createdAt: 2 });
    await insertLocalAsset(t.db, { id: "h", hash: "hidden-on-server", createdAt: 1 });
    await insertLocalAlbum(t.db, { id: "camera", backupSelection: 1, assetIds: ["a", "h"] });
    await sized(t, "a", 3_000_000);
    await sized(t, "h", 1_000_000);
    expect(await freeableSummary(t.db)).toEqual({ count: 2, bytes: 4_000_000 });
    expect(await freeableAssetIds(t.db)).toEqual(["h", "a"]);
  });

  it("keeps files the server does not safely hold", async () => {
    await insertLocalAsset(t.db, { id: "not-uploaded", hash: "only-on-phone" });
    await insertLocalAsset(t.db, { id: "unhashed", hash: null });
    await insertLocalAsset(t.db, { id: "trashed-there", hash: "in-server-trash" });
    await insertLocalAsset(t.db, { id: "missing-there", hash: "missing-on-server" });
    await insertLocalAlbum(t.db, {
      id: "camera",
      backupSelection: 1,
      assetIds: ["not-uploaded", "unhashed", "trashed-there", "missing-there"],
    });
    expect(await freeableSummary(t.db)).toEqual({ count: 0, bytes: 0 });
  });

  it("keeps files outside backup, or in an excluded album", async () => {
    await insertLocalAsset(t.db, { id: "unselected", hash: "on-server" });
    await insertLocalAlbum(t.db, { id: "whatsapp", backupSelection: 0, assetIds: ["unselected"] });
    await insertLocalAsset(t.db, { id: "excluded", hash: "on-server" });
    await insertLocalAlbum(t.db, { id: "camera", backupSelection: 1, assetIds: ["excluded"] });
    await insertLocalAlbum(t.db, { id: "private", backupSelection: 2, assetIds: ["excluded"] });
    expect(await freeableAssetIds(t.db)).toEqual([]);
  });

  it("keeps a file already in the phone's own trash", async () => {
    await insertLocalAsset(t.db, { id: "a", hash: "on-server" });
    await insertLocalAlbum(t.db, { id: "camera", backupSelection: 1, assetIds: ["a"] });
    await t.db.run(sql`UPDATE local_asset SET trashed_at = 1 WHERE id = 'a'`);
    expect(await freeableAssetIds(t.db)).toEqual([]);
  });

  it("hands out ids in batches", async () => {
    for (const id of ["a", "b", "c"]) await insertLocalAsset(t.db, { id, hash: "on-server" });
    await insertLocalAlbum(t.db, { id: "camera", backupSelection: 1, assetIds: ["a", "b", "c"] });
    expect(await freeableAssetIds(t.db, 2)).toHaveLength(2);
  });
});
