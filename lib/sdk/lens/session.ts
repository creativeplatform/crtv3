import { PublicClient, type SessionClient } from '@lens-protocol/client';
import { fetchAccountsAvailable } from '@lens-protocol/client/actions';
import { signMessageWith } from '@lens-protocol/client/viem';
import { evmAddress, type Cursor } from '@lens-protocol/types';
import type { Address, WalletClient } from 'viem';
import { getLensSessionAppAddress } from '@/lib/sdk/lens/app-address';
import { getLensSdkEnvironment } from '@/lib/sdk/lens/create-client';

export type LensAvailableAccount = {
  address: Address;
  handle: string | null;
  role: 'owner' | 'manager';
};

export async function fetchAvailableLensAccounts(
  signerAddress: Address,
): Promise<LensAvailableAccount[]> {
  const client = PublicClient.create({ environment: getLensSdkEnvironment() });
  const accounts: LensAvailableAccount[] = [];
  let cursor: string | null = null;

  do {
    const result = await fetchAccountsAvailable(client, {
      managedBy: evmAddress(signerAddress),
      includeOwned: true,
      ...(cursor ? { cursor: cursor as Cursor } : {}),
    });
    if (result.isErr()) throw new Error(result.error.message);

    for (const entry of result.value.items) {
      const { account } = entry;
      accounts.push({
        address: account.address,
        handle: account.username?.localName ?? account.metadata?.name ?? null,
        role: entry.__typename === 'AccountManaged' ? 'manager' : 'owner',
      });
    }
    cursor = result.value.pageInfo.next;
  } while (cursor);

  return accounts;
}

export async function authenticateLensAccount(
  signer: WalletClient,
  account: LensAvailableAccount,
): Promise<SessionClient> {
  const app = getLensSessionAppAddress();
  if (!app) throw new Error('Connect Lens is unavailable until the Lens app is configured.');

  const signerAddress = signer.account?.address;
  if (!signerAddress) throw new Error('Cannot determine signer address');

  const client = PublicClient.create({ environment: getLensSdkEnvironment() });
  const identity = { account: evmAddress(account.address), app };
  const address = evmAddress(signerAddress);
  const result = await client.login({
    ...(account.role === 'owner'
      ? { accountOwner: { ...identity, owner: address } }
      : { accountManager: { ...identity, manager: address } }),
    signMessage: signMessageWith(signer),
  });
  if (result.isErr()) throw new Error(result.error.message);
  return result.value;
}

export function isValidLensSession(session: SessionClient): boolean {
  return session.getAuthenticatedUser().isOk();
}

export function getLensSessionAccessToken(session: SessionClient): string | null {
  return session.getCredentials().unwrapOr(null)?.accessToken ?? null;
}
