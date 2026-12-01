import { beforeEach, describe, expect, it, vi } from "vitest";
import { mintAndRegisterVideoIP, registerVideoAsIPAsset } from "./story-protocol";
import type { VideoAsset } from "@/lib/types/video-asset";

const mocks = vi.hoisted(() => ({
  verify: vi.fn(), getRow: vi.fn(), createClient: vi.fn(), buildMetadata: vi.fn(),
  mint: vi.fn(), mintWithLicense: vi.fn(), register: vi.fn(),
  getCollection: vi.fn(), updateStatus: vi.fn(), updateRow: vi.fn(),
}));
vi.mock("@/lib/auth/require-wallet", () => ({ verifyWalletAuthArgs: mocks.verify }));
vi.mock("@/lib/sdk/story/client", () => ({ createStoryClient: mocks.createClient }));
vi.mock("@/lib/sdk/story/ip-registration", () => ({ registerIPAsset: mocks.register, attachLicenseTerms: vi.fn() }));
vi.mock("@/lib/sdk/story/spg-service", () => ({
  mintAndRegisterIp: mocks.mint, mintAndRegisterIpAndAttachPilTerms: mocks.mintWithLicense,
}));
vi.mock("@/lib/sdk/story/collection-service", () => ({ getOrCreateCreatorCollection: mocks.getCollection }));
vi.mock("@/lib/sdk/story/ipa-metadata", () => ({ buildAndUploadIpaMetadata: mocks.buildMetadata }));
vi.mock("./video-assets", () => ({ updateVideoAssetStoryIPStatus: mocks.updateStatus }));
vi.mock("@/lib/sdk/supabase/service", () => ({
  createServiceClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          ilike: () => ({ in: () => ({ maybeSingle: mocks.getRow }) }),
        }),
      }),
      update: () => ({ eq: mocks.updateRow }),
    }),
  }),
}));

const creator = "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const auth = { address: creator, timestamp: 1, signature: "0xproof" } as const;
const clientVideo = { id: 7 } as VideoAsset;
const row = {
  id: 7, creator_id: creator, title: "A FrameWorks upload", thumbnail_url: "ipfs://thumb",
  asset_id: "video", playback_id: "playback", metadata_uri: null, status: "published",
};
const metadata = { ipMetadataURI: "ipfs://metadata", ipMetadataHash: "0xdata" };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.verify.mockResolvedValue({ address: creator });
  mocks.getRow.mockResolvedValue({ data: row });
  mocks.buildMetadata.mockResolvedValue(metadata);
  mocks.getCollection.mockResolvedValue("0xcollection");
  mocks.mint.mockResolvedValue({ tokenId: "1", ipId: "0xip", txHash: "0xtx" });
  mocks.register.mockResolvedValue({ ipId: "0xip", txHash: "0xtx" });
  mocks.updateRow.mockResolvedValue({ error: null });
});

describe("Story Protocol metadata for video uploads", () => {
  it("creates and persists Story metadata when FrameWorks has no metadata URI", async () => {
    const result = await mintAndRegisterVideoIP(clientVideo, creator, undefined, undefined, undefined, undefined, auth);
    expect(result.success).toBe(true);
    expect(mocks.buildMetadata).toHaveBeenCalledWith(expect.objectContaining({
      title: row.title, thumbnailUri: row.thumbnail_url,
    }), expect.objectContaining({ creatorAddress: creator, sourceVideoUrl: expect.stringContaining("/discover/video") }));
    expect(mocks.mint).toHaveBeenCalledWith(undefined, expect.objectContaining({
      metadataURI: metadata.ipMetadataURI, metadataHash: metadata.ipMetadataHash,
    }));
    expect(mocks.updateStatus).toHaveBeenCalledWith(row.id, expect.objectContaining({
      story_ip_registered: true, metadata_uri: metadata.ipMetadataURI,
    }));
  });

  it("reuses provider metadata when available", async () => {
    await mintAndRegisterVideoIP(clientVideo, creator, "ipfs://provider", undefined, undefined, undefined, auth);
    expect(mocks.buildMetadata).not.toHaveBeenCalled();
    expect(mocks.mint).toHaveBeenCalledWith(undefined, expect.objectContaining({ metadataURI: "ipfs://provider" }));
  });

  it("stops before a transaction when metadata could not be stored", async () => {
    mocks.buildMetadata.mockRejectedValue(new Error("Storage unavailable"));
    const result = await mintAndRegisterVideoIP(clientVideo, creator, undefined, undefined, undefined, undefined, auth);
    expect(result).toMatchObject({ success: false, error: "Could not save Story Protocol metadata" });
    expect(mocks.getCollection).not.toHaveBeenCalled();
    expect(mocks.mint).not.toHaveBeenCalled();
  });

  it("builds metadata for an existing NFT", async () => {
    mocks.getRow.mockResolvedValue({ data: { ...row, contract_address: "0xnft", token_id: "2" } });
    const result = await registerVideoAsIPAsset(clientVideo, creator, { registerIP: true }, auth);
    expect(result.success).toBe(true);
    expect(mocks.register).toHaveBeenCalledWith(undefined, "0xnft", "2", metadata.ipMetadataURI, metadata.ipMetadataHash);
  });

  it("does not store metadata or mint for a wallet that does not match the creator", async () => {
    mocks.verify.mockResolvedValue({ address: "0xother" });
    const result = await mintAndRegisterVideoIP(clientVideo, creator, undefined, undefined, undefined, undefined, auth);
    expect(result.success).toBe(false);
    expect(mocks.getRow).not.toHaveBeenCalled();
    expect(mocks.buildMetadata).not.toHaveBeenCalled();
    expect(mocks.mint).not.toHaveBeenCalled();
  });
});
