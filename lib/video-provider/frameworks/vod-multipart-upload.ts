export type VodPresignedPart = {
  partNumber?: number;
  url?: string;
  presignedUrl?: string;
};

export type CompletedVodPart = { partNumber: number; etag: string };

export type PutVodPart = (
  url: string,
  body: Blob,
  contentType: string,
  signal: AbortSignal,
  onBytes: (bytes: number) => void,
) => Promise<string>;

class PartUploadError extends Error {
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

function uploadResult(status: number, etag: string | null): string {
  if (status < 200 || status >= 300) {
    throw new PartUploadError(`Upload part failed (${status})`, status === 408 || status === 429 || status >= 500);
  }
  const trimmed = etag?.trim();
  if (!trimmed) throw new PartUploadError('Upload part missing ETag', false);
  return trimmed.startsWith('"') || trimmed.startsWith('W/') ? trimmed : `"${trimmed}"`;
}

const putBrowserPart: PutVodPart = (url, body, contentType, signal, onBytes) =>
  new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const abort = () => request.abort();
    const cleanup = () => signal.removeEventListener('abort', abort);
    request.upload.onprogress = (event) => onBytes(event.loaded);
    request.onload = () => {
      cleanup();
      try {
        resolve(uploadResult(request.status, request.getResponseHeader('ETag')));
      } catch (error) {
        reject(error);
      }
    };
    request.onerror = () => {
      cleanup();
      reject(new Error('Upload connection interrupted'));
    };
    request.onabort = () => {
      cleanup();
      reject(new DOMException('Upload canceled', 'AbortError'));
    };
    try {
      signal.throwIfAborted();
      request.open('PUT', url);
      request.setRequestHeader('Content-Type', contentType);
      signal.addEventListener('abort', abort, { once: true });
      request.send(body);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });

export async function uploadFileViaPresignedParts(
  file: File,
  parts: VodPresignedPart[],
  options?: {
    partSize?: number;
    uploadId?: string;
    concurrency?: 1 | 3;
    onBytesTransferred?: (sent: number, total: number) => void;
    onRetryChange?: (retrying: boolean) => void;
    putPart?: PutVodPart;
    fetchImpl?: typeof fetch;
    maxPartRetries?: number;
    abortVodUpload?: (uploadId: string) => Promise<void>;
  },
): Promise<CompletedVodPart[]> {
  // Use XHR in the browser to report transfer bytes while a part is in flight.
  const fetchPart = options?.fetchImpl;
  const put: PutVodPart = options?.putPart ?? (fetchPart
    ? async (url, body, contentType, signal) => {
        const response = await fetchPart(url, { method: 'PUT', body, signal, headers: { 'Content-Type': contentType } });
        return uploadResult(response.status, response.headers.get('etag'));
      }
    : putBrowserPart);
  const controller = new AbortController();
  const maxRetries = options?.maxPartRetries ?? 2;
  const ordered = [...parts].sort((a, b) => (a.partNumber ?? 0) - (b.partNumber ?? 0));
  const partSize = options?.partSize ?? Math.ceil(file.size / ordered.length);
  const transferred = ordered.map(() => 0);
  const completed: CompletedVodPart[] = [];
  let nextPart = 0;
  let retriesInFlight = 0;
  let sent = 0;
  let failure: { error: unknown } | undefined;

  function reportBytes(index: number, value: number) {
    sent += value - transferred[index]!;
    transferred[index] = value;
    options?.onBytesTransferred?.(sent, file.size);
  }

  async function uploadPart(index: number) {
    const part = ordered[index]!;
    const start = index * partSize;
    const chunk = file.slice(start, start + partSize);
    let retrying = false;
    try {
      for (let attempt = 0; ; attempt++) {
        controller.signal.throwIfAborted();
        try {
          const etag = await put(part.url ?? part.presignedUrl!, chunk, file.type || 'application/octet-stream',
            controller.signal, (bytes) => reportBytes(index, Math.min(bytes, chunk.size)));
          reportBytes(index, chunk.size);
          completed[index] = { partNumber: part.partNumber!, etag };
          return;
        } catch (error) {
          if (controller.signal.aborted) throw error;
          if (attempt >= maxRetries || (error instanceof PartUploadError && !error.retryable)) {
            const detail = error instanceof PartUploadError ? error.message : "Connection interrupted";
            throw new Error(`Upload part ${part.partNumber} failed. ${detail}`);
          }
          reportBytes(index, 0);
          if (!retrying) {
            retrying = true;
            if (++retriesInFlight === 1) options?.onRetryChange?.(true);
          }
          await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
        }
      }
    } finally {
      if (retrying && --retriesInFlight === 0) options?.onRetryChange?.(false);
    }
  }

  async function worker() {
    while (!controller.signal.aborted && nextPart < ordered.length) {
      try {
        await uploadPart(nextPart++);
      } catch (error) {
        failure ??= { error };
        controller.abort();
      }
    }
  }

  try {
    if (!Number.isSafeInteger(partSize) || partSize < 1 || file.size < 1 || !ordered.length ||
      Math.ceil(file.size / partSize) !== ordered.length || ordered.some((part, index) =>
        part.partNumber !== index + 1 || !(part.url ?? part.presignedUrl)?.trim())) {
      throw new Error('Invalid presigned upload parts');
    }
    await Promise.all(Array.from({ length: Math.min(options?.concurrency ?? 1, ordered.length) }, worker));
    if (failure) throw failure.error;
    return completed;
  } catch (error) {
    const uploadId = options?.uploadId?.trim();
    if (uploadId && options?.abortVodUpload) {
      try {
        await options.abortVodUpload(uploadId);
      } catch {
        console.error('[frameworks] Failed to clean up the multipart session');
      }
    }
    throw error;
  }
}
