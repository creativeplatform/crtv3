import { NextRequest, NextResponse } from 'next/server';
import { checkBotIdDeep } from '@/lib/middleware/botIdGuard';
import { supabaseService } from '@/lib/sdk/supabase/service';
import { requireWalletAuthFor, WalletAuthError } from '@/lib/auth/require-wallet';
import { serverLogger } from '@/lib/utils/logger';
import { rateLimiters } from '@/lib/middleware/rateLimit';
import { verifyLensAccessToken, type LensMeResult } from '@/lib/sdk/lens/server/me';

export async function POST(request: NextRequest) {
  const verification = await checkBotIdDeep();
  if (verification.isBot) {
    return NextResponse.json({ error: 'Access denied' }, { status: 403 });
  }

  const rl = await rateLimiters.generous(request);
  if (rl) return rl;

  try {
    let body: Record<string, unknown>;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON body' },
        { status: 400 },
      );
    }

    const accessToken = String(body.accessToken ?? '').trim();
    const ownerAddress = String(body.owner_address ?? '').trim().toLowerCase();
    const lensAccountId = body.lens_account_id
      ? String(body.lens_account_id).trim().toLowerCase()
      : undefined;

    if (!accessToken) {
      return NextResponse.json(
        { success: false, error: 'accessToken is required' },
        { status: 400 },
      );
    }

    serverLogger.debug('[link-lens] token metadata:', {
      tokenLength: accessToken.length,
      ownerAddress,
      lensAccountId,
    });

    if (!ownerAddress) {
      return NextResponse.json(
        { success: false, error: 'owner_address is required' },
        { status: 400 },
      );
    }

    let lensMe: LensMeResult | null;
    try {
      lensMe = await verifyLensAccessToken(accessToken);
    } catch (err) {
      serverLogger.error('[link-lens] Lens me query failed:', err);
      return NextResponse.json(
        { success: false, error: 'Could not verify Lens session' },
        { status: 502 },
      );
    }

    if (!lensMe) {
      return NextResponse.json(
        { success: false, error: 'Invalid or expired Lens access token' },
        { status: 401 },
      );
    }

    const resolvedLensAccount = lensMe.address.toLowerCase();

    if (lensAccountId && lensAccountId !== resolvedLensAccount) {
      return NextResponse.json(
        { success: false, error: 'lens_account_id mismatch with token' },
        { status: 400 },
      );
    }

    try {
      await requireWalletAuthFor(request, ownerAddress);
    } catch (authErr) {
      if (authErr instanceof WalletAuthError) {
        return NextResponse.json(
          { success: false, error: authErr.message },
          { status: authErr.status },
        );
      }
      throw authErr;
    }

    if (!supabaseService) {
      return NextResponse.json(
        { success: false, error: 'Database service unavailable' },
        { status: 500 },
      );
    }

    const { data, error } = await supabaseService.rpc('link_lens_profile', {
      p_owner_address: ownerAddress,
      p_lens_account_id: resolvedLensAccount,
      p_lens_handle: lensMe.handle,
      p_lens_avatar_uri: lensMe.avatarUri,
    });

    if (error) {
      serverLogger.error('[link-lens] rpc failed:', error);
      const code = error.code ?? '';
      const message = error.message ?? '';

      if (code === 'CLDIF' || message.includes('already linked to a different Lens account')) {
        return NextResponse.json(
          { success: false, error: 'This Creative TV profile is already linked to a different Lens account.' },
          { status: 409 },
        );
      }

      if (
        code === 'CLLNS' ||
        code === '23505' ||
        message.includes('already linked to another Creative TV profile') ||
        message.includes('creator_profiles_lens_account_id_key') ||
        message.includes('already has a different Lens link') ||
        message.includes('linked elsewhere')
      ) {
        return NextResponse.json(
          { success: false, error: 'This Lens account is already linked to another Creative TV profile.' },
          { status: 409 },
        );
      }

      return NextResponse.json(
        { success: false, error: message || 'Failed to save Lens link' },
        { status: 500 },
      );
    }

    if (!data || !Array.isArray(data) || data.length === 0) {
      return NextResponse.json(
        { success: false, error: 'This Lens account is already linked to another Creative TV profile.' },
        { status: 409 },
      );
    }

    const row = data[0];
    return NextResponse.json({
      success: true,
      owner_address: row.out_owner_address,
      lens_account_id: row.out_lens_account_id,
      lens_handle: row.out_lens_handle,
      lens_avatar_uri: row.out_lens_avatar_uri,
      updated_at: row.out_updated_at,
    });
  } catch (error) {
    serverLogger.error('[link-lens] unexpected error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Internal server error',
      },
      { status: 500 },
    );
  }
}
