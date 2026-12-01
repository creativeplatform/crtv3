'use client';

import { useCallback, useMemo } from 'react';
import { useAuthModal, useUser } from '@/lib/wallet/react';
import { useLensSession } from '@/context/LensSessionContext';
import type { SessionClient } from '@lens-protocol/client';
import type { WalletClient } from 'viem';

export type LensWriteAccess = {
  /** Linked Lens profile — required for likes, join group, etc. */
  canWrite: boolean;
  /** Wallet connected but Lens profile not connected yet */
  needsConnect: boolean;
  /** No wallet connected */
  needsWallet: boolean;
  /** Lens connected but session expired / needs reauth */
  needsReauth: boolean;
  lensAccount: string | null;
  walletClient: WalletClient | null;
  getSessionClient: () => Promise<SessionClient>;
  promptWriteAccess: () => void;
};

export function useLensOrbWrite(): LensWriteAccess {
  const user = useUser();
  const {
    sessionClient,
    walletClient,
    status,
    canWrite,
    lensAccount,
    getSessionClient,
    openConnectModal,
  } = useLensSession();
  const { openAuthModal } = useAuthModal();

  const hasWallet = !!user?.address;
  const isConnecting = status === 'connecting' || status === 'authenticating';

  const needsWallet = !hasWallet;
  const needsConnect = hasWallet && !canWrite && !isConnecting;
  const needsReauth = status === 'linked' && !sessionClient;

  const promptWriteAccess = useCallback(() => {
    if (!hasWallet) {
      openAuthModal();
      return;
    }
    openConnectModal();
  }, [hasWallet, openAuthModal, openConnectModal]);

  return useMemo(
    () => ({
      canWrite,
      needsConnect,
      needsWallet,
      needsReauth,
      lensAccount,
      walletClient,
      getSessionClient,
      promptWriteAccess,
    }),
    [
      canWrite,
      needsConnect,
      needsWallet,
      needsReauth,
      lensAccount,
      walletClient,
      getSessionClient,
      promptWriteAccess,
    ],
  );
}

/** New alias preferred by refactored code. */
export const useLensWrite = useLensOrbWrite;
