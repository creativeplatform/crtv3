import { fetchPost } from '@lens-protocol/client/actions';
import { isTransactionRequest, type SessionClient } from '@lens-protocol/client';
import { handleOperationWith } from '@lens-protocol/client/viem';
import type { PostResult } from '@lens-protocol/graphql';
import type { WalletClient } from 'viem';

const MAX_RESOLVE_ATTEMPTS = 12;
const RESOLVE_DELAY_MS = 2_500;
const TRANSACTION_HASH = /^0x[0-9a-f]{64}$/i;

/** Submit a Lens post, wait for indexing, and look up the post created by that transaction. */
export async function submitLensOperation(
  sessionClient: SessionClient,
  walletClient: WalletClient | undefined,
  result: PostResult,
) {
  if (isTransactionRequest(result) && walletClient?.chain) {
    const chainId = walletClient.chain.id;
    if (await walletClient.getChainId() !== chainId) {
      await walletClient.switchChain({ id: chainId });
    }
  }

  const handled = await handleOperationWith(walletClient)(result);
  if (handled.isErr()) {
    throw new Error(handled.error.message);
  }

  const txHash = handled.value;
  const indexed = await sessionClient.waitForTransaction(txHash);
  if (indexed.isErr()) {
    throw new Error(indexed.error.message);
  }

  for (let attempt = 0; attempt < MAX_RESOLVE_ATTEMPTS; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, RESOLVE_DELAY_MS));
    }

    try {
      const post = await fetchPost(sessionClient, { txHash });
      if (post.isOk() && post.value?.id && !TRANSACTION_HASH.test(post.value.id)) {
        return { txHash, postId: post.value.id };
      }
    } catch {
      // Lens can return a GraphQL error while the transaction-to-post lookup is pending.
    }
  }

  return { txHash, postId: null };
}
