import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const TOKEN_LENS = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const OTHER_LENS = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const OWNER = '0xcccccccccccccccccccccccccccccccccccccccc';
const OTHER_OWNER = '0xdddddddddddddddddddddddddddddddddddddddd';

const mockVerifyLensAccessToken = vi.fn();
const mockRequireWalletAuthFor = vi.fn();
const mockRpc = vi.fn();

vi.mock('botid/server', () => ({
  checkBotId: vi.fn(async () => ({ isBot: false })),
}));

vi.mock('@/lib/middleware/rateLimit', () => ({
  rateLimiters: {
    generous: vi.fn(async () => null),
  },
}));

vi.mock('@/lib/sdk/lens/server/me', () => ({
  verifyLensAccessToken: (...args: unknown[]) => mockVerifyLensAccessToken(...args),
}));

vi.mock('@/lib/auth/require-wallet', () => ({
  requireWalletAuthFor: (...args: unknown[]) => mockRequireWalletAuthFor(...args),
  WalletAuthError: class WalletAuthError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
      this.name = 'WalletAuthError';
    }
  },
}));

vi.mock('@/lib/sdk/supabase/service', () => ({
  supabaseService: {
    rpc: (...args: unknown[]) => mockRpc(...args),
  },
}));

vi.mock('@/lib/utils/logger', () => ({
  serverLogger: { error: vi.fn(), debug: vi.fn(), warn: vi.fn() },
}));

import { POST } from './route';
import { WalletAuthError } from '@/lib/auth/require-wallet';

function linkLensRequest(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/creator-profiles/link-lens', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

function successRpcResult() {
  return {
    data: [
      {
        out_owner_address: OWNER,
        out_lens_account_id: TOKEN_LENS.toLowerCase(),
        out_lens_handle: 'creativetv',
        out_lens_avatar_uri: 'ipfs://avatar',
        out_updated_at: '2026-11-30T00:00:00Z',
      },
    ],
    error: null,
  };
}

describe('link-lens POST security', () => {
  beforeEach(() => {
    mockVerifyLensAccessToken.mockResolvedValue({
      address: TOKEN_LENS,
      app: '0xappappappappappappappappappappappappapp',
      handle: 'creativetv',
      avatarUri: 'ipfs://avatar',
      role: 'owner',
    });
    mockRequireWalletAuthFor.mockResolvedValue({ address: OWNER });
    mockRpc.mockResolvedValue(successRpcResult());
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('returns 400 when accessToken is missing', async () => {
    const response = await POST(linkLensRequest({ owner_address: OWNER }));
    const json = await response.json();
    expect(response.status).toBe(400);
    expect(json.error).toBe('accessToken is required');
  });

  it('returns 400 when owner_address is missing', async () => {
    const response = await POST(linkLensRequest({ accessToken: 'token' }));
    const json = await response.json();
    expect(response.status).toBe(400);
    expect(json.error).toBe('owner_address is required');
  });

  it('returns 401 when Lens token is invalid or expired', async () => {
    mockVerifyLensAccessToken.mockResolvedValue(null);
    const response = await POST(linkLensRequest({ accessToken: 'bad', owner_address: OWNER }));
    const json = await response.json();
    expect(response.status).toBe(401);
    expect(json.error).toBe('Invalid or expired Lens access token');
  });

  it('returns 400 when body lens_account_id mismatches token', async () => {
    const response = await POST(
      linkLensRequest({
        accessToken: 'valid',
        owner_address: OWNER,
        lens_account_id: OTHER_LENS,
      }),
    );
    const json = await response.json();
    expect(response.status).toBe(400);
    expect(json.error).toBe('lens_account_id mismatch with token');
  });

  it('links profile using token-verified Lens account on success', async () => {
    const response = await POST(
      linkLensRequest({ accessToken: 'valid', owner_address: OWNER }),
    );
    const json = await response.json();
    expect(response.status).toBe(200);
    expect(json.success).toBe(true);
    expect(json.lens_account_id).toBe(TOKEN_LENS.toLowerCase());
    expect(json.lens_handle).toBe('creativetv');
    expect(json.lens_avatar_uri).toBe('ipfs://avatar');
    expect(json.owner_address).toBe(OWNER);
    expect(json.updated_at).toBeDefined();
    expect(mockRpc).toHaveBeenCalledWith('link_lens_profile', {
      p_owner_address: OWNER,
      p_lens_account_id: TOKEN_LENS.toLowerCase(),
      p_lens_handle: 'creativetv',
      p_lens_avatar_uri: 'ipfs://avatar',
    });
    expect(mockRequireWalletAuthFor).toHaveBeenCalledWith(
      expect.any(NextRequest),
      OWNER,
    );
  });

  it('returns 409 when Creative TV profile already links a different Lens account', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: 'CLDIF', message: 'This Creative TV profile is already linked to a different Lens account.' },
    });

    const response = await POST(
      linkLensRequest({ accessToken: 'valid', owner_address: OWNER }),
    );
    const json = await response.json();
    expect(response.status).toBe(409);
    expect(json.error).toContain('already linked to a different Lens account');
  });

  it('returns 409 when Lens account already links a different wallet and preserves both records', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: 'CLLNS', message: 'This Lens account is already linked to another Creative TV profile.' },
    });

    const response = await POST(
      linkLensRequest({ accessToken: 'valid', owner_address: OWNER }),
    );
    const json = await response.json();
    expect(response.status).toBe(409);
    expect(json.error).toContain('already linked to another Creative TV profile');
  });

  it('returns 409 on unique-index race for lens_account_id', async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint "creator_profiles_lens_account_id_key"' },
    });

    const response = await POST(
      linkLensRequest({ accessToken: 'valid', owner_address: OWNER }),
    );
    const json = await response.json();
    expect(response.status).toBe(409);
    expect(json.error).toContain('already linked to another Creative TV profile');
  });

  it('returns 401 when wallet signature verification fails', async () => {
    mockRequireWalletAuthFor.mockRejectedValue(
      new WalletAuthError(401, 'Invalid wallet signature'),
    );

    const response = await POST(
      linkLensRequest({ accessToken: 'valid', owner_address: OWNER }),
    );
    const json = await response.json();
    expect(response.status).toBe(401);
    expect(json.success).toBe(false);
    expect(json.error).toBe('Invalid wallet signature');
  });

  it('reconnecting same profile is safe to retry', async () => {
    const response = await POST(
      linkLensRequest({ accessToken: 'valid', owner_address: OWNER }),
    );
    const json = await response.json();
    expect(response.status).toBe(200);
    expect(json.success).toBe(true);
  });

  it('does not return the full profile row or sensitive columns', async () => {
    mockRpc.mockResolvedValue({
      data: [
        {
          out_owner_address: OWNER,
          out_lens_account_id: TOKEN_LENS.toLowerCase(),
          out_lens_handle: 'creativetv',
          out_lens_avatar_uri: 'ipfs://avatar',
          out_updated_at: '2026-11-30T00:00:00Z',
          twin_pinata_gateway_token: 'super-secret',
        },
      ],
      error: null,
    });

    const response = await POST(
      linkLensRequest({ accessToken: 'valid', owner_address: OWNER }),
    );
    const json = await response.json();
    expect(response.status).toBe(200);
    expect(json.out_owner_address).toBeUndefined();
    expect(json.owner_address).toBe(OWNER);
    expect(json.twin_pinata_gateway_token).toBeUndefined();
    expect(json.data).toBeUndefined();
  });
});
