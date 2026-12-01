'use client';

import { useCallback } from 'react';
import { useLogout } from '@/lib/wallet/react';
import { useLensSession } from '@/context/LensSessionContext';
import { clearStoredOrbSession } from '@/lib/sdk/orb/login';

/** Signs out of both Account Kit wallet and Lens session. */
export function useUnifiedLogout() {
  const { logout: walletLogout } = useLogout();
  const { disconnect: disconnectLens } = useLensSession();

  return useCallback(async () => {
    disconnectLens();
    clearStoredOrbSession(); // preserve any legacy Orb links server-side
    await walletLogout();
  }, [disconnectLens, walletLogout]);
}
