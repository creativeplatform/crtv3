// @vitest-environment jsdom

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConnectLensModal } from '@/components/auth/ConnectLensModal';
import { LensSessionProvider, useLensSession, type LensSessionContextValue } from './LensSessionContext';

const appAddress = '0x1111111111111111111111111111111111111111';
const proofAddress = '0x2222222222222222222222222222222222222222';
const walletAddress = '0x3333333333333333333333333333333333333333';
const lensProfile = {
  address: '0x4444444444444444444444444444444444444444',
  handle: 'creative',
  role: 'owner',
} as const;
const externalWallet = {
  address: walletAddress,
  type: 'ethereum',
  walletClientType: 'metamask',
  getEthereumProvider: async () => ({ request: vi.fn() }),
} as const;

const connectWallet = vi.fn();
const authenticateLensAccount = vi.fn();
const fetchAvailableLensAccounts = vi.fn();
let wallets: (typeof externalWallet)[];
let walletCallbacks: {
  onSuccess: (input: { wallet: typeof externalWallet }) => void;
  onError: () => void;
};

vi.mock('@privy-io/react-auth', () => ({
  useWallets: () => ({ wallets }),
  useConnectWallet: (callbacks: typeof walletCallbacks) => {
    walletCallbacks = callbacks;
    return { connectWallet };
  },
}));
vi.mock('@/lib/wallet/react', () => ({
  useUser: () => ({ address: appAddress }),
  useAuthModal: () => ({ openAuthModal: vi.fn() }),
}));
vi.mock('@/lib/hooks/accountkit/useCreatorWalletAddress', () => ({
  useCreatorWalletAddress: () => ({ creatorAddress: appAddress }),
}));
vi.mock('@/lib/auth/useWalletAuth', () => ({
  useWalletAuth: () => ({ getAuthHeaders: async () => ({ 'X-Wallet-Address': proofAddress }) }),
}));
vi.mock('@/lib/auth/require-wallet', () => ({
  getWalletAddressFromAuthHeaders: (headers: Record<string, string>) => headers['X-Wallet-Address'],
}));
vi.mock('@/lib/sdk/lens/session', () => ({
  authenticateLensAccount: (...args: unknown[]) => authenticateLensAccount(...args),
  fetchAvailableLensAccounts: (...args: unknown[]) => fetchAvailableLensAccounts(...args),
  isValidLensSession: () => true,
  getLensSessionAccessToken: () => 'lens-token',
}));
vi.mock('ethereum-blockies-base64', () => ({ default: () => '/profile.png' }));

describe('Connect Lens wallet handoff', () => {
  let root: Root;
  let container: HTMLElement;
  let lens: LensSessionContextValue;
  const request = vi.fn<typeof fetch>();

  function TestConnection() {
    lens = useLensSession();
    return <ConnectLensModal />;
  }

  async function openLensDialog() {
    await act(async () => {
      root.render(<LensSessionProvider><TestConnection /></LensSessionProvider>);
    });
    await act(async () => lens.openConnectModal());
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', request);
    vi.resetAllMocks();
    wallets = [];
    authenticateLensAccount.mockResolvedValue({});
    fetchAvailableLensAccounts.mockResolvedValue([lensProfile]);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('opens the profile picker after MetaMask and keeps confirmation visible after the API saves the link', async () => {
    await openLensDialog();
    connectWallet.mockImplementation(() => expect(lens.isConnectModalOpen).toBe(false));
    await act(async () => lens.connectExternalWallet());
    expect(connectWallet).toHaveBeenCalledOnce();

    await act(async () => lens.closeConnectModal());
    await act(async () => {
      wallets = [externalWallet];
      walletCallbacks.onSuccess({ wallet: externalWallet });
    });
    expect(fetchAvailableLensAccounts).toHaveBeenCalledWith(walletAddress);
    expect(document.body.textContent).toContain('Wallet connected. Choose your Lens profile to sign in.');
    expect(lens.canWrite).toBe(false);
    expect(authenticateLensAccount).not.toHaveBeenCalled();

    let finishLink!: (response: Response) => void;
    request.mockReturnValue(new Promise((resolve) => { finishLink = resolve; }));
    let signIn!: Promise<void>;
    await act(async () => { signIn = lens.selectAccount(lensProfile); });
    expect(lens.canWrite).toBe(false);
    expect(lens.sessionClient).toBeNull();
    expect(document.body.textContent).not.toContain('Lens connected');
    expect(request).toHaveBeenCalledWith('/api/creator-profiles/link-lens', expect.objectContaining({
      body: JSON.stringify({ accessToken: 'lens-token', owner_address: proofAddress, lens_account_id: lensProfile.address }),
    }));

    await act(async () => {
      finishLink(new Response(null, { status: 200 }));
      await signIn;
    });
    expect(lens.canWrite).toBe(true);
    expect(lens.isConnectModalOpen).toBe(true);
    expect(document.body.textContent).toContain('Lens connected');
    expect(document.querySelector('[role="status"]')?.textContent).toContain(lensProfile.handle);
    const done = Array.from(document.querySelectorAll('button')).find((button) => button.textContent === 'Done');
    await act(async () => done?.click());
    expect(lens.isConnectModalOpen).toBe(false);
    expect(lens.canWrite).toBe(true);
  });

  it('can reuse an external wallet and shows a server rejection without marking the session linked', async () => {
    wallets = [externalWallet];
    request.mockResolvedValue(Response.json({ error: 'This Lens profile is already linked.' }, { status: 409 }));
    await openLensDialog();
    expect(document.body.textContent).toContain('Use connected wallet');

    await act(async () => lens.selectExternalWallet(walletAddress));
    expect(connectWallet).not.toHaveBeenCalled();
    await act(async () => lens.selectAccount(lensProfile));
    expect(lens.canWrite).toBe(false);
    expect(lens.sessionClient).toBeNull();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('This Lens profile is already linked.');
  });

  it('returns to wallet selection with an explanation when Privy reports a failed connection', async () => {
    await openLensDialog();
    await act(async () => lens.connectExternalWallet());
    await act(async () => walletCallbacks.onError());
    expect(lens.isConnectModalOpen).toBe(true);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Wallet connection was canceled');
    expect(fetchAvailableLensAccounts).not.toHaveBeenCalled();
  });
});
