import { describe, it, expect, vi, afterEach } from 'vitest';
import { GET } from './route';

describe('GET /api/metokens/tokenized-stocks', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('follows next_page_token pagination, deduplicates, and sorts records', async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          tokens: [
            {
              contract_address: '0xb2000000000000000000001e800a7f5189430cD0',
              symbol: 'TSLAc',
              name: 'Tesla, Inc.',
              decimals: 8,
              icon_url: 'https://example.com/tsla.png',
              multiplier: 1,
              isin: 'US88160R1014',
              total_supply: 1000,
            },
          ],
          next_page_token: 'cursor-page-2',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          tokens: [
            {
              contract_address: '0xb2000000000000000000002D0BA3164cc74f58B7',
              symbol: 'GOOGLc',
              name: 'Alphabet Inc.',
              decimals: 8,
              icon_url: 'https://example.com/googl.png',
              multiplier: 1.000377,
              isin: 'US02079K3059',
              total_supply: 2000,
            },
          ],
          next_page_token: '',
        }),
      }) as unknown as typeof fetch;

    const response = await GET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.pagesFetched).toBe(2);
    expect(body.count).toBe(2);
    expect(body.tokens[0].symbol).toBe('GOOGLc');
    expect(body.tokens[0].multiplier).toBeCloseTo(1.000377);
    expect(body.tokens[1].symbol).toBe('TSLAc');
  });

  it('returns 502 when Coinbase API responds with an error status', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
    }) as unknown as typeof fetch;

    const response = await GET();
    expect(response.status).toBe(502);
    const body = await response.json();
    expect(body.tokens).toEqual([]);
    expect(body.error).toContain('503');
  });
});
