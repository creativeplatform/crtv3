/** @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeTokenStockVault } from './MeTokenStockVault';
import { StockStrategyMode } from '@/lib/contracts/metokens/stockFacet';

const mocks = vi.hoisted(() => ({
  withdrawStock: vi.fn(),
  withdrawPendingFees: vi.fn(),
  lookupCustomStock: vi.fn(),
  lookupCustomPendingFee: vi.fn(),
  configureStrategy: vi.fn(),
  disableStrategy: vi.fn(),
  refetch: vi.fn(),
}));

vi.mock('@/lib/hooks/metokens/useTokenizedStocks', () => ({
  useTokenizedStocks: () => ({
    stocks: [],
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/lib/hooks/metokens/useMeTokenStockVault', () => ({
  useMeTokenStockVault: () => ({
    isFacetInstalled: true,
    isPaused: false,
    maxFeeToStockBps: 5000,
    hubAsset: {
      address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      symbol: 'USDC',
      decimals: 6,
    },
    isHubAssetApprovedForKeeper: true,
    config: {
      enabled: true,
      allowKeeperExecution: true,
      mode: StockStrategyMode.RETIREMENT_VAULT,
      feeToStockBps: 0,
      maxSlippageBps: 200,
      targetStockBps: 0,
      beneficiary: '0x000000000000000000000000000000000000bE1e',
      basketStocks: [],
      basketWeightsBps: [],
    },
    pendingFees: BigInt(0),
    pendingFeeBalances: [],
    approvedStockSet: new Set<string>(),
    positions: [],
    loading: false,
    isSubmitting: false,
    error: null,
    refetch: mocks.refetch,
    configureStrategy: mocks.configureStrategy,
    disableStrategy: mocks.disableStrategy,
    fundVault: vi.fn(),
    withdrawStock: mocks.withdrawStock,
    withdrawPendingFees: mocks.withdrawPendingFees,
    lookupCustomStock: mocks.lookupCustomStock,
    lookupCustomPendingFee: mocks.lookupCustomPendingFee,
  }),
}));

const METOKEN_A = {
  id: '1',
  address: '0x1111111111111111111111111111111111111111',
  name: 'Creator A',
  symbol: 'CRTA',
  tvl: 100,
} as any;

const METOKEN_B = {
  id: '2',
  address: '0x2222222222222222222222222222222222222222',
  name: 'Creator B',
  symbol: 'CRTB',
  tvl: 200,
} as any;

const CUSTOM_STOCK = '0xb2000000000000000000002D0BA3164cc74f58B7';
const ELIGIBLE_RECIPIENT = '0x3333333333333333333333333333333333333333';

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    'value'
  )?.set;
  nativeSetter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('MeTokenStockVault recovery UI', () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it('discards in-flight recovery results when meToken changes', async () => {
    let resolveStockLookup!: (value: any) => void;
    let resolveFeeLookup!: (value: any) => void;

    mocks.lookupCustomStock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStockLookup = resolve;
        })
    );
    mocks.lookupCustomPendingFee.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFeeLookup = resolve;
        })
    );

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    const assetInput = container.querySelector(
      'input[placeholder*="Paste B20 stock"]'
    ) as HTMLInputElement;
    expect(assetInput).toBeTruthy();

    await act(async () => {
      setInputValue(assetInput, CUSTOM_STOCK);
    });

    const checkButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Check Onchain Balance')
    ) as HTMLButtonElement;
    expect(checkButton).toBeTruthy();

    // Start lookup on METOKEN_A (remains in-flight)
    await act(async () => {
      checkButton.click();
    });

    // Switch active meToken to METOKEN_B before lookup resolves
    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_B} />);
    });

    // Now resolve the stale METOKEN_A lookup
    await act(async () => {
      resolveStockLookup({
        stock: CUSTOM_STOCK,
        inActiveBasket: false,
        isApproved: false,
        rawBalance: BigInt(100_000_000),
        scaledBalance: BigInt(100_000_000),
        currentMultiplier: BigInt('1000000000000000000'),
        principalScaledBalance: BigInt(100_000_000),
        costBasisAsset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        costBasisSymbol: 'USDC',
        costBasisDecimals: 6,
        costBasis: BigInt(280_000_000),
        multiplierDeltaRaw: BigInt(0),
      });
      resolveFeeLookup({
        asset: CUSTOM_STOCK,
        symbol: 'GOOGLc',
        decimals: 8,
        amount: BigInt(0),
        isCurrentHub: false,
      });
    });

    // Stale result from METOKEN_A must NOT render on METOKEN_B
    expect(container.textContent).not.toContain('Withdraw Stock');
  });

  it('passes explicit eligible recipient and refreshes after recovery withdrawal', async () => {
    mocks.lookupCustomStock
      .mockResolvedValueOnce({
        stock: CUSTOM_STOCK,
        inActiveBasket: false,
        isApproved: false,
        rawBalance: BigInt(100_000_000),
        scaledBalance: BigInt(100_000_000),
        currentMultiplier: BigInt('1000000000000000000'),
        principalScaledBalance: BigInt(100_000_000),
        costBasisAsset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        costBasisSymbol: 'USDC',
        costBasisDecimals: 6,
        costBasis: BigInt(280_000_000),
        multiplierDeltaRaw: BigInt(0),
      })
      .mockResolvedValueOnce({
        stock: CUSTOM_STOCK,
        inActiveBasket: false,
        isApproved: false,
        rawBalance: BigInt(0),
        scaledBalance: BigInt(0),
        currentMultiplier: BigInt('1000000000000000000'),
        principalScaledBalance: BigInt(0),
        costBasisAsset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        costBasisSymbol: 'USDC',
        costBasisDecimals: 6,
        costBasis: BigInt(0),
        multiplierDeltaRaw: BigInt(0),
      });
    mocks.lookupCustomPendingFee.mockResolvedValue({
      asset: CUSTOM_STOCK,
      symbol: 'GOOGLc',
      decimals: 8,
      amount: BigInt(0),
      isCurrentHub: false,
    });
    mocks.withdrawStock.mockResolvedValue('0xabc123');

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    const assetInput = container.querySelector(
      'input[placeholder*="Paste B20 stock"]'
    ) as HTMLInputElement;
    const recipientInput = container.querySelector(
      '#recovery-recipient'
    ) as HTMLInputElement;

    await act(async () => {
      setInputValue(assetInput, CUSTOM_STOCK);
      setInputValue(recipientInput, ELIGIBLE_RECIPIENT);
    });

    const checkButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Check Onchain Balance')
    ) as HTMLButtonElement;

    await act(async () => {
      checkButton.click();
    });

    const withdrawButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Withdraw Stock'
    ) as HTMLButtonElement;
    expect(withdrawButton).toBeTruthy();

    await act(async () => {
      withdrawButton.click();
    });

    expect(mocks.withdrawStock).toHaveBeenCalledWith(
      CUSTOM_STOCK,
      BigInt(100_000_000),
      ELIGIBLE_RECIPIENT
    );
    // Re-queried after withdrawal and now shows empty state
    expect(mocks.lookupCustomStock).toHaveBeenCalledTimes(2);
    expect(container.textContent).not.toContain('Withdraw Stock');
  });
});
