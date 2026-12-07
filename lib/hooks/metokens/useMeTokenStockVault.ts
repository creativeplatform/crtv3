'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { encodeFunctionData, zeroAddress, type Address } from 'viem';
import { publicClient } from '@/lib/viem';
import { useSmartAccountClient } from '@/lib/wallet/react';
import { useGasSponsorship } from '@/lib/hooks/wallet/useGasSponsorship';
import { useToast } from '@/components/ui/use-toast';
import { appendBuilderCode } from '@/lib/utils/builder-code';
import { logger } from '@/lib/utils/logger';
import {
  METOKEN_DIAMOND_BASE,
  METOKENS_BASE_ASSETS,
} from '@/lib/contracts/metokens/deployments';
import {
  CONFIGURE_STOCK_STRATEGY_SELECTOR,
  DIAMOND_LOUPE_FACET_ADDRESS_ABI,
  HARVEST_DIVIDENDS_SELECTOR,
  METOKEN_HUB_READ_ABI,
  STOCK_DIVIDEND_FACET_ABI,
  STOCK_FACET_ABI,
  StockStrategyMode,
} from '@/lib/contracts/metokens/stockFacet';

const ERC20_METADATA_ABI = [
  {
    inputs: [
      { internalType: 'address', name: 'spender', type: 'address' },
      { internalType: 'uint256', name: 'amount', type: 'uint256' },
    ],
    name: 'approve',
    outputs: [{ internalType: 'bool', name: '', type: 'bool' }],
    stateMutability: 'nonpayable',
    type: 'function',
  },
  {
    inputs: [],
    name: 'symbol',
    outputs: [{ internalType: 'string', name: '', type: 'string' }],
    stateMutability: 'view',
    type: 'function',
  },
  {
    inputs: [],
    name: 'decimals',
    outputs: [{ internalType: 'uint8', name: '', type: 'uint8' }],
    stateMutability: 'view',
    type: 'function',
  },
] as const;

export interface AssetMetadata {
  address: Address;
  symbol: string;
  decimals: number;
}

const KNOWN_BASE_ASSETS: Record<string, { symbol: string; decimals: number }> = {
  [METOKENS_BASE_ASSETS.DAI.toLowerCase()]: { symbol: 'DAI', decimals: 18 },
  [METOKENS_BASE_ASSETS.USDC.toLowerCase()]: { symbol: 'USDC', decimals: 6 },
  [METOKENS_BASE_ASSETS.USDS.toLowerCase()]: { symbol: 'USDS', decimals: 18 },
  [METOKENS_BASE_ASSETS.GHO.toLowerCase()]: { symbol: 'GHO', decimals: 18 },
};

async function resolveAssetMetadata(address: Address): Promise<AssetMetadata> {
  const known = KNOWN_BASE_ASSETS[address.toLowerCase()];
  if (known) {
    return { address, ...known };
  }
  try {
    const [symbol, decimals] = await Promise.all([
      publicClient.readContract({
        address,
        abi: ERC20_METADATA_ABI,
        functionName: 'symbol',
      }),
      publicClient.readContract({
        address,
        abi: ERC20_METADATA_ABI,
        functionName: 'decimals',
      }),
    ]);
    return { address, symbol, decimals: Number(decimals) };
  } catch {
    return {
      address,
      symbol: `${address.slice(0, 6)}...${address.slice(-4)}`,
      decimals: 18,
    };
  }
}

export interface MeTokenStockConfigState {
  enabled: boolean;
  allowKeeperExecution: boolean;
  mode: StockStrategyMode;
  feeToStockBps: number;
  maxSlippageBps: number;
  targetStockBps: number;
  beneficiary: Address;
  basketStocks: Address[];
  basketWeightsBps: number[];
}

export interface PendingFeeBalance {
  asset: Address;
  symbol: string;
  decimals: number;
  amount: bigint;
  isCurrentHub: boolean;
}

export interface StockPositionState {
  stock: Address;
  stockDecimals?: number;
  inActiveBasket: boolean;
  isApproved: boolean;
  rawBalance: bigint;
  scaledBalance: bigint;
  currentMultiplier: bigint;
  principalScaledBalance: bigint;
  costBasisAsset: Address;
  costBasisSymbol: string;
  costBasisDecimals: number;
  costBasis: bigint;
  multiplierDeltaRaw: bigint;
}

export interface DividendPositionState {
  corporateActionVerified: boolean;
  baselineInitialized: boolean;
  splitFactorWad: bigint;
  maxVerifiedMultiplier: bigint;
  currentDividendMultiplier: bigint;
  principalDividendScaledBalance: bigint;
  harvestableDividendRaw: bigint;
  cumulativeDonated: bigint;
}

export interface ConfigureStockStrategyInput {
  mode: StockStrategyMode;
  feeToStockBps: number;
  maxSlippageBps: number;
  allowKeeperExecution: boolean;
  beneficiary: Address;
  basketStocks: Address[];
  basketWeightsBps: number[];
}

export function useMeTokenStockVault(
  meTokenAddress?: Address,
  catalogAddresses: Address[] = []
) {
  const { client } = useSmartAccountClient({});
  const { getGasContext } = useGasSponsorship();
  const { toast } = useToast();

  const [isFacetInstalled, setIsFacetInstalled] = useState<boolean>(false);
  const [isPhase2Installed, setIsPhase2Installed] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [maxFeeToStockBps, setMaxFeeToStockBps] = useState<number>(0);
  const [meTokenOwner, setMeTokenOwner] = useState<Address | null>(null);
  const [hubAsset, setHubAsset] = useState<AssetMetadata | null>(null);
  const [isHubAssetApprovedForKeeper, setIsHubAssetApprovedForKeeper] =
    useState<boolean>(false);
  const [config, setConfig] = useState<MeTokenStockConfigState | null>(null);
  const [pendingFees, setPendingFees] = useState<bigint>(BigInt(0));
  const [pendingFeeBalances, setPendingFeeBalances] = useState<
    PendingFeeBalance[]
  >([]);
  const [approvedStockSet, setApprovedStockSet] = useState<Set<string>>(new Set());
  const [positions, setPositions] = useState<StockPositionState[]>([]);
  const [dividendPositionsByStock, setDividendPositionsByStock] = useState<
    Record<string, DividendPositionState>
  >({});
  const [cumulativeDividendDonated, setCumulativeDividendDonated] =
    useState<bigint>(BigInt(0));
  const [loading, setLoading] = useState<boolean>(true);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Stable key so refetch does not thrash when catalog array identity changes
  const catalogKey = useMemo(
    () =>
      catalogAddresses
        .map((a) => a.toLowerCase())
        .sort()
        .join(','),
    [catalogAddresses]
  );

  const refetch = useCallback(async () => {
    if (!meTokenAddress) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      // 1. Resolve the meToken's live owner and hub connector asset onchain (DAI / USDC / USDS / GHO)
      let resolvedHubAsset: AssetMetadata | null = null;
      let resolvedMeTokenOwner: Address | null = null;
      try {
        const meTokenInfo = await publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: METOKEN_HUB_READ_ABI,
          functionName: 'getMeTokenInfo',
          args: [meTokenAddress],
        });
        if (meTokenInfo.owner && meTokenInfo.owner !== zeroAddress) {
          resolvedMeTokenOwner = meTokenInfo.owner;
        }
        if (meTokenInfo.hubId > BigInt(0)) {
          const hubInfo = await publicClient.readContract({
            address: METOKEN_DIAMOND_BASE,
            abi: METOKEN_HUB_READ_ABI,
            functionName: 'getHubInfo',
            args: [meTokenInfo.hubId],
          });
          if (hubInfo.asset && hubInfo.asset !== zeroAddress) {
            resolvedHubAsset = await resolveAssetMetadata(hubInfo.asset);
          }
        }
      } catch (hubErr) {
        logger.warn('Could not read onchain hub asset for meToken:', hubErr);
      }
      setMeTokenOwner(resolvedMeTokenOwner);
      setHubAsset(resolvedHubAsset);

      // 2. Check via DiamondLoupe whether StockFacet (Phase 1) and StockDividendFacet (Phase 2) are live
      const [facetAddr, phase2FacetAddr] = await Promise.all([
        publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: DIAMOND_LOUPE_FACET_ADDRESS_ABI,
          functionName: 'facetAddress',
          args: [CONFIGURE_STOCK_STRATEGY_SELECTOR],
        }),
        publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: DIAMOND_LOUPE_FACET_ADDRESS_ABI,
          functionName: 'facetAddress',
          args: [HARVEST_DIVIDENDS_SELECTOR],
        }),
      ]);

      if (!facetAddr || facetAddr.toLowerCase() === zeroAddress) {
        setIsFacetInstalled(false);
        setIsPhase2Installed(false);
        setIsHubAssetApprovedForKeeper(false);
        setConfig(null);
        setPositions([]);
        setDividendPositionsByStock({});
        setCumulativeDividendDonated(BigInt(0));
        setApprovedStockSet(new Set());
        setPendingFees(BigInt(0));
        setPendingFeeBalances([]);
        setLoading(false);
        return;
      }

      const phase2Live = Boolean(
        phase2FacetAddr && phase2FacetAddr.toLowerCase() !== zeroAddress
      );
      setIsFacetInstalled(true);
      setIsPhase2Installed(phase2Live);

      // 3. Read global state & creator strategy config
      const [paused, maxFeeBps, rawCfg] = await Promise.all([
        publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'isStockPaused',
        }),
        publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'getMaxFeeToStockBps',
        }),
        publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'getMeTokenStockConfig',
          args: [meTokenAddress],
        }),
      ]);

      setIsPaused(Boolean(paused));
      setMaxFeeToStockBps(Number(maxFeeBps));

      const parsedConfig: MeTokenStockConfigState = {
        enabled: rawCfg.enabled,
        allowKeeperExecution: rawCfg.allowKeeperExecution,
        mode: rawCfg.mode as StockStrategyMode,
        feeToStockBps: Number(rawCfg.feeToStockBps),
        maxSlippageBps: Number(rawCfg.maxSlippageBps),
        targetStockBps: Number(rawCfg.targetStockBps),
        beneficiary: rawCfg.beneficiary,
        basketStocks: [...rawCfg.basketStocks],
        basketWeightsBps: rawCfg.basketWeightsBps.map((w) => Number(w)),
      };
      setConfig(parsedConfig);

      // 4. Check keeper settlement-asset approval & read pending fees across ALL Base hub assets
      if (resolvedHubAsset) {
        try {
          const stableCfg = await publicClient.readContract({
            address: METOKEN_DIAMOND_BASE,
            abi: STOCK_FACET_ABI,
            functionName: 'getStableAssetConfig',
            args: [resolvedHubAsset.address],
          });
          setIsHubAssetApprovedForKeeper(Boolean(stableCfg.active));
        } catch {
          setIsHubAssetApprovedForKeeper(false);
        }
      } else {
        setIsHubAssetApprovedForKeeper(false);
      }

      const feeAssetMap = new Map<string, Address>();
      for (const knownAddr of Object.values(METOKENS_BASE_ASSETS)) {
        feeAssetMap.set(knownAddr.toLowerCase(), knownAddr as Address);
      }
      if (resolvedHubAsset) {
        feeAssetMap.set(
          resolvedHubAsset.address.toLowerCase(),
          resolvedHubAsset.address
        );
      }
      const feeAssets = Array.from(feeAssetMap.values());
      const feeResults = await publicClient.multicall({
        contracts: feeAssets.map((asset) => ({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'getPendingStockFees' as const,
          args: [meTokenAddress, asset] as const,
        })),
        allowFailure: true,
      });

      const feeBalances: PendingFeeBalance[] = [];
      let currentHubPending = BigInt(0);
      await Promise.all(
        feeResults.map(async (res, idx) => {
          if (res.status !== 'success') return;
          const asset = feeAssets[idx];
          const isCurrentHub = Boolean(
            resolvedHubAsset &&
              asset.toLowerCase() === resolvedHubAsset.address.toLowerCase()
          );
          if (isCurrentHub) {
            currentHubPending = res.result;
          }
          if (isCurrentHub || res.result > BigInt(0)) {
            const meta =
              isCurrentHub && resolvedHubAsset
                ? resolvedHubAsset
                : await resolveAssetMetadata(asset);
            feeBalances.push({
              asset,
              symbol: meta.symbol,
              decimals: meta.decimals,
              amount: res.result,
              isCurrentHub,
            });
          }
        })
      );
      feeBalances.sort((a, b) => Number(b.isCurrentHub) - Number(a.isCurrentHub));
      setPendingFees(currentHubPending);
      setPendingFeeBalances(feeBalances);

      // 5. Build union of basketStocks + catalog tokens for onchain approval & open-position discovery
      const candidateMap = new Map<string, Address>();
      const basketSet = new Set<string>();
      for (const s of parsedConfig.basketStocks) {
        const key = s.toLowerCase();
        candidateMap.set(key, s);
        basketSet.add(key);
      }
      if (catalogKey) {
        for (const addr of catalogKey.split(',')) {
          if (addr && !candidateMap.has(addr)) {
            candidateMap.set(addr, addr as Address);
          }
        }
      }
      const candidates = Array.from(candidateMap.values());

      if (candidates.length > 0) {
        // Batch-check onchain approval via getStockAssetConfig
        const approvalCalls = candidates.map((stock) => ({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'getStockAssetConfig' as const,
          args: [stock] as const,
        }));
        const approvalResults = await publicClient.multicall({
          contracts: approvalCalls,
          allowFailure: true,
        });

        const nextApproved = new Set<string>();
        const stockDecimalsMap = new Map<string, number>();
        approvalResults.forEach((res, idx) => {
          if (res.status !== 'success') return;
          const stockKey = candidates[idx].toLowerCase();
          if (res.result.active) {
            nextApproved.add(stockKey);
          }
          const dec = Number(res.result.decimals);
          if (dec > 0) {
            stockDecimalsMap.set(stockKey, dec);
          }
        });
        setApprovedStockSet(nextApproved);

        // Discover positions across ALL candidates (including delisted stocks) so removed/delisted holdings remain withdrawable!
        const posCalls = candidates.map((stock) => ({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'getCreatorStockPosition' as const,
          args: [meTokenAddress, stock] as const,
        }));
        const posResults = await publicClient.multicall({
          contracts: posCalls,
          allowFailure: true,
        });

        const rawPositions: Array<{
          stock: Address;
          inActiveBasket: boolean;
          isApproved: boolean;
          pos: {
            rawBalance: bigint;
            scaledBalance: bigint;
            currentMultiplier: bigint;
            principalScaledBalance: bigint;
            costBasisAsset: Address;
            costBasis: bigint;
            multiplierDeltaRaw: bigint;
          };
        }> = [];

        posResults.forEach((res, idx) => {
          if (res.status !== 'success') return;
          const stock = candidates[idx];
          const key = stock.toLowerCase();
          const inActiveBasket = basketSet.has(key);
          const isApproved = nextApproved.has(key);
          if (inActiveBasket || res.result.rawBalance > BigInt(0)) {
            rawPositions.push({
              stock,
              inActiveBasket,
              isApproved,
              pos: res.result,
            });
          }
        });

        // Resolve symbol & decimals for each position's own costBasisAsset
        const basisAssetMetaCache = new Map<string, AssetMetadata>();
        const enriched: StockPositionState[] = await Promise.all(
          rawPositions.map(async ({ stock, inActiveBasket, isApproved, pos }) => {
            const basisAddr =
              pos.costBasisAsset && pos.costBasisAsset !== zeroAddress
                ? pos.costBasisAsset
                : resolvedHubAsset?.address ?? zeroAddress;
            const basisKey = basisAddr.toLowerCase();
            let meta = basisAssetMetaCache.get(basisKey);
            if (!meta && basisAddr !== zeroAddress) {
              meta = await resolveAssetMetadata(basisAddr);
              basisAssetMetaCache.set(basisKey, meta);
            }
            return {
              stock,
              stockDecimals: stockDecimalsMap.get(stock.toLowerCase()) ?? 8,
              inActiveBasket,
              isApproved,
              rawBalance: pos.rawBalance,
              scaledBalance: pos.scaledBalance,
              currentMultiplier: pos.currentMultiplier,
              principalScaledBalance: pos.principalScaledBalance,
              costBasisAsset: basisAddr,
              costBasisSymbol: meta?.symbol ?? 'ASSET',
              costBasisDecimals: meta?.decimals ?? 18,
              costBasis: pos.costBasis,
              multiplierDeltaRaw: pos.multiplierDeltaRaw,
            };
          })
        );
        setPositions(enriched);

        // 5. Phase 2: fetch dividend position status & cumulative locked-backing donations
        if (phase2Live) {
          const [divResults, cumDonated] = await Promise.all([
            enriched.length > 0
              ? publicClient.multicall({
                  contracts: enriched.map((p) => ({
                    address: METOKEN_DIAMOND_BASE,
                    abi: STOCK_DIVIDEND_FACET_ABI,
                    functionName: 'getDividendPosition' as const,
                    args: [meTokenAddress, p.stock] as const,
                  })),
                  allowFailure: true,
                })
              : Promise.resolve([]),
            resolvedHubAsset
              ? publicClient
                  .readContract({
                    address: METOKEN_DIAMOND_BASE,
                    abi: STOCK_DIVIDEND_FACET_ABI,
                    functionName: 'getCumulativeDividendDonations',
                    args: [meTokenAddress, resolvedHubAsset.address],
                  })
                  .catch(() => BigInt(0))
              : Promise.resolve(BigInt(0)),
          ]);

          const nextDivMap: Record<string, DividendPositionState> = {};
          divResults.forEach((res, idx) => {
            if (res.status !== 'success') return;
            const stockKey = enriched[idx].stock.toLowerCase();
            nextDivMap[stockKey] = {
              corporateActionVerified: res.result.corporateActionVerified,
              baselineInitialized: res.result.baselineInitialized,
              splitFactorWad: res.result.splitFactorWad,
              maxVerifiedMultiplier: res.result.maxVerifiedMultiplier,
              currentDividendMultiplier: res.result.currentDividendMultiplier,
              principalDividendScaledBalance:
                res.result.principalDividendScaledBalance,
              harvestableDividendRaw: res.result.harvestableDividendRaw,
              cumulativeDonated: res.result.cumulativeDonated,
            };
          });
          setDividendPositionsByStock(nextDivMap);
          setCumulativeDividendDonated(cumDonated);
        } else {
          setDividendPositionsByStock({});
          setCumulativeDividendDonated(BigInt(0));
        }
      } else {
        setApprovedStockSet(new Set());
        setPositions([]);
        setDividendPositionsByStock({});
        if (phase2Live && resolvedHubAsset) {
          const cumDonated = await publicClient
            .readContract({
              address: METOKEN_DIAMOND_BASE,
              abi: STOCK_DIVIDEND_FACET_ABI,
              functionName: 'getCumulativeDividendDonations',
              args: [meTokenAddress, resolvedHubAsset.address],
            })
            .catch(() => BigInt(0));
          setCumulativeDividendDonated(cumDonated);
        } else {
          setCumulativeDividendDonated(BigInt(0));
        }
      }
    } catch (err) {
      logger.error('Failed to read StockFacet state:', err);
      setError(err instanceof Error ? err.message : 'Failed to load Stock Vault state');
    } finally {
      setLoading(false);
    }
  }, [meTokenAddress, catalogKey]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const sendDiamondCalls = useCallback(
    async (
      calls: Array<{ target: Address; data: `0x${string}`; value?: bigint }>,
      successTitle: string,
      successDesc: string
    ) => {
      if (!client) {
        toast({
          title: 'Wallet Not Connected',
          description: 'Please sign in to manage your Stock Vault.',
          variant: 'destructive',
        });
        return null;
      }

      setIsSubmitting(true);
      try {
        const uoPayload =
          calls.length === 1
            ? {
                target: calls[0].target,
                data: appendBuilderCode(calls[0].data),
                value: calls[0].value ?? BigInt(0),
              }
            : calls.map((c) => ({
                target: c.target,
                data: appendBuilderCode(c.data),
                value: c.value ?? BigInt(0),
              }));

        const gasContext = getGasContext('usdc');
        let uo;
        try {
          uo = await client.sendUserOperation({
            uo: uoPayload as any,
            context: gasContext.context,
          });
        } catch (err) {
          if (gasContext.context) {
            logger.warn('Sponsored StockFacet call failed, retrying with standard gas...', err);
            uo = await client.sendUserOperation({ uo: uoPayload as any });
          } else {
            throw err;
          }
        }

        const txHash = await client.waitForUserOperationTransaction({ hash: uo.hash });
        toast({ title: successTitle, description: successDesc });
        await refetch();
        return txHash;
      } catch (err) {
        logger.error('StockFacet transaction failed:', err);
        toast({
          title: 'Transaction Failed',
          description: err instanceof Error ? err.message : 'Unknown error',
          variant: 'destructive',
        });
        return null;
      } finally {
        setIsSubmitting(false);
      }
    },
    [client, getGasContext, refetch, toast]
  );

  const configureStrategy = useCallback(
    async (input: ConfigureStockStrategyInput) => {
      if (!meTokenAddress) return null;
      const data = encodeFunctionData({
        abi: STOCK_FACET_ABI,
        functionName: 'configureStockStrategy',
        args: [
          meTokenAddress,
          input.mode,
          input.feeToStockBps,
          input.maxSlippageBps,
          input.allowKeeperExecution,
          input.beneficiary,
          input.basketStocks,
          input.basketWeightsBps,
        ],
      });
      return sendDiamondCalls(
        [{ target: METOKEN_DIAMOND_BASE, data }],
        'Stock Vault Configured',
        'Your Creator Retirement Fund basket has been saved on Base.'
      );
    },
    [meTokenAddress, sendDiamondCalls]
  );

  const disableStrategy = useCallback(async () => {
    if (!meTokenAddress) return null;
    const data = encodeFunctionData({
      abi: STOCK_FACET_ABI,
      functionName: 'disableStockStrategy',
      args: [meTokenAddress],
    });
    return sendDiamondCalls(
      [{ target: METOKEN_DIAMOND_BASE, data }],
      'Stock Strategy Disabled',
      'Fee routing to stocks has been paused for your MeToken.'
    );
  }, [meTokenAddress, sendDiamondCalls]);

  const fundVault = useCallback(
    async (asset: Address, amount: bigint) => {
      if (!meTokenAddress) return null;
      const approveData = encodeFunctionData({
        abi: ERC20_METADATA_ABI,
        functionName: 'approve',
        args: [METOKEN_DIAMOND_BASE, amount],
      });
      const fundData = encodeFunctionData({
        abi: STOCK_FACET_ABI,
        functionName: 'fundStockVault',
        args: [meTokenAddress, asset, amount],
      });
      return sendDiamondCalls(
        [
          { target: asset, data: approveData },
          { target: METOKEN_DIAMOND_BASE, data: fundData },
        ],
        'Stock Vault Funded',
        'Stablecoins deposited into your pending stock conversion queue.'
      );
    },
    [meTokenAddress, sendDiamondCalls]
  );

  const withdrawStock = useCallback(
    async (stock: Address, rawAmount: bigint, recipient: Address = zeroAddress) => {
      if (!meTokenAddress) return null;
      const data = encodeFunctionData({
        abi: STOCK_FACET_ABI,
        functionName: 'withdrawStock',
        args: [meTokenAddress, stock, rawAmount, recipient],
      });
      return sendDiamondCalls(
        [{ target: METOKEN_DIAMOND_BASE, data }],
        'Stock Withdrawn',
        'Tokenized shares transferred to your eligible beneficiary wallet.'
      );
    },
    [meTokenAddress, sendDiamondCalls]
  );

  const withdrawPendingFees = useCallback(
    async (asset: Address, amount: bigint, recipient: Address = zeroAddress) => {
      if (!meTokenAddress) return null;
      const data = encodeFunctionData({
        abi: STOCK_FACET_ABI,
        functionName: 'withdrawPendingStockFees',
        args: [meTokenAddress, asset, amount, recipient],
      });
      return sendDiamondCalls(
        [{ target: METOKEN_DIAMOND_BASE, data }],
        'Pending Fees Withdrawn',
        'Unconverted stablecoin fees withdrawn to your wallet.'
      );
    },
    [meTokenAddress, sendDiamondCalls]
  );

  const syncDividendBaseline = useCallback(
    async (stock: Address) => {
      if (!meTokenAddress || !isPhase2Installed) return null;
      const data = encodeFunctionData({
        abi: STOCK_DIVIDEND_FACET_ABI,
        functionName: 'syncDividendPrincipalBaseline',
        args: [meTokenAddress, stock],
      });
      return sendDiamondCalls(
        [{ target: METOKEN_DIAMOND_BASE, data }],
        'Dividend Baseline Synced',
        'Your principal baseline is snapshotted so future verified dividends can be harvested into locked backing.'
      );
    },
    [meTokenAddress, isPhase2Installed, sendDiamondCalls]
  );

  const lookupCustomStock = useCallback(
    async (stock: Address): Promise<StockPositionState | null> => {
      if (!meTokenAddress || !isFacetInstalled) return null;
      const [pos, assetCfg] = await Promise.all([
        publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'getCreatorStockPosition',
          args: [meTokenAddress, stock],
        }),
        publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'getStockAssetConfig',
          args: [stock],
        }),
      ]);
      const basisAddr =
        pos.costBasisAsset && pos.costBasisAsset !== zeroAddress
          ? pos.costBasisAsset
          : hubAsset?.address ?? zeroAddress;
      const basisMeta =
        basisAddr !== zeroAddress ? await resolveAssetMetadata(basisAddr) : null;
      const inActiveBasket = Boolean(
        config?.basketStocks.some(
          (s) => s.toLowerCase() === stock.toLowerCase()
        )
      );
      return {
        stock,
        stockDecimals: Number(assetCfg.decimals) > 0 ? Number(assetCfg.decimals) : 8,
        inActiveBasket,
        isApproved: Boolean(assetCfg.active),
        rawBalance: pos.rawBalance,
        scaledBalance: pos.scaledBalance,
        currentMultiplier: pos.currentMultiplier,
        principalScaledBalance: pos.principalScaledBalance,
        costBasisAsset: basisAddr,
        costBasisSymbol: basisMeta?.symbol ?? 'ASSET',
        costBasisDecimals: basisMeta?.decimals ?? 18,
        costBasis: pos.costBasis,
        multiplierDeltaRaw: pos.multiplierDeltaRaw,
      };
    },
    [meTokenAddress, isFacetInstalled, hubAsset, config]
  );

  const lookupCustomPendingFee = useCallback(
    async (asset: Address): Promise<PendingFeeBalance | null> => {
      if (!meTokenAddress || !isFacetInstalled) return null;
      const [amount, meta] = await Promise.all([
        publicClient.readContract({
          address: METOKEN_DIAMOND_BASE,
          abi: STOCK_FACET_ABI,
          functionName: 'getPendingStockFees',
          args: [meTokenAddress, asset],
        }),
        resolveAssetMetadata(asset),
      ]);
      const isCurrentHub = Boolean(
        hubAsset && asset.toLowerCase() === hubAsset.address.toLowerCase()
      );
      return {
        asset,
        symbol: meta.symbol,
        decimals: meta.decimals,
        amount,
        isCurrentHub,
      };
    },
    [meTokenAddress, isFacetInstalled, hubAsset]
  );

  return {
    isFacetInstalled,
    isPhase2Installed,
    isPaused,
    maxFeeToStockBps,
    meTokenOwner,
    hubAsset,
    isHubAssetApprovedForKeeper,
    config,
    pendingFees,
    pendingFeeBalances,
    approvedStockSet,
    positions,
    dividendPositionsByStock,
    cumulativeDividendDonated,
    loading,
    isSubmitting,
    error,
    refetch,
    configureStrategy,
    disableStrategy,
    fundVault,
    withdrawStock,
    withdrawPendingFees,
    syncDividendBaseline,
    lookupCustomStock,
    lookupCustomPendingFee,
  };
}
