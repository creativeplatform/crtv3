import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FrameworksGraphqlUnionError } from "../errors";
import { getVideoProvider, resetVideoProviderForTests } from "../index";

describe("frameworks assets (#406)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv("VIDEO_PROVIDER", "frameworks");
    vi.stubEnv("FRAMEWORKS_API_TOKEN", "fw-token");
    vi.stubEnv("FRAMEWORKS_SIGNING_KID", "kid");
    vi.stubEnv("FRAMEWORKS_SIGNING_PRIVATE_KEY", "test-key");
    vi.stubEnv("FRAMEWORKS_GRAPHQL_URL", "https://bridge.example/graphql");
    resetVideoProviderForTests();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    resetVideoProviderForTests();
    fetchMock.mockReset();
  });

  it("maps the native Clip API's done status to playable readiness", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { storageArtifactsConnection: { nodes: [] } } }) });
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { vodAsset: null } }) });
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { clip: { id: 'clip-node', clipHash: 'clip-hash', playbackId: 'clip-play', status: 'done' } } }) });
    const asset = await getVideoProvider().assets.get('clip-hash');
    expect(asset).toMatchObject({ id: 'clip-hash', playbackId: 'clip-play', source: { type: 'clip' }, status: { phase: 'ready' } });
  });

  it("does not apply Clip completion statuses to a VOD", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { storageArtifactsConnection: { nodes: [] } } }) });
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ data: { vodAsset: { id: 'vod', playbackId: 'vod-play', status: 'done' } } }) });
    expect((await getVideoProvider().assets.get('vod'))?.status?.phase).toBe('processing');
  });

  it.each([["TRANSCODE_FAILED", "failed"], ["TRANSCODING", "processing"]])(
    "preserves provider status %s and classifies it as %s",
    async (status, phase) => {
      fetchMock.mockResolvedValueOnce({
        ok: true, status: 200,
        json: async () => ({ data: { storageArtifactsConnection: { nodes: [] } } }),
      });
      fetchMock.mockResolvedValueOnce({
        ok: true, status: 200,
        json: async () => ({ data: { vodAsset: { id: "vod", status } } }),
      });
      expect(await getVideoProvider().assets.get("vod")).toMatchObject({
        status: { phase }, providerProcessingStatus: status,
      });
    },
  );

  it("preserves actionable processing failures without returning provider internals", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          storageArtifactsConnection: {
            nodes: [{
              id: "vod-1",
              artifactHash: "vod-hash",
              kind: "VOD",
              status: "FAILED",
              errorMessage: "processing stalled at 0% on internal-worker-1",
            }],
          },
        },
      }),
    });

    const asset = await getVideoProvider().assets.get("vod-hash");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).query).toContain("errorMessage");
    expect(asset?.status).toEqual({
      phase: "failed",
      errorMessage: expect.stringContaining("Your file reached video storage, but processing stalled."),
    });
    expect(JSON.stringify(asset)).not.toContain("internal-worker-1");
  });

  it("assets.get returns vodAsset summary", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          storageArtifactsConnection: { nodes: [] },
        },
      }),
    });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          vodAsset: {
            id: "vod-1",
            playbackId: "pb-vod",
            title: "Talk",
            status: "ready",
            durationMs: 120000,
          },
        },
      }),
    });

    const asset = await getVideoProvider().assets.get("vod-1");
    expect(asset?.id).toBe("vod-1");
    expect(asset?.status?.phase).toBe("ready");
    expect(asset?.playbackUrl).toContain("pb-vod");
  });

  it("assets.get resolves CHAPTER artifacts via artifactHash before vodAsset", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          storageArtifactsConnection: {
            nodes: [
              {
                id: "chapter-1",
                artifactHash: "chapter-hash",
                playbackId: "pb-ch",
                title: "Broadcast part",
                kind: "CHAPTER",
                status: "ready",
                streamId: "stream-77",
                durationSeconds: 95.4,
              },
            ],
          },
        },
      }),
    });

    const asset = await getVideoProvider().assets.get("chapter-hash");
    expect(asset?.id).toBe("chapter-hash");
    expect(asset?.source?.type).toBe("recording");
    expect(asset?.videoSpec?.duration).toBe(95);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] ?? [];
    const body = JSON.parse(String((init as RequestInit).body));
    expect(body.variables.input.artifactHash).toBe("chapter-hash");
    // StorageArtifact exposes `hash`; VodAsset exposes `artifactHash`.
    expect(body.query).toContain('artifactHash: hash');
  });

  it("create maps createVodUpload for upload pipeline", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          createVodUpload: {
            __typename: "VodUploadSession",
            id: "up-1",
            artifactId: "vod-2",
            artifactHash: "hash-canonical",
            playbackId: "pb-2",
            partSize: 4096,
            parts: [{ partNumber: 1, presignedUrl: "https://s3.example/part1" }],
          },
        },
      }),
    });

    fetchMock.mockResolvedValueOnce({ok:true,json:async()=>({data:{setPlaybackPolicy:{__typename:'VodAsset',artifactHash:'hash-canonical',playbackId:'pb-2',playbackPolicy:{type:'JWT',jwt:{allowedKids:['kid'],requiredAudience:['pb-2']}}}}})});
    const result = (await getVideoProvider().assets.create({
      name: "demo.mp4",
      sizeBytes: 4096,
    })) as {
      data?: {
        tusEndpoint?: string;
        presignedParts?: Array<{ url?: string }>;
        asset?: { id?: string };
      };
    };
    expect(result.data?.asset?.id).toBe("hash-canonical");
    expect(result.data?.tusEndpoint).toBeUndefined();
    expect(result.data?.presignedParts?.[0]?.url).toBe("https://s3.example/part1");
    expect((result.data as { uploadId?: string })?.uploadId).toBe("up-1");

    const [, createInit] = fetchMock.mock.calls[0] ?? [];
    const createBody = JSON.parse(String((createInit as RequestInit).body));
    expect(createBody.variables.input.sizeBytes).toBe(4096);
    expect(createBody.variables.input.sizeBytes).not.toBe(1);
  });

  it("rejects create when sizeBytes is omitted", async () => {
    await expect(getVideoProvider().assets.create({ name: "demo.mp4" })).rejects.toThrow(
      /sizeBytes/i,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const chapterArtifactNode = {
    id: "chapter-node-id",
    artifactHash: "0xchapterhash1111",
    playbackId: "pb-ch-round",
    title: "Chapter clip",
    kind: "CHAPTER" as const,
    status: "ready",
    streamId: "stream-ch",
    durationSeconds: 12,
  };

  const dvrArtifactNode = {
    id: "dvr-node-id",
    artifactHash: "0xdvrhash2222",
    playbackId: "pb-dvr-round",
    title: "DVR clip",
    kind: "DVR" as const,
    status: "ready",
    streamId: "stream-dvr",
    durationSeconds: 45,
  };

  async function expectStorageArtifactRoundTrip(node: typeof chapterArtifactNode) {
    const hash = node.artifactHash;
    const assetsApi = getVideoProvider().assets;

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          storageArtifactsConnection: { nodes: [node] },
        },
      }),
    });
    const listed = await assetsApi.listRecentRecordings(5);
    expect(listed[0]?.id).toBe(hash);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          storageArtifactsConnection: { nodes: [node] },
        },
      }),
    });
    const got = await assetsApi.get(hash);
    expect(got?.id).toBe(hash);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          deleteVodAsset: { __typename: "DeleteSuccess", success: true },
        },
      }),
    });
    await assetsApi.delete(hash);

    const getCall = fetchMock.mock.calls.at(-2);
    const deleteCall = fetchMock.mock.calls.at(-1);
    const getBody = JSON.parse(String((getCall?.[1] as RequestInit).body));
    const deleteBody = JSON.parse(String((deleteCall?.[1] as RequestInit).body));
    expect(getBody.variables.input.artifactHash).toBe(hash);
    expect(deleteBody.variables.id).toBe(hash);
  }

  it("CHAPTER storage artifact list → get → delete round-trip uses artifactHash", async () => {
    await expectStorageArtifactRoundTrip(chapterArtifactNode);
  });

  it("DVR storage artifact list → get → delete round-trip uses artifactHash", async () => {
    await expectStorageArtifactRoundTrip(dvrArtifactNode);
  });

  it("getAll returns { data: Asset[] } shape for fetchAllAssets", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          storageArtifactsConnection: {
            nodes: [{ id: "vod-1", playbackId: "pb-1", title: "Demo", status: "ready" }],
          },
        },
      }),
    });

    const response = (await getVideoProvider().assets.getAll()) as {
      data?: Array<{ id: string }>;
      assets?: unknown;
    };
    expect(response.assets).toBeUndefined();
    expect(response.data?.[0]?.id).toBe("vod-1");
  });

  describe("GraphQL union handling (#440)", () => {
    const unionCases = {
      create: {
        field: "createVodUpload",
        invoke: () =>
          getVideoProvider().assets.create({ name: "demo.mp4", sizeBytes: 1024 }),
        errors: ["AuthError", "ValidationError", "UnexpectedResult"] as const,
      },
      completeUpload: {
        field: "completeVodUpload",
        invoke: () =>
          (
            getVideoProvider().assets as {
              completeUpload: (body: unknown) => Promise<unknown>;
            }
          ).completeUpload({
            uploadId: "up-1",
            parts: [{ partNumber: 1, etag: '"e"' }],
          }),
        errors: ["AuthError", "NotFoundError", "ValidationError", "UnexpectedResult"] as const,
      },
      deleteVodAsset: {
        field: "deleteVodAsset",
        invoke: () => getVideoProvider().assets.delete("vod-del"),
        errors: ["AuthError", "NotFoundError", "ValidationError", "UnexpectedResult"] as const,
      },
    };

    for (const [label, config] of Object.entries(unionCases)) {
      for (const typename of config.errors) {
        it(`${label} throws FrameworksGraphqlUnionError on ${typename}`, async () => {
          fetchMock.mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({
              data: {
                [config.field]: {
                  __typename: typename,
                  message: `${typename} from ${label}`,
                },
              },
            }),
          });

          await expect(config.invoke()).rejects.toMatchObject({
            name: "FrameworksGraphqlUnionError",
            graphqlTypename: typename,
            message: `${typename} from ${label}`,
          });
        });
      }
    }
  });

  it("abortUpload throws FrameworksGraphqlUnionError on non-DeleteSuccess", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        data: {
          abortVodUpload: {
            __typename: "NotFoundError",
            message: "session gone",
          },
        },
      }),
    });

    const assets = getVideoProvider().assets as { abortUpload?: (id: string) => Promise<void> };
    await expect(assets.abortUpload?.("up-abort")).rejects.toMatchObject({
      name: "FrameworksGraphqlUnionError",
      graphqlTypename: "NotFoundError",
    });
  });

  it("abortUpload propagates transport errors", async () => {
    fetchMock.mockRejectedValueOnce(new Error("network down"));

    const assets = getVideoProvider().assets as { abortUpload?: (id: string) => Promise<void> };
    await expect(assets.abortUpload?.("up-net")).rejects.toThrow(/network down/i);
  });

  it("refuses URL imports before a provider mutation can expose media", async () => {
    await expect(getVideoProvider().assets.createViaUrl({url:'https://cdn.example/video.mp4'})).rejects.toThrow(/protected multipart/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
