import { type Address } from 'viem';

export enum StockStrategyMode {
  NONE = 0,
  RETIREMENT_VAULT = 1,
  DIVIDEND_BUYBACK = 2,
  HYBRID_INDEX = 3,
}

export const STOCK_STRATEGY_LABELS: Record<StockStrategyMode, string> = {
  [StockStrategyMode.NONE]: 'Disabled',
  [StockStrategyMode.RETIREMENT_VAULT]: 'Creator Retirement Fund',
  [StockStrategyMode.DIVIDEND_BUYBACK]: 'Dividend Buyback',
  [StockStrategyMode.HYBRID_INDEX]: 'Creator-Curated Index (Phase 3)',
};

export const BASE_POLICY_REGISTRY =
  '0x8453000000000000000000000000000000000002' as Address;

export const BASE_GOOGLC_ADDRESS =
  '0xb2000000000000000000002D0BA3164cc74f58B7' as Address;

/** Selector for StockFacet.configureStockStrategy — used with DiamondLoupe to detect if StockFacet is live. */
export const CONFIGURE_STOCK_STRATEGY_SELECTOR = '0x005d14ed' as const;

/** Selector for StockDividendFacet.harvestDividends — used with DiamondLoupe to detect if Phase 2 is live. */
export const HARVEST_DIVIDENDS_SELECTOR = '0x153f48f8' as const;

export const DIAMOND_LOUPE_FACET_ADDRESS_ABI = [
  {
    inputs: [{ internalType: 'bytes4', name: '_functionSelector', type: 'bytes4' }],
    name: 'facetAddress',
    outputs: [{ internalType: 'address', name: 'facetAddress_', type: 'address' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export const METOKEN_HUB_READ_ABI = [
  {
    inputs: [{ internalType: 'address', name: 'meToken', type: 'address' }],
    name: 'getMeTokenInfo',
    outputs: [
      {
        components: [
          { internalType: 'address', name: 'owner', type: 'address' },
          { internalType: 'uint256', name: 'hubId', type: 'uint256' },
          { internalType: 'uint256', name: 'balancePooled', type: 'uint256' },
          { internalType: 'uint256', name: 'balanceLocked', type: 'uint256' },
          { internalType: 'uint256', name: 'startTime', type: 'uint256' },
          { internalType: 'uint256', name: 'endTime', type: 'uint256' },
          { internalType: 'uint256', name: 'targetHubId', type: 'uint256' },
          { internalType: 'address', name: 'migration', type: 'address' },
        ],
        internalType: 'struct MeTokenInfo',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'uint256', name: 'hubId', type: 'uint256' }],
    name: 'getHubInfo',
    outputs: [
      {
        components: [
          { internalType: 'uint256', name: 'startTime', type: 'uint256' },
          { internalType: 'uint256', name: 'endTime', type: 'uint256' },
          { internalType: 'uint256', name: 'endCooldown', type: 'uint256' },
          { internalType: 'uint256', name: 'refundRatio', type: 'uint256' },
          { internalType: 'uint256', name: 'targetRefundRatio', type: 'uint256' },
          { internalType: 'address', name: 'owner', type: 'address' },
          { internalType: 'address', name: 'vault', type: 'address' },
          { internalType: 'address', name: 'asset', type: 'address' },
          { internalType: 'bool', name: 'updating', type: 'bool' },
          { internalType: 'bool', name: 'reconfigure', type: 'bool' },
          { internalType: 'bool', name: 'active', type: 'bool' },
        ],
        internalType: 'struct HubInfo',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export const STOCK_FACET_ABI = [
  {
    inputs: [{ internalType: 'address', name: 'stock', type: 'address' }],
    name: 'getStockAssetConfig',
    outputs: [
      {
        components: [
          { internalType: 'bool', name: 'active', type: 'bool' },
          { internalType: 'uint8', name: 'decimals', type: 'uint8' },
          { internalType: 'address', name: 'priceFeed', type: 'address' },
        ],
        internalType: 'struct IStockFacet.StockAssetConfig',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'asset', type: 'address' }],
    name: 'getStableAssetConfig',
    outputs: [
      {
        components: [
          { internalType: 'bool', name: 'active', type: 'bool' },
          { internalType: 'uint8', name: 'decimals', type: 'uint8' },
          { internalType: 'address', name: 'priceFeed', type: 'address' },
        ],
        internalType: 'struct IStockFacet.StableAssetConfig',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'isStockPaused',
    outputs: [{ internalType: 'bool', name: '', type: 'bool' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'getMaxFeeToStockBps',
    outputs: [{ internalType: 'uint16', name: '', type: 'uint16' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'meToken', type: 'address' }],
    name: 'getMeTokenStockConfig',
    outputs: [
      {
        components: [
          { internalType: 'bool', name: 'enabled', type: 'bool' },
          { internalType: 'bool', name: 'allowKeeperExecution', type: 'bool' },
          { internalType: 'uint8', name: 'mode', type: 'uint8' },
          { internalType: 'uint16', name: 'feeToStockBps', type: 'uint16' },
          { internalType: 'uint16', name: 'maxSlippageBps', type: 'uint16' },
          { internalType: 'uint16', name: 'targetStockBps', type: 'uint16' },
          { internalType: 'address', name: 'beneficiary', type: 'address' },
          { internalType: 'address[]', name: 'basketStocks', type: 'address[]' },
          { internalType: 'uint16[]', name: 'basketWeightsBps', type: 'uint16[]' },
        ],
        internalType: 'struct IStockFacet.MeTokenStockConfigView',
        name: 'viewCfg',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'address', name: 'asset', type: 'address' },
    ],
    name: 'getPendingStockFees',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'address', name: 'stock', type: 'address' },
    ],
    name: 'getCreatorStockPosition',
    outputs: [
      {
        components: [
          { internalType: 'uint256', name: 'rawBalance', type: 'uint256' },
          { internalType: 'uint256', name: 'scaledBalance', type: 'uint256' },
          { internalType: 'uint256', name: 'currentMultiplier', type: 'uint256' },
          { internalType: 'uint256', name: 'principalScaledBalance', type: 'uint256' },
          { internalType: 'address', name: 'costBasisAsset', type: 'address' },
          { internalType: 'uint256', name: 'costBasis', type: 'uint256' },
          { internalType: 'uint256', name: 'multiplierDeltaRaw', type: 'uint256' },
        ],
        internalType: 'struct IStockFacet.StockPositionView',
        name: 'pos',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'uint8', name: 'mode', type: 'uint8' },
      { internalType: 'uint16', name: 'feeToStockBps', type: 'uint16' },
      { internalType: 'uint16', name: 'maxSlippageBps', type: 'uint16' },
      { internalType: 'bool', name: 'allowKeeperExecution', type: 'bool' },
      { internalType: 'address', name: 'beneficiary', type: 'address' },
      { internalType: 'address[]', name: 'basketStocks', type: 'address[]' },
      { internalType: 'uint16[]', name: 'basketWeightsBps', type: 'uint16[]' },
    ],
    name: 'configureStockStrategy',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [{ internalType: 'address', name: 'meToken', type: 'address' }],
    name: 'disableStockStrategy',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'address', name: 'asset', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
    ],
    name: 'fundStockVault',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'address', name: 'stock', type: 'address' },
      { internalType: 'uint256', name: 'rawAmount', type: 'uint256' },
      { internalType: 'address', name: 'recipient', type: 'address' },
    ],
    name: 'withdrawStock',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'address', name: 'asset', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
      { internalType: 'address', name: 'recipient', type: 'address' },
    ],
    name: 'withdrawPendingStockFees',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;

export const STOCK_DIVIDEND_FACET_ABI = [
  {
    inputs: [{ internalType: 'address', name: 'stock', type: 'address' }],
    name: 'getStockCorporateAction',
    outputs: [
      {
        components: [
          { internalType: 'uint256', name: 'splitFactorWad', type: 'uint256' },
          { internalType: 'uint256', name: 'maxVerifiedMultiplier', type: 'uint256' },
          { internalType: 'uint64', name: 'verifiedAt', type: 'uint64' },
        ],
        internalType: 'struct IStockDividendFacet.StockCorporateAction',
        name: '',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'address', name: 'stock', type: 'address' },
    ],
    name: 'getDividendPosition',
    outputs: [
      {
        components: [
          { internalType: 'bool', name: 'corporateActionVerified', type: 'bool' },
          { internalType: 'bool', name: 'baselineInitialized', type: 'bool' },
          { internalType: 'uint256', name: 'splitFactorWad', type: 'uint256' },
          { internalType: 'uint256', name: 'maxVerifiedMultiplier', type: 'uint256' },
          { internalType: 'uint256', name: 'currentDividendMultiplier', type: 'uint256' },
          { internalType: 'uint256', name: 'principalDividendScaledBalance', type: 'uint256' },
          { internalType: 'uint256', name: 'harvestableDividendRaw', type: 'uint256' },
          { internalType: 'uint256', name: 'cumulativeDonated', type: 'uint256' },
        ],
        internalType: 'struct IStockDividendFacet.DividendPositionView',
        name: 'divPos',
        type: 'tuple',
      },
    ],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'address', name: 'asset', type: 'address' },
    ],
    name: 'getCumulativeDividendDonations',
    outputs: [{ internalType: 'uint256', name: '', type: 'uint256' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [
      { internalType: 'address', name: 'meToken', type: 'address' },
      { internalType: 'address', name: 'stock', type: 'address' },
    ],
    name: 'syncDividendPrincipalBaseline',
    outputs: [],
    stateMutability: 'nonpayable',
    type: 'function',
  },
] as const;
