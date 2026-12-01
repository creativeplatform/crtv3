import { getLensSessionAppAddress } from '@/lib/sdk/lens/app-address';
import { getLensSdkEnvironment } from '@/lib/sdk/lens/create-client';
import { serverLogger } from '@/lib/utils/logger';
import type { Address } from 'viem';

export type LensMeResult = {
  /** Lowercased Lens account address. */
  address: Address;
  /** Local handle (without namespace). */
  handle: string | null;
  /** Raw avatar URI. */
  avatarUri: string | null;
  /** Owner or manager. */
  role: 'owner' | 'manager';
  /** App the token is bound to. */
  app: Address;
};

const ME_QUERY = `
  query Me {
    me {
      appLoggedIn
      loggedInAs {
        __typename
        ... on AccountOwned {
          account {
            address
            owner
            metadata {
              name
              picture
            }
            username {
              localName
            }
          }
        }
        ... on AccountManaged {
          account {
            address
            owner
            metadata {
              name
              picture
            }
            username {
              localName
            }
          }
          permissions {
            canExecuteTransactions
          }
        }
      }
    }
  }
`;

export async function fetchLensMe(accessToken: string): Promise<LensMeResult | null> {
  const environment = getLensSdkEnvironment();
  const url = environment.backend;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ query: ME_QUERY }),
  });

  if (!response.ok) {
    if (response.status === 401) {
      return null;
    }
    throw new Error(`Lens me query failed: ${response.status} ${response.statusText}`);
  }

  const json = await response.json();

  if (json.errors?.length) {
    const firstError = json.errors[0];
    const code = firstError.extensions?.code ?? firstError.message;
    if (
      code?.toString().toLowerCase().includes('unauthenticated') ||
      code?.toString().toLowerCase().includes('invalid') ||
      code?.toString().toLowerCase().includes('expired')
    ) {
      return null;
    }
    throw new Error(`Lens me query error: ${firstError.message}`);
  }

  const me = json.data?.me;
  if (!me?.loggedInAs) {
    return null;
  }

  const typename = me.loggedInAs.__typename;
  if (typename !== 'AccountOwned' && typename !== 'AccountManaged') return null;
  const account = me.loggedInAs.account;
  if (!account?.address || typeof me.appLoggedIn !== 'string') {
    return null;
  }

  const avatarUri = account.metadata?.picture;

  return {
    address: account.address.toLowerCase() as Address,
    app: me.appLoggedIn.toLowerCase() as Address,
    handle: account.username?.localName ?? account.metadata?.name ?? null,
    avatarUri: typeof avatarUri === 'string' ? avatarUri : null,
    role: typename === 'AccountManaged' ? 'manager' : 'owner',
  };
}

/** Checks the access token is current and belongs to the configured app. */
export async function verifyLensAccessToken(accessToken: string): Promise<LensMeResult | null> {
  const expectedApp = getLensSessionAppAddress();
  if (!expectedApp) return null;

  const me = await fetchLensMe(accessToken);
  if (!me) return null;
  if (me.app !== expectedApp.toLowerCase()) {
    serverLogger.warn('[verifyLensAccessToken] Lens app mismatch', {
      expected: expectedApp,
      actual: me.app,
    });
    return null;
  }
  return me;
}
