/** @vitest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MeTokenStockVault } from './MeTokenStockVault';
import { StockStrategyMode } from '@/lib/contracts/metokens/stockFacet';

const mocks = vi.hoisted(() => ({
  withdrawStock: vi.fn(),
  withdrawPendingFees: vi.fn(),
  syncDividendBaseline: vi.fn(),
  lookupCustomStock: vi.fn(),
  lookupCustomPendingFee: vi.fn(),
  configureStrategy: vi.fn(),
  disableStrategy: vi.fn(),
  refetch: vi.fn(),
  vaultOverride: {} as Record<string, any>,
}));

const MOCK_STOCKS = [
  {
    contractAddress: '0xb2000000000000000000002D0BA3164cc74f58B7',
    symbol: 'GOOGLc',
    name: 'Alphabet Tokenized Stock',
    decimals: 8,
    iconUrl: 'https://assets.coinbase.com/googlc.png',
    multiplier: 1.0,
  },
];

const DEFAULT_CONFIG = {
  enabled: true,
  allowKeeperExecution: true,
  mode: StockStrategyMode.RETIREMENT_VAULT,
  feeToStockBps: 0,
  maxSlippageBps: 200,
  targetStockBps: 0,
  beneficiary: '0x000000000000000000000000000000000000bE1e',
  basketStocks: [] as string[],
  basketWeightsBps: [] as number[],
};

const DEFAULT_APPROVED_SET = new Set<string>([
  '0xb2000000000000000000002d0ba3164cc74f58b7',
]);

vi.mock('@/lib/hooks/metokens/useTokenizedStocks', () => ({
  useTokenizedStocks: () => ({
    stocks: MOCK_STOCKS,
    loading: false,
    error: null,
    refetch: vi.fn(),
  }),
}));

vi.mock('@/lib/hooks/metokens/useMeTokenStockVault', () => ({
  useMeTokenStockVault: () => ({
    isFacetInstalled: true,
    isPhase2Installed: true,
    isPaused: false,
    maxFeeToStockBps: 5000,
    meTokenOwner: '0x4444444444444444444444444444444444444444',
    hubAsset: {
      address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      symbol: 'USDC',
      decimals: 6,
    },
    isHubAssetApprovedForKeeper: true,
    config: DEFAULT_CONFIG,
    pendingFees: BigInt(0),
    pendingFeeBalances: [],
    approvedStockSet: DEFAULT_APPROVED_SET,
    positions: [],
    dividendPositionsByStock: {},
    cumulativeDividendDonated: BigInt(0),
    loading: false,
    isSubmitting: false,
    error: null,
    refetch: mocks.refetch,
    configureStrategy: mocks.configureStrategy,
    disableStrategy: mocks.disableStrategy,
    fundVault: vi.fn(),
    withdrawStock: mocks.withdrawStock,
    withdrawPendingFees: mocks.withdrawPendingFees,
    syncDividendBaseline: mocks.syncDividendBaseline,
    lookupCustomStock: mocks.lookupCustomStock,
    lookupCustomPendingFee: mocks.lookupCustomPendingFee,
    ...mocks.vaultOverride,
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
    mocks.vaultOverride = {};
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

    // Open collapsible recovery section
    const recoveryTrigger = Array.from(
      container.querySelectorAll('button')
    ).find((b) =>
      b.textContent?.includes('Recover Unlisted Tokens')
    ) as HTMLButtonElement;
    expect(recoveryTrigger).toBeTruthy();
    await act(async () => {
      recoveryTrigger.click();
    });

    const assetInput = container.querySelector(
      'input[placeholder*="Paste token address"]'
    ) as HTMLInputElement;
    expect(assetInput).toBeTruthy();

    await act(async () => {
      setInputValue(assetInput, CUSTOM_STOCK);
    });

    const checkButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Check Balance')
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

    // Open collapsible recovery section
    const recoveryTrigger = Array.from(
      container.querySelectorAll('button')
    ).find((b) =>
      b.textContent?.includes('Recover Unlisted Tokens')
    ) as HTMLButtonElement;
    await act(async () => {
      recoveryTrigger.click();
    });

    // Enable optional custom recipient switch
    const customRecipientSwitch = container.querySelector(
      '#use-custom-recovery-recipient'
    ) as HTMLButtonElement;
    expect(customRecipientSwitch).toBeTruthy();
    await act(async () => {
      customRecipientSwitch.click();
    });

    const assetInput = container.querySelector(
      'input[placeholder*="Paste token address"]'
    ) as HTMLInputElement;
    const recipientInput = container.querySelector(
      '#recovery-recipient'
    ) as HTMLInputElement;

    await act(async () => {
      setInputValue(assetInput, CUSTOM_STOCK);
      setInputValue(recipientInput, ELIGIBLE_RECIPIENT);
    });

    const checkButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Check Balance')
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

  it('allows switching to Phase 2 Dividend Buyback mode and submits DIVIDEND_BUYBACK', async () => {
    mocks.vaultOverride = {
      isPhase2Installed: true,
      config: {
        enabled: true,
        allowKeeperExecution: true,
        mode: StockStrategyMode.RETIREMENT_VAULT,
        feeToStockBps: 2000,
        maxSlippageBps: 200,
        targetStockBps: 0,
        beneficiary: ELIGIBLE_RECIPIENT,
        basketStocks: [CUSTOM_STOCK],
        basketWeightsBps: [10_000],
      },
    };

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    const dividendModeBtn = Array.from(
      container.querySelectorAll('button')
    ).find((b) => b.textContent?.includes('Dividend Buyback')) as HTMLButtonElement;
    expect(dividendModeBtn).toBeTruthy();
    expect(dividendModeBtn.disabled).toBe(false);

    await act(async () => {
      dividendModeBtn.click();
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Stock Strategy')
    ) as HTMLButtonElement;
    expect(saveBtn).toBeTruthy();

    await act(async () => {
      saveBtn.click();
    });

    expect(mocks.configureStrategy).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: StockStrategyMode.DIVIDEND_BUYBACK,
      })
    );
  });

  it('displays cumulative dividend donations, harvestable yield, and Sync Dividend Baseline for unsynced Phase 1 positions', async () => {
    mocks.vaultOverride = {
      isPhase2Installed: true,
      cumulativeDividendDonated: BigInt(196_078_431), // 196.08 USDC
      positions: [
        {
          stock: CUSTOM_STOCK,
          inActiveBasket: true,
          isApproved: true,
          rawBalance: BigInt(100_000_000),
          scaledBalance: BigInt(102_000_000),
          currentMultiplier: BigInt('1020000000000000000'),
          principalScaledBalance: BigInt(100_000_000),
          costBasisAsset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
          costBasisSymbol: 'USDC',
          costBasisDecimals: 6,
          costBasis: BigInt(10_000_000_000),
          multiplierDeltaRaw: BigInt(1_960_784),
        },
      ],
      dividendPositionsByStock: {
        [CUSTOM_STOCK.toLowerCase()]: {
          corporateActionVerified: true,
          baselineInitialized: false,
          splitFactorWad: BigInt('1000000000000000000'),
          maxVerifiedMultiplier: BigInt('1020000000000000000'),
          currentDividendMultiplier: BigInt('1020000000000000000'),
          principalDividendScaledBalance: BigInt(0),
          harvestableDividendRaw: BigInt(1_960_784),
          cumulativeDonated: BigInt(196_078_431),
        },
      },
    };

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    expect(container.textContent).toContain('Dividends Donated');
    expect(container.textContent).toContain('196.08 USDC');
    expect(container.textContent).toContain('Verified');
    expect(container.textContent).toContain('Ready to harvest: 0.019608 shares');

    const logoImg = container.querySelector(
      'img[src="https://assets.coinbase.com/googlc.png"]'
    ) as HTMLImageElement;
    expect(logoImg).toBeTruthy();

    const syncBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Sync Baseline')
    ) as HTMLButtonElement;
    expect(syncBtn).toBeTruthy();

    await act(async () => {
      syncBtn.click();
    });

    expect(mocks.syncDividendBaseline).toHaveBeenCalledWith(CUSTOM_STOCK);
  });

  it('disables Dividend Buyback selection gracefully when Phase 2 is not yet installed', async () => {
    mocks.vaultOverride = {
      isPhase2Installed: false,
    };

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    const dividendModeBtn = Array.from(
      container.querySelectorAll('button')
    ).find((b) => b.textContent?.includes('Dividend Buyback')) as HTMLButtonElement;
    expect(dividendModeBtn).toBeTruthy();
    expect(dividendModeBtn.disabled).toBe(true);
    expect(dividendModeBtn.textContent).toContain('Coming soon');
  });

  it('resets strategy selection to Creator Retirement Fund when switching to an unconfigured meToken', async () => {
    mocks.vaultOverride = {
      isPhase2Installed: true,
      config: {
        enabled: true,
        allowKeeperExecution: true,
        mode: StockStrategyMode.DIVIDEND_BUYBACK,
        feeToStockBps: 2000,
        maxSlippageBps: 200,
        targetStockBps: 0,
        beneficiary: ELIGIBLE_RECIPIENT,
        basketStocks: [CUSTOM_STOCK],
        basketWeightsBps: [10_000],
      },
    };

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    // Switch to METOKEN_B which is unconfigured (mode = NONE, enabled = false)
    mocks.vaultOverride = {
      isPhase2Installed: true,
      config: {
        enabled: false,
        allowKeeperExecution: false,
        mode: StockStrategyMode.NONE,
        feeToStockBps: 0,
        maxSlippageBps: 200,
        targetStockBps: 0,
        beneficiary: ELIGIBLE_RECIPIENT,
        basketStocks: [CUSTOM_STOCK],
        basketWeightsBps: [10_000],
      },
    };

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_B} />);
    });

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Stock Strategy')
    ) as HTMLButtonElement;
    expect(saveBtn).toBeTruthy();

    await act(async () => {
      saveBtn.click();
    });

    expect(mocks.configureStrategy).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: StockStrategyMode.RETIREMENT_VAULT,
      })
    );
  });

  it('formats harvestable dividends and balances using the stock configured decimals for non-8-decimal stocks', async () => {
    mocks.vaultOverride = {
      isPhase2Installed: true,
      positions: [
        {
          stock: CUSTOM_STOCK,
          stockDecimals: 18,
          inActiveBasket: true,
          isApproved: true,
          rawBalance: BigInt('10000000000000000000'), // 10.000000
          scaledBalance: BigInt('10250000000000000000'), // 10.250000
          currentMultiplier: BigInt('1025000000000000000'),
          principalScaledBalance: BigInt('10000000000000000000'),
          costBasisAsset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
          costBasisSymbol: 'USDC',
          costBasisDecimals: 6,
          costBasis: BigInt(5_000_000_000),
          multiplierDeltaRaw: BigInt('250000000000000000'),
        },
      ],
      dividendPositionsByStock: {
        [CUSTOM_STOCK.toLowerCase()]: {
          corporateActionVerified: true,
          baselineInitialized: true,
          splitFactorWad: BigInt('1000000000000000000'),
          maxVerifiedMultiplier: BigInt('1025000000000000000'),
          currentDividendMultiplier: BigInt('1025000000000000000'),
          principalDividendScaledBalance: BigInt('10000000000000000000'),
          harvestableDividendRaw: BigInt('250000000000000000'), // 0.250000 at 18 decimals
          cumulativeDonated: BigInt(0),
        },
      },
    };

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    expect(container.textContent).toContain('10.2500 shares');
    expect(container.textContent).toContain('Ready to harvest: 0.250000 shares');
  });

  it('shows resolved recovery destination, formats scaledBalance as shares, and requires a valid non-zero override address', async () => {
    mocks.lookupCustomStock.mockResolvedValue({
      stock: CUSTOM_STOCK,
      stockDecimals: 8,
      inActiveBasket: false,
      isApproved: false,
      rawBalance: BigInt(100_000_000), // 1.0 raw
      scaledBalance: BigInt(200_000_000), // 2.0 scaled after 2x split
      currentMultiplier: BigInt('2000000000000000000'),
      principalScaledBalance: BigInt(100_000_000),
      costBasisAsset: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      costBasisSymbol: 'USDC',
      costBasisDecimals: 6,
      costBasis: BigInt(280_000_000),
      multiplierDeltaRaw: BigInt(0),
    });
    mocks.lookupCustomPendingFee.mockResolvedValue({
      asset: CUSTOM_STOCK,
      symbol: 'USDC',
      decimals: 6,
      amount: BigInt(5_000_000),
      isCurrentHub: false,
    });

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    const recoveryTrigger = Array.from(
      container.querySelectorAll('button')
    ).find((b) =>
      b.textContent?.includes('Recover Unlisted Tokens')
    ) as HTMLButtonElement;
    await act(async () => {
      recoveryTrigger.click();
    });

    const assetInput = container.querySelector(
      'input[placeholder*="Paste token address"]'
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(assetInput, CUSTOM_STOCK);
    });

    const checkButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Check Balance')
    ) as HTMLButtonElement;
    await act(async () => {
      checkButton.click();
    });

    // Shows scaled shares (2.0000) and default configured beneficiary destination
    expect(container.textContent).toContain('2.0000 shares');
    expect(container.textContent).toContain(
      'Destination: 0x000000000000000000000000000000000000bE1e'
    );

    // With override OFF, clicking Withdraw Stock passes the exact displayed beneficiary explicitly (never zeroAddress)
    const defaultWithdrawBtn = Array.from(
      container.querySelectorAll('button')
    ).find((b) => b.textContent?.trim() === 'Withdraw Stock') as HTMLButtonElement;
    expect(defaultWithdrawBtn.disabled).toBe(false);
    await act(async () => {
      defaultWithdrawBtn.click();
    });
    expect(mocks.withdrawStock).toHaveBeenCalledWith(
      CUSTOM_STOCK,
      BigInt(100_000_000),
      '0x000000000000000000000000000000000000bE1e'
    );

    // Turning on custom recipient override with empty or zero address disables both withdrawal buttons
    const customRecipientSwitch = container.querySelector(
      '#use-custom-recovery-recipient'
    ) as HTMLButtonElement;
    await act(async () => {
      customRecipientSwitch.click();
    });

    const withdrawStockBtn = Array.from(
      container.querySelectorAll('button')
    ).find((b) => b.textContent?.trim() === 'Withdraw Stock') as HTMLButtonElement;
    const withdrawFeeBtn = Array.from(
      container.querySelectorAll('button')
    ).find(
      (b) => b.textContent?.trim() === 'Withdraw Pending Fees'
    ) as HTMLButtonElement;
    expect(withdrawStockBtn.disabled).toBe(true);
    expect(withdrawFeeBtn.disabled).toBe(true);

    const recipientInput = container.querySelector(
      '#recovery-recipient'
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(
        recipientInput,
        '0x0000000000000000000000000000000000000000'
      );
    });
    expect(withdrawStockBtn.disabled).toBe(true);
    expect(withdrawFeeBtn.disabled).toBe(true);
  });

  it('keeps decimal precision on non-integer basket totals and explains why Save is disabled', async () => {
    mocks.vaultOverride = {
      isPhase2Installed: true,
      config: {
        enabled: true,
        allowKeeperExecution: true,
        mode: StockStrategyMode.RETIREMENT_VAULT,
        feeToStockBps: 2000,
        maxSlippageBps: 200,
        targetStockBps: 0,
        beneficiary: ELIGIBLE_RECIPIENT,
        basketStocks: [CUSTOM_STOCK],
        basketWeightsBps: [9999], // 99.99%
      },
    };

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    expect(container.textContent).toContain('Total: 99.99%');
    expect(container.textContent).toContain(
      'Add 0.01% more so your basket totals 100%.'
    );
    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Stock Strategy')
    ) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
  });

  it('disables recovery withdrawals when neither on-chain beneficiary nor owner is available', async () => {
    mocks.vaultOverride = {
      meTokenOwner: null,
      config: {
        ...DEFAULT_CONFIG,
        beneficiary: '0x0000000000000000000000000000000000000000',
      },
    };
    mocks.lookupCustomStock.mockResolvedValue({
      stock: CUSTOM_STOCK,
      stockDecimals: 8,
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
    mocks.lookupCustomPendingFee.mockResolvedValue({
      asset: CUSTOM_STOCK,
      symbol: 'USDC',
      decimals: 6,
      amount: BigInt(5_000_000),
      isCurrentHub: false,
    });

    await act(async () => {
      root.render(
        <MeTokenStockVault
          meToken={METOKEN_A}
          walletAddress={ELIGIBLE_RECIPIENT}
        />
      );
    });

    const recoveryTrigger = Array.from(
      container.querySelectorAll('button')
    ).find((b) =>
      b.textContent?.includes('Recover Unlisted Tokens')
    ) as HTMLButtonElement;
    await act(async () => {
      recoveryTrigger.click();
    });

    const assetInput = container.querySelector(
      'input[placeholder*="Paste token address"]'
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(assetInput, CUSTOM_STOCK);
    });

    const checkButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Check Balance')
    ) as HTMLButtonElement;
    await act(async () => {
      checkButton.click();
    });

    const withdrawStockBtn = Array.from(
      container.querySelectorAll('button')
    ).find((b) => b.textContent?.trim() === 'Withdraw Stock') as HTMLButtonElement;
    const withdrawFeeBtn = Array.from(
      container.querySelectorAll('button')
    ).find(
      (b) => b.textContent?.trim() === 'Withdraw Pending Fees'
    ) as HTMLButtonElement;
    expect(withdrawStockBtn.disabled).toBe(true);
    expect(withdrawFeeBtn.disabled).toBe(true);
  });

  it('keeps default recovery disabled while vault config is pending or unavailable even if meTokenOwner is known', async () => {
    mocks.vaultOverride = {
      meTokenOwner: '0x4444444444444444444444444444444444444444',
      config: null,
      loading: true,
    };
    mocks.lookupCustomStock.mockResolvedValue({
      stock: CUSTOM_STOCK,
      stockDecimals: 8,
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
    mocks.lookupCustomPendingFee.mockResolvedValue({
      asset: CUSTOM_STOCK,
      symbol: 'USDC',
      decimals: 6,
      amount: BigInt(5_000_000),
      isCurrentHub: false,
    });

    await act(async () => {
      root.render(<MeTokenStockVault meToken={METOKEN_A} />);
    });

    const recoveryTrigger = Array.from(
      container.querySelectorAll('button')
    ).find((b) =>
      b.textContent?.includes('Recover Unlisted Tokens')
    ) as HTMLButtonElement;
    await act(async () => {
      recoveryTrigger.click();
    });

    const assetInput = container.querySelector(
      'input[placeholder*="Paste token address"]'
    ) as HTMLInputElement;
    await act(async () => {
      setInputValue(assetInput, CUSTOM_STOCK);
    });

    const checkButton = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Check Balance')
    ) as HTMLButtonElement;
    await act(async () => {
      checkButton.click();
    });

    const withdrawStockBtn = Array.from(
      container.querySelectorAll('button')
    ).find((b) => b.textContent?.trim() === 'Withdraw Stock') as HTMLButtonElement;
    const withdrawFeeBtn = Array.from(
      container.querySelectorAll('button')
    ).find(
      (b) => b.textContent?.trim() === 'Withdraw Pending Fees'
    ) as HTMLButtonElement;
    expect(withdrawStockBtn.disabled).toBe(true);
    expect(withdrawFeeBtn.disabled).toBe(true);
    expect(container.textContent).not.toContain(
      '0x4444444444444444444444444444444444444444'
    );
  });
});
