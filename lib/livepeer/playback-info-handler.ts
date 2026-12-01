import { NextRequest, NextResponse } from 'next/server';
import { resolveFrameworksPlaybackAlias } from '@/lib/video-provider/frameworks/playback-alias';
import { getVideoProvider } from '@/lib/video-provider';
import { LIVEPEER_NOT_CONFIGURED } from '@/lib/sdk/livepeer/studioAuth';
import { serverLogger } from '@/lib/utils/logger';
import { handleSignJwt } from './sign-jwt-handler';
import { resolveAuthorizedFrameworksHlsUrl } from '@/lib/video-provider/frameworks/resolve-playback';
import { isVideoAssetId } from '@/lib/video-provider/asset-id';

const ethereumAddressRegex = /^0x[a-fA-F0-9]{40}$/;

/**
 * The failures these branches expect are wrapped by their resolvers in fixed messages. Anything else is an
 * unforeseen exception whose text is not ours: log a fixed reason instead of passing it through, so a future
 * change upstream cannot leak a URL, a database detail or a token into production logs.
 */
const knownPlaybackFailures = new Set([
  'Invalid playback identity',
  'Playback alias lookup unavailable',
  'FrameWorks playback authorization unavailable',
  'FrameWorks playback routing unavailable',
  'Unreviewed FrameWorks playback destination',
]);

function playbackFailureReason(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return knownPlaybackFailures.has(message) ? message : 'unexpected playback failure';
}

/** Only a value that is structurally a video asset id may be logged — never arbitrary query text. */
function loggablePlaybackId(value: string): string | null {
  return isVideoAssetId(value) ? value : null;
}

/**
 * Shared implementation used by both the public platform API route
 * (/api/livepeer/playback-info) and the first-party internal route
 * (/api/internal/playback-info). Callers are responsible for their own
 * access-control layer.
 */
export async function handlePlaybackInfo(request: NextRequest): Promise<NextResponse> {
  try {
    const provider = getVideoProvider();
    if (!provider.isConfigured()) {
      return NextResponse.json(
        { error: 'Video playback is not configured on this deployment', code: LIVEPEER_NOT_CONFIGURED },
        { status: 503 },
      );
    }

    const { searchParams } = new URL(request.url);
    const playbackId = searchParams.get('playbackId');

    if (!playbackId) {
      return NextResponse.json(
        { error: 'Playback ID is required', code: 'PLAYBACK_ID_REQUIRED' },
        { status: 400 },
      );
    }

    if (ethereumAddressRegex.test(playbackId)) {
      return NextResponse.json(
        {
          error:
            'Invalid playback ID format. Expected Livepeer playback ID, received Ethereum address.',
          code: 'INVALID_PLAYBACK_ID',
        },
        { status: 400 },
      );
    }

    let canonicalPlaybackId = playbackId;
    if (provider.id === 'frameworks') {
      try { canonicalPlaybackId = await resolveFrameworksPlaybackAlias(playbackId); }
      catch (error) {
        // Log the branch and its cause: this 503 is intermittent in production (#500), so a response body alone
        // cannot be diagnosed after the fact. The requested id is logged only when it is structurally a video
        // asset id — the resolver rejects arbitrary query text, including URLs, and that text must not reach logs.
        const requested = loggablePlaybackId(playbackId);
        serverLogger.error('[frameworks playback] alias lookup failed', {
          playbackId: requested,
          invalidPlaybackId: requested === null,
          reason: playbackFailureReason(error),
        });
        return NextResponse.json({ error: 'Playback lookup unavailable' }, { status: 503 });
      }
    }
    // Reuse the same owner/publication/MeToken checks as the explicit token endpoint.
    // This is an in-process call, not an HTTP request or an authorization bypass.
    let viewerToken: string | undefined;
    if (provider.id === 'frameworks') {
      const authorization = await handleSignJwt(new NextRequest(request.url, {
        method: 'POST', headers: request.headers,
        body: JSON.stringify({ playbackId: canonicalPlaybackId,
          companionAddress: searchParams.get('companionAddress') ?? undefined }),
      }));
      if (!authorization.ok) return authorization;
      const result = await authorization.json();
      if (typeof result.token !== 'string' || !result.token) {
        serverLogger.error('[frameworks playback] viewer token unavailable', {
          playbackId: loggablePlaybackId(canonicalPlaybackId),
          signJwtStatus: authorization.status,
        });
        return NextResponse.json({ error: 'Playback authorization unavailable' }, { status: 503 });
      }
      viewerToken = result.token;
    }
    const response = await provider.playback.get(canonicalPlaybackId);

    if (response.error) {
      return NextResponse.json(
        {
          error: 'Playback info not found',
          details: response.error,
          code: 'PLAYBACK_NOT_FOUND',
        },
        { status: 404 },
      );
    }

    if (!response.playbackInfo) {
      return NextResponse.json(
        { error: 'Playback info not found', code: 'PLAYBACK_NOT_FOUND' },
        { status: 404 },
      );
    }

    if (viewerToken) {
      const sources = response.playbackInfo.meta?.source ?? [];
      let authorizedUrl: string | undefined;
      try {
        authorizedUrl = sources.length
          ? await resolveAuthorizedFrameworksHlsUrl(canonicalPlaybackId, viewerToken, fetch, {
              verifyDestination: process.env.FRAMEWORKS_PLAYBACK_PROBE === '1',
              logger: serverLogger,
              // The requesting origin, so the probe reports the CORS answer that matters to Chrome.
              origin: new URL(request.url).origin,
            })
          : undefined;
      } catch (error) {
        // The sub-cause of a routing failure was previously discarded here, which is why three production 503s
        // could not be attributed to a branch (#500). Fixed reason only: the resolver wraps its own failures, and
        // anything else must not pass its text through — the resolved URL carries the viewer token.
        serverLogger.error('[frameworks playback] hls resolution failed', {
          playbackId: loggablePlaybackId(canonicalPlaybackId),
          reason: playbackFailureReason(error),
        });
        return NextResponse.json({ error: 'Playback routing unavailable', code: 'PLAYBACK_ROUTING_UNAVAILABLE' }, {
          status: 503, headers: { 'Cache-Control': 'private, no-store' },
        });
      }
      response.playbackInfo = { ...response.playbackInfo, meta: {
        ...response.playbackInfo.meta,
        source: sources.map(source => {
          if (!source.url) return source;
          return { ...source, url: authorizedUrl };
        }),
      } };
    }
    return NextResponse.json(response.playbackInfo, provider.id === 'frameworks'
      ? { headers: { 'Cache-Control': 'private, no-store' } } : undefined);
  } catch (error: unknown) {
    serverLogger.error('Error fetching playback info:', error);

    const message =
      error instanceof Error ? error.message : 'Failed to fetch playback info';

    if (message === 'LIVEPEER_NOT_CONFIGURED') {
      return NextResponse.json(
        {
          error: 'Livepeer is not configured',
          code: LIVEPEER_NOT_CONFIGURED,
        },
        { status: 503 },
      );
    }

    return NextResponse.json(
      {
        error: message,
        code: 'PLAYBACK_INFO_ERROR',
      },
      { status: 500 },
    );
  }
}
