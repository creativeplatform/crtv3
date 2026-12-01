import { describe, expect, it, vi } from "vitest";
import { uploadFileViaPresignedParts } from "./vod-multipart-upload";

describe("vod multipart upload", () => {
  it("PUTs each part and returns ETags", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => '"etag-1"' },
    });

    const file = {
      size: 8,
      type: "video/mp4",
      slice: (start: number, end: number) =>
        new Blob(["01234567".slice(start, end)]),
    } as File;

    const result = await uploadFileViaPresignedParts(
      file,
      [{ partNumber: 1, url: "https://s3.example/part1" }],
      { fetchImpl: fetchMock, partSize: 8 },
    );

    expect(result).toEqual([{ partNumber: 1, etag: '"etag-1"' }]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://s3.example/part1",
      expect.objectContaining({ method: "PUT" }),
    );
  });

  it("retries a failing part and succeeds on the final attempt", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, headers: { get: () => null } })
      .mockResolvedValueOnce({ ok: false, status: 503, headers: { get: () => null } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: { get: () => '"etag-2"' },
      });

    const file = {
      size: 4,
      type: "video/mp4",
      slice: () => new Blob(["test"]),
    } as File;

    const result = await uploadFileViaPresignedParts(
      file,
      [{ partNumber: 1, url: "https://s3.example/p1" }],
      { fetchImpl: fetchMock, partSize: 4, maxPartRetries: 2 },
    );

    expect(result).toEqual([{ partNumber: 1, etag: '"etag-2"' }]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("aborts upload after retries are exhausted", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      headers: { get: () => null },
    });
    const abortMock = vi.fn().mockResolvedValue(undefined);

    const file = {
      size: 4,
      type: "video/mp4",
      slice: () => new Blob(["test"]),
    } as File;

    await expect(
      uploadFileViaPresignedParts(
        file,
        [{ partNumber: 1, url: "https://s3.example/p1" }],
        {
          fetchImpl: fetchMock,
          uploadId: "session-99",
          abortVodUpload: abortMock,
          maxPartRetries: 2,
        },
      ),
    ).rejects.toThrow(/part 1 failed/);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(abortMock).toHaveBeenCalledWith("session-99");
  });

  it("swallows abort errors after part failure", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      headers: { get: () => null },
    });
    const abortMock = vi.fn().mockRejectedValue(new Error("abort network error"));
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const file = {
      size: 4,
      type: "video/mp4",
      slice: () => new Blob(["test"]),
    } as File;

    await expect(
      uploadFileViaPresignedParts(
        file,
        [{ partNumber: 1, url: "https://s3.example/p1" }],
        {
          fetchImpl: fetchMock,
          uploadId: "session-err",
          abortVodUpload: abortMock,
          maxPartRetries: 0,
        },
      ),
    ).rejects.toThrow();

    expect(abortMock).toHaveBeenCalledWith("session-err");
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
it("reports bytes in flight, preserves original bytes, and completes in part-number order", async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const bytes = vi.fn();
  const file = new Blob(["abcdefgh"], { type: "video/mp4" }) as File;
  const parts = [3, 1, 2].map(partNumber => ({ partNumber, url: String(partNumber) }));
  const finished: string[] = [];
  const putPart = vi.fn(async (url, body: Blob, _type, _signal, report) => {
    const content = await body.text();
    expect(content).toBe(({ "1": "abc", "2": "def", "3": "gh" })[url as "1" | "2" | "3"]);
    report(1);
    if (url === "1") await promise;
    finished.push(url);
    return `etag-${url}`;
  });

  const transfer = uploadFileViaPresignedParts(file, parts, {
    partSize: 3,
    concurrency: 3,
    putPart,
    onBytesTransferred: bytes,
  });
  await vi.waitFor(() => expect(finished).toEqual(["2", "3"]));
  expect(bytes).toHaveBeenCalledWith(1, 8);
  expect(bytes).not.toHaveBeenCalledWith(8, 8);
  resolve();
  await expect(transfer).resolves.toEqual([1, 2, 3].map(partNumber => ({ partNumber, etag: `etag-${partNumber}` })));
  expect(bytes).toHaveBeenLastCalledWith(8, 8);
});

it("does not count retried bytes twice", async () => {
  const file = new Blob(["abcd"]) as File;
  const bytes = vi.fn();
  const retry = vi.fn();
  const putPart = vi.fn()
    .mockImplementationOnce(async (_url, _body, _type, _signal, report) => {
      report(3);
      throw new Error("Network interrupted");
    })
    .mockImplementationOnce(async (_url, _body, _type, _signal, report) => {
      report(2);
      return "etag";
    });
  await uploadFileViaPresignedParts(file, [{ partNumber: 1, url: "https://s3.example/1" }], {
    partSize: 4, putPart, onBytesTransferred: bytes, onRetryChange: retry,
  });
  expect(bytes.mock.calls).toEqual([[3, 4], [0, 4], [2, 4], [4, 4]]);
  expect(retry.mock.calls).toEqual([[true], [false]]);
});

it("settles active parts before requesting multipart cleanup", async () => {
  const file = new Blob(["abc"]) as File;
  const parts = [1, 2, 3].map(partNumber => ({ partNumber, url: String(partNumber) }));
  const events: string[] = [];
  const abortVodUpload = vi.fn(async () => { events.push("cleanup"); });
  const transfer = uploadFileViaPresignedParts(file, parts, {
    partSize: 1,
    concurrency: 3,
    maxPartRetries: 0,
    uploadId: "session",
    abortVodUpload,
    putPart: async (url, _body, _type, signal) => {
      if (url === "1") throw new Error("Permanent failure");
      return new Promise((_, reject) => {
        signal.addEventListener("abort", () => {
          events.push(`part ${url} stopped`);
          reject(signal.reason);
        }, { once: true });
      });
    },
  });
  await expect(transfer).rejects.toThrow("Upload part 1 failed");
  expect(events).toEqual(["part 2 stopped", "part 3 stopped", "cleanup"]);
});
