import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SessionClient } from '@lens-protocol/client';
import { txHash as lensTxHash } from '@lens-protocol/types';
import { submitLensOperation } from './operations';

const { fetchPost } = vi.hoisted(() => ({ fetchPost: vi.fn() }));
vi.mock('@lens-protocol/client/actions', () => ({ fetchPost }));

const txHash = lensTxHash(`0x${'a'.repeat(64)}`);
const postId = '0x01-0x02';
const response = { __typename: 'PostResponse', hash: txHash } as const;

function session(indexed: object = { isErr: () => false }) {
  return { waitForTransaction: vi.fn().mockResolvedValue(indexed) } as unknown as SessionClient;
}

afterEach(() => {
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe('submitLensOperation', () => {
  it('waits for a signless transaction and resolves its post ID by hash', async () => {
    const client = session();
    fetchPost.mockResolvedValue({ isOk: () => true, value: { id: postId } });

    await expect(submitLensOperation(client, undefined, response)).resolves.toEqual({ txHash, postId });
    expect(client.waitForTransaction).toHaveBeenCalledWith(txHash);
    expect(fetchPost).toHaveBeenCalledWith(client, { txHash });
  });

  it('keeps the hash separate when the indexer does not resolve a post ID', async () => {
    vi.useFakeTimers();
    fetchPost.mockResolvedValue({ isOk: () => true, value: { id: txHash } });

    const operation = submitLensOperation(session(), undefined, response);
    await vi.runAllTimersAsync();

    await expect(operation).resolves.toEqual({ txHash, postId: null });
  });

  it('retries when Lens throws before the post lookup is available', async () => {
    vi.useFakeTimers();
    fetchPost.mockRejectedValueOnce(new Error('Unexpected number of rows'));
    fetchPost.mockResolvedValueOnce({ isOk: () => true, value: { id: postId } });

    const operation = submitLensOperation(session(), undefined, response);
    await vi.runAllTimersAsync();

    await expect(operation).resolves.toEqual({ txHash, postId });
    expect(fetchPost).toHaveBeenCalledTimes(2);
  });

  it('skips post lookup when indexing fails', async () => {
    const client = session({ isErr: () => true, error: new Error('Indexing failed') });

    await expect(submitLensOperation(client, undefined, response)).rejects.toThrow('Indexing failed');
    expect(fetchPost).not.toHaveBeenCalled();
  });
});
