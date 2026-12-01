import { beforeEach, describe, expect, it, vi } from "vitest";
import { getUploadDraft, listUploadDrafts } from "./upload-drafts";

const { verify, from } = vi.hoisted(() => ({ verify: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/auth/require-wallet", () => ({ verifyWalletAuthArgs: verify }));
vi.mock("@/lib/sdk/supabase/service", () => ({ createServiceClient: () => ({ from }) }));

const auth = { address: "0xreader", timestamp: 1, signature: "0xproof" } as const;
const draft = { id: 12, asset_id: "artifact", creator_id: auth.address, title: "Draft", creator_metoken_id: null };
const rows = [draft, { ...draft, id: 13, creator_id: "0xother" }, { ...draft, id: 14, status: "published" }, { ...draft, id: 15, source_type: "Clip" }]
  .map(row => ({ source_type: "Upload", status: "draft", ...row }));

beforeEach(() => {
  vi.resetAllMocks();
  verify.mockResolvedValue({ address: auth.address });
  from.mockImplementation((table: string) => {
    if (table === "video_collaborators") {
      const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
        limit: vi.fn(async () => ({ data: [{ video_id: draft.id }], error: null })) };
      return query;
    }
    let result = rows;
    type DraftRow = (typeof rows)[number];
    const filter = (column: keyof DraftRow, value: DraftRow[keyof DraftRow]) => {
      result = result.filter(row => row[column] === value);
      return query;
    };
    const query = { select: () => query, eq: filter, ilike: filter, order: () => query,
      limit: async () => ({ data: result, error: null }),
      maybeSingle: async () => ({ data: result[0] ?? null, error: null }) };
    return query;
  });
});

describe("upload drafts", () => {
  it("lists and restores only the verified creator's upload drafts", async () => {
    expect(await listUploadDrafts(auth)).toEqual([expect.objectContaining(draft)]);
    expect(await getUploadDraft(auth, draft.id)).toEqual({
      draft: expect.objectContaining(draft), hasCollaborators: true,
    });
  });

  it("returns no draft for a different wallet, published video, or clip", async () => {
    for (const id of [13, 14, 15]) expect(await getUploadDraft(auth, id)).toBeNull();
    expect(from).not.toHaveBeenCalledWith("video_collaborators");
  });

  it("rejects invalid proof before reading drafts", async () => {
    verify.mockRejectedValue(new Error("Invalid wallet proof"));
    await expect(listUploadDrafts(auth)).rejects.toThrow("Invalid wallet proof");
    expect(from).not.toHaveBeenCalled();
  });
});
