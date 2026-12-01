import { describe, expect, it, vi, beforeEach } from 'vitest';

const errorLog = vi.fn();
vi.mock('@/lib/utils/logger', () => ({ serverLogger: { error: errorLog, warn: vi.fn(), info: vi.fn(), debug: vi.fn() } }));

const getPlayback = vi.fn();
vi.mock('@/lib/video-provider', () => ({
  getVideoProvider: () => ({ id: 'frameworks', isConfigured: () => true, playback: { get: getPlayback } }),
}));

const resolveAlias = vi.fn();
vi.mock('@/lib/video-provider/frameworks/playback-alias', () => ({ resolveFrameworksPlaybackAlias: resolveAlias }));

vi.mock('./sign-jwt-handler', () => ({
  handleSignJwt: async () => ({ ok: true, status: 200, json: async () => ({ token: 'viewer-token' }) }),
}));

const resolveHls = vi.fn();
vi.mock('@/lib/video-provider/frameworks/resolve-playback', () => ({ resolveAuthorizedFrameworksHlsUrl: resolveHls }));

const { handlePlaybackInfo } = await import('./playback-info-handler');

const URL_TEXT = 'http://169.254.169.254/latest/meta-data/?playbackId=x';
const signed = (id: string) => new Request(`https://tv.creativeplatform.xyz/api/internal/playback-info?playbackId=${encodeURIComponent(id)}`);

function loggedText(): string {
  return JSON.stringify(errorLog.mock.calls);
}

beforeEach(() => {
  errorLog.mockReset(); resolveAlias.mockReset(); resolveHls.mockReset(); getPlayback.mockReset();
});

describe('playback 503 logging never records caller-supplied text', () => {
  it('drops a rejected playback id instead of logging the query text', async () => {
    resolveAlias.mockRejectedValueOnce(new Error('Invalid playback identity'));
    const res = await handlePlaybackInfo(signed(URL_TEXT) as never);
    expect(res.status).toBe(503);
    const payload = errorLog.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(payload.playbackId).toBeNull();
    expect(payload.invalidPlaybackId).toBe(true);
    expect(payload.reason).toBe('Invalid playback identity');
    expect(loggedText()).not.toContain('169.254.169.254');
    expect(loggedText()).not.toContain('meta-data');
  });

  it('replaces an unforeseen exception message with a fixed reason', async () => {
    resolveAlias.mockRejectedValueOnce(new Error(`connect failed for ${URL_TEXT}`));
    await handlePlaybackInfo(signed('rDb8vjM2GjSExWhl') as never);
    const payload = errorLog.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(payload.reason).toBe('unexpected playback failure');
    expect(payload.playbackId).toBe('rDb8vjM2GjSExWhl');
    expect(loggedText()).not.toContain('169.254.169.254');
  });

  it('keeps the resolved HLS URL out of the routing log even when the error mentions it', async () => {
    resolveAlias.mockResolvedValueOnce('rDb8vjM2GjSExWhl');
    getPlayback.mockResolvedValueOnce({ playbackInfo: { meta: { source: [{ url: 'https://x.frameworks.network/a.m3u8' }] } } });
    resolveHls.mockRejectedValueOnce(new Error('redirect to https://cdn.example/a.m3u8?jwt=secret failed'));
    const res = await handlePlaybackInfo(signed('rDb8vjM2GjSExWhl') as never);
    expect(res.status).toBe(503);
    const payload = errorLog.mock.calls.at(-1)?.[1] as Record<string, unknown>;
    expect(payload.reason).toBe('unexpected playback failure');
    expect(loggedText()).not.toContain('jwt=secret');
    expect(loggedText()).not.toContain('cdn.example');
  });
});
