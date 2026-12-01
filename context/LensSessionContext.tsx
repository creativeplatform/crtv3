'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useWallets, useConnectWallet } from '@privy-io/react-auth';
import { useAuthModal, useUser } from '@/lib/wallet/react';
import { useWalletAuth } from '@/lib/auth/useWalletAuth';
import { useCreatorWalletAddress } from '@/lib/hooks/accountkit/useCreatorWalletAddress';
import type { SessionClient } from '@lens-protocol/client';
import type { WalletClient, Address } from 'viem';
import { createWalletClient, custom, getAddress } from 'viem';
import { toast } from 'sonner';
import {
  authenticateLensAccount,
  fetchAvailableLensAccounts,
  getLensSessionAccessToken,
  isValidLensSession,
  type LensAvailableAccount,
} from '@/lib/sdk/lens/session';
import { getWalletAddressFromAuthHeaders } from '@/lib/auth/require-wallet';
import { getLensChain } from '@/lib/sdk/lens/chains';

export type LensSessionStatus = 'idle' | 'wallet-picker' | 'connecting' | 'selecting' | 'authenticating' | 'linked';

export type LensSessionContextValue = {
  sessionClient: SessionClient | null;
  walletClient: WalletClient | null;
  selectedAccount: LensAvailableAccount | null;
  availableAccounts: LensAvailableAccount[];
  status: LensSessionStatus;
  isConnectModalOpen: boolean;
  connectError: string | null;
  lensAccount: Address | null;
  canWrite: boolean;
  openConnectModal: () => void;
  closeConnectModal: () => void;
  clearConnectError: () => void;
  connectEmbeddedWallet: () => Promise<void>;
  connectExternalWallet: () => void;
  connectedExternalWallets: Address[];
  selectExternalWallet: (address: Address) => Promise<void>;
  chooseWallet: () => void;
  selectAccount: (account: LensAvailableAccount) => Promise<void>;
  disconnect: () => void;
  syncSession: () => Promise<SessionClient | null>;
  getSessionClient: () => Promise<SessionClient>;
};

const LensSessionContext = createContext<LensSessionContextValue | null>(null);

export function LensSessionProvider({ children }: { children: React.ReactNode }) {
  const [sessionClient, setSessionClient] = useState<SessionClient | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<LensAvailableAccount | null>(null);
  const [availableAccounts, setAvailableAccounts] = useState<LensAvailableAccount[]>([]);
  const [activeSigner, setActiveSigner] = useState<WalletClient | null>(null);
  const [status, setStatus] = useState<LensSessionStatus>('idle');
  const [isConnectModalOpen, setIsConnectModalOpen] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [linkedWalletAddress, setLinkedWalletAddress] = useState<Address | null>(null);
  const externalConnectionPending = useRef(false);

  const { openAuthModal } = useAuthModal();
  const { wallets } = useWallets();
  const user = useUser();
  const { creatorAddress: walletAddress } = useCreatorWalletAddress();
  const { getAuthHeaders } = useWalletAuth();

  const appWalletAddress = (walletAddress ?? user?.address) as Address | undefined;
  const connectedExternalWallets = useMemo(() => [...new Set(wallets
    .filter((wallet) => wallet.walletClientType !== 'privy')
    .map((wallet) => getAddress(wallet.address)))], [wallets]);

  const lensAccount = useMemo(() => {
    if (!selectedAccount) return null;
    return selectedAccount.address as Address;
  }, [selectedAccount]);

  const canWrite = useMemo(() => {
    return status === 'linked' && !!sessionClient && !!selectedAccount;
  }, [status, sessionClient, selectedAccount]);

  const clearSession = useCallback(
    (options?: { notify?: boolean }) => {
      externalConnectionPending.current = false;
      setSessionClient(null);
      setSelectedAccount(null);
      setAvailableAccounts([]);
      setActiveSigner(null);
      setStatus('idle');
      setConnectError(null);
      setLinkedWalletAddress(null);
      if (options?.notify !== false) {
        toast.info('Your Lens session ended. Connect again to post and interact.');
      }
    },
    [],
  );

  const disconnect = useCallback(() => {
    clearSession();
    toast.success('Disconnected from Lens');
  }, [clearSession]);

  // Clear session when the Creative TV wallet or identity changes.
  useEffect(() => {
    if (!linkedWalletAddress) return;
    const current = (appWalletAddress ?? '').toLowerCase();
    const linked = linkedWalletAddress.toLowerCase();
    const signer = activeSigner?.account?.address.toLowerCase();
    if (current !== linked || !wallets.some((wallet) => wallet.address.toLowerCase() === signer)) {
      clearSession();
    }
  }, [appWalletAddress, linkedWalletAddress, activeSigner, wallets, clearSession]);

  const persistLink = useCallback(
    async (session: SessionClient, account: LensAvailableAccount) => {
      const accessToken = getLensSessionAccessToken(session);
      if (!accessToken || !appWalletAddress) {
        throw new Error('Sign in to Creative TV before connecting Lens.');
      }

      const authHeaders = await getAuthHeaders();
      const ownerAddress =
        getWalletAddressFromAuthHeaders(authHeaders) || appWalletAddress.toLowerCase();

      const res = await fetch('/api/creator-profiles/link-lens', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          accessToken,
          owner_address: ownerAddress,
          lens_account_id: account.address,
        }),
      });

      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error || `Link failed (${res.status})`);
      }
    },
    [appWalletAddress, getAuthHeaders],
  );

  const authenticateWithAccount = useCallback(
    async (account: LensAvailableAccount, signer: WalletClient) => {
      setStatus('authenticating');
      setConnectError(null);
      try {
        const session = await authenticateLensAccount(signer, account);
        const valid = isValidLensSession(session);
        if (!valid) {
          throw new Error('Lens session is not valid');
        }
        await persistLink(session, account);
        setSelectedAccount(account);
        setSessionClient(session);
        setLinkedWalletAddress(appWalletAddress ?? null);
        setStatus('linked');
        toast.success('Lens profile connected');
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Lens authentication failed';
        setConnectError(message);
        setStatus('selecting');
        toast.error(message);
      }
    },
    [appWalletAddress, persistLink],
  );

  const loadAvailableAccounts = useCallback(async (signer: WalletClient) => {
    const signerAddress = signer.account?.address;
    if (!signerAddress) throw new Error('Cannot determine signer address');
    const accounts = await fetchAvailableLensAccounts(signerAddress);

    if (accounts.length === 0) {
      setStatus('idle');
      setConnectError('No Lens profile found for this wallet. Connect another wallet.');
      return;
    }

    setActiveSigner(signer);
    setAvailableAccounts(accounts);
    setStatus('selecting');
  }, []);

  const loadConnectedWallet = useCallback(async (wallet: {
    address: string;
    getEthereumProvider: () => ReturnType<(typeof wallets)[number]['getEthereumProvider']>;
  }) => {
    setConnectError(null);
    setActiveSigner(null);
    setAvailableAccounts([]);
    setStatus('connecting');
    try {
      const provider = await wallet.getEthereumProvider();
      await loadAvailableAccounts(createWalletClient({
        account: getAddress(wallet.address),
        chain: getLensChain(),
        transport: custom(provider),
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load Lens accounts';
      setConnectError(message);
      setStatus('idle');
    }
  }, [loadAvailableAccounts]);

  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet }) => {
      if (!externalConnectionPending.current) return;
      externalConnectionPending.current = false;
      setIsConnectModalOpen(true);
      if (wallet.type === 'ethereum') {
        void loadConnectedWallet(wallet);
      } else {
        setStatus('idle');
        setConnectError('Connect an Ethereum wallet for Lens.');
      }
    },
    onError: () => {
      if (!externalConnectionPending.current) return;
      externalConnectionPending.current = false;
      setStatus('idle');
      setConnectError('Wallet connection was canceled or could not be completed. Choose a wallet to try again.');
      setIsConnectModalOpen(true);
    },
  });

  const connectEmbeddedWallet = useCallback(async () => {
    const wallet = wallets.find((item) => item.walletClientType === 'privy');
    if (!wallet) {
      setConnectError('Your Creative TV wallet is unavailable. Connect another wallet.');
      return;
    }
    await loadConnectedWallet(wallet);
  }, [wallets, loadConnectedWallet]);

  const selectExternalWallet = useCallback(async (address: Address) => {
    const wallet = wallets.find((item) => item.walletClientType !== 'privy'
      && item.address.toLowerCase() === address.toLowerCase());
    if (!wallet) {
      setConnectError('This wallet disconnected. Connect it again to continue.');
      return;
    }
    await loadConnectedWallet(wallet);
  }, [wallets, loadConnectedWallet]);

  const connectExternalWallet = useCallback(() => {
    setConnectError(null);
    setIsConnectModalOpen(false);
    setStatus('wallet-picker');
  }, []);

  // Give the Lens dialog a chance to close before Privy takes focus.
  useEffect(() => {
    if (status !== 'wallet-picker' || externalConnectionPending.current) return;
    externalConnectionPending.current = true;
    connectWallet({ walletChainType: 'ethereum-only' });
  }, [status, connectWallet]);

  const chooseWallet = useCallback(() => {
    setStatus('idle');
    setConnectError(null);
    setAvailableAccounts([]);
    setActiveSigner(null);
  }, []);

  const selectAccount = useCallback(async (account: LensAvailableAccount) => {
    if (!activeSigner) {
      setConnectError('Wallet signer not available');
      return;
    }
    await authenticateWithAccount(account, activeSigner);
  }, [activeSigner, authenticateWithAccount]);

  const openConnectModal = useCallback(() => {
    if (status === 'wallet-picker') return;
    if (!appWalletAddress) {
      openAuthModal();
      return;
    }
    setConnectError(null);
    setIsConnectModalOpen(true);
  }, [appWalletAddress, openAuthModal, status]);

  const closeConnectModal = useCallback(() => {
    if (externalConnectionPending.current) return;
    setIsConnectModalOpen(false);
  }, []);

  const syncSession = useCallback(async () => {
    if (!sessionClient) return null;
    const valid = isValidLensSession(sessionClient);
    if (valid) return sessionClient;
    clearSession({ notify: false });
    return null;
  }, [sessionClient, clearSession]);

  const getSessionClient = useCallback(async () => {
    if (!sessionClient) {
      throw new Error('Connect your Lens profile to interact on Lens');
    }
    const synced = await syncSession();
    if (!synced) {
      throw new Error('Your Lens session expired. Connect again.');
    }
    return synced;
  }, [sessionClient, syncSession]);

  // Listen for logout / wallet disconnect.
  useEffect(() => {
    const handler = () => {
      clearSession({ notify: false });
    };
    if (typeof window === 'undefined') return;
    window.addEventListener('crtv:wallet-disconnected', handler);
    return () => window.removeEventListener('crtv:wallet-disconnected', handler);
  }, [clearSession]);

  const value = useMemo<LensSessionContextValue>(
    () => ({
      sessionClient,
      walletClient: activeSigner,
      selectedAccount,
      availableAccounts,
      status,
      isConnectModalOpen,
      connectError,
      lensAccount,
      canWrite,
      openConnectModal,
      closeConnectModal,
      clearConnectError: () => setConnectError(null),
      connectEmbeddedWallet,
      connectExternalWallet,
      connectedExternalWallets,
      selectExternalWallet,
      chooseWallet,
      selectAccount,
      disconnect,
      syncSession,
      getSessionClient,
    }),
    [
      sessionClient,
      activeSigner,
      selectedAccount,
      availableAccounts,
      status,
      isConnectModalOpen,
      connectError,
      lensAccount,
      canWrite,
      openConnectModal,
      closeConnectModal,
      connectEmbeddedWallet,
      connectExternalWallet,
      connectedExternalWallets,
      selectExternalWallet,
      chooseWallet,
      selectAccount,
      disconnect,
      syncSession,
      getSessionClient,
    ],
  );

  return (
    <LensSessionContext.Provider value={value}>{children}</LensSessionContext.Provider>
  );
}

export function useLensSession(): LensSessionContextValue {
  const ctx = useContext(LensSessionContext);
  if (!ctx) {
    throw new Error('useLensSession must be used within LensSessionProvider');
  }
  return ctx;
}
