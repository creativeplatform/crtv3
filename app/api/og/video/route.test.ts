import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const { byId, byPlaybackId, lookup, providerPoster } = vi.hoisted(() => ({
  byId: vi.fn(), byPlaybackId: vi.fn(), lookup: vi.fn(), providerPoster: vi.fn(),
}));

vi.mock("@/services/video-assets", () => ({
  getVideoAssetByAssetId: byId,
  getVideoAssetByPlaybackId: byPlaybackId,
}));
vi.mock("node:dns", () => ({ default: { promises: { lookup } } }));
vi.mock("@/services/livepeer-clips", () => ({ getClipThumbnailUrl: providerPoster }));

const thumbnail = "https://api.grove.storage/thumbnail";
const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const assetId = "202611302216551184caa996390ef0";
const fetchThumbnail = vi.fn();

function request(params: Record<string, string>) {
  return new NextRequest(`https://tv.creativeplatform.xyz/api/og/video?${new URLSearchParams(params)}`);
}

beforeEach(() => {
  vi.resetAllMocks();
  lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  fetchThumbnail.mockImplementation(async () =>
    new Response(pngBytes, { headers: { "Content-Type": "image/png" } }),
  );
  vi.stubGlobal("fetch", fetchThumbnail);
});

afterEach(() => vi.unstubAllGlobals());

describe("video share images", () => {
  it.each([assetId, "4dcb44d9-cc8b-49ef-919f-fd03ad2be96c"])(
    "serves the published thumbnail for asset ID %s",
    async (id) => {
      byId.mockResolvedValue({ status: "published", thumbnail_url: thumbnail });
      const response = await GET(request({ id, v: "2" }));
      expect(byId).toHaveBeenCalledWith(id);
      expect(fetchThumbnail).toHaveBeenCalledWith(thumbnail, expect.anything());
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("image/png");
      expect(response.headers.get("Content-Length")).toBe(String(pngBytes.byteLength));
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(pngBytes);
    },
  );

  it("serves the saved thumbnail from a playback ID", async () => {
    byPlaybackId.mockResolvedValue({ status: "minted", thumbnail_url: thumbnail });
    const response = await GET(request({ playbackId: "playback_1" }));
    expect(byPlaybackId).toHaveBeenCalledWith("playback_1");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(pngBytes);
  });

  it("keeps private thumbnails outside the public share image cache", async () => {
    byId.mockResolvedValue({ status: "draft", thumbnail_url: thumbnail });
    byPlaybackId.mockResolvedValue({ status: "draft", thumbnail_url: thumbnail });
    const privateRequests: Record<string, string>[] = [{ id: assetId }, { playbackId: "draft_1" }];
    for (const params of privateRequests) {
      const response = await GET(request(params));
      expect(response.headers.get("Cache-Control")).toContain("s-maxage=60");
      await response.body?.cancel();
    }
    expect(fetchThumbnail).not.toHaveBeenCalled();
    expect(providerPoster).not.toHaveBeenCalled();
  });

  it("uses a short-lived fallback when a published thumbnail is unavailable", async () => {
    byId.mockResolvedValue({ status: "published", thumbnail_url: thumbnail });
    fetchThumbnail.mockImplementation(async () => new Response(null, { status: 503 }));
    const response = await GET(request({ id: assetId }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("image/png");
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=60");
    await response.body?.cancel();
  });
});
