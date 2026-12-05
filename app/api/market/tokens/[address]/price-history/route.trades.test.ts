import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET } from './route';

const state = vi.hoisted(() => ({
  trades: [] as Array<{
    created_at: string;
    transaction_type: 'mint' | 'burn' | 'transfer';
    amount: string;
    collateral_amount: string | null;
  }>,
  supply: 8157198948020652174n,
  tvl: 37.270001,
}));

const address = '0x1111111111111111111111111111111111111111';

vi.mock('@/lib/middleware/platformApiAccess', () => ({
  requirePlatformApiAccess: async () => ({ allowed: true }),
}));

vi.mock('@/lib/sdk/supabase/server', () => ({
  createClient: async () => ({
    from: (table: string) => ({
      select: () => ({
        eq: () => {
          if (table === 'metokens') {
            return {
              single: async () => ({
                data: {
                  id: 'token',
                  address,
                  total_supply: state.supply.toString(),
                  tvl: state.tvl,
                  hub_id: 2,
                },
                error: null,
              }),
            };
          }

          const order = async () => ({ data: state.trades, error: null });
          return { gte: () => ({ order }), order };
        },
      }),
    }),
  }),
}));

vi.mock('@/lib/metokens/resolveLiveMeTokenMarket', () => ({
  resolveLiveMeTokenMarket: async () => ({
    totalSupplyWei: state.supply,
    tvl: state.tvl,
    price: state.tvl / (Number(state.supply) / 1e18),
  }),
}));

vi.mock('@/lib/utils/logger', () => ({
  serverLogger: { debug: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-20T22:00:00Z'));
  state.supply = 8157198948020652174n;
  state.tvl = 37.270001;
  state.trades = [{
    created_at: '2026-11-20T21:00:00Z',
    transaction_type: 'mint',
    amount: '4.957201216162959',
    collateral_amount: '28.15',
  }];
});

afterEach(() => vi.useRealTimers());

async function history(period: string) {
  const response = await GET(new NextRequest(`https://example.test/history?period=${period}`), {
    params: Promise.resolve({ address }),
  });
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  const { data } = await response.json();
  return data as Array<{ timestamp: number; price: number; volume: number; tvl: number }>;
}

it.each(['7d', '30d'])('keeps the pre-trade %s baseline before forward replay', async (period) => {
  const points = await history(period);
  const firstPrice = points[0].price;
  const lastPrice = points[points.length - 1].price;

  expect(firstPrice).toBeCloseTo(2.8500023325, 7);
  expect(lastPrice).toBeCloseTo(4.5689704563, 7);
  expect((lastPrice / firstPrice - 1) * 100).toBeCloseTo(60.3146, 2);
  expect(points.reduce((sum, point) => sum + point.volume, 0)).toBeCloseTo(28.15);
});

it('starts all-time history at the first trade', async () => {
  const points = await history('all');
  expect(points[0].timestamp).toBe(Date.parse('2026-11-20T21:00:00Z') / 1000);
});

it('excludes transfers and out-of-window trades from volume', async () => {
  state.trades.push(
    {
      created_at: '2026-11-20T21:30:00Z',
      transaction_type: 'transfer',
      amount: '1000',
      collateral_amount: '0',
    },
    {
      created_at: '2026-07-20T21:30:00Z',
      transaction_type: 'mint',
      amount: '1000',
      collateral_amount: '1000',
    }
  );

  const points = await history('7d');
  expect(points.reduce((sum, point) => sum + point.volume, 0)).toBeCloseTo(28.15);
});

it('keeps an explicit zero-collateral burn at zero volume', async () => {
  state.supply = 1000000000000000000n;
  state.tvl = 10;
  state.trades = [{
    created_at: '2026-11-20T21:00:00Z',
    transaction_type: 'burn',
    amount: '0.5',
    collateral_amount: '0',
  }];

  const points = await history('7d');
  expect(points[0].price).toBeCloseTo(10 / 1.5);
  expect(points.reduce((sum, point) => sum + point.volume, 0)).toBe(0);
});
