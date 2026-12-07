'use client';

import { useState, useMemo, useEffect, useRef } from 'react';
import { type Address, formatUnits, isAddress, zeroAddress } from 'viem';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Building2,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';
import { useTokenizedStocks } from '@/lib/hooks/metokens/useTokenizedStocks';
import { useMeTokenStockVault } from '@/lib/hooks/metokens/useMeTokenStockVault';
import {
  STOCK_STRATEGY_LABELS,
  StockStrategyMode,
} from '@/lib/contracts/metokens/stockFacet';
import type { MeTokenData } from '@/lib/hooks/metokens/useMeTokensSupabase';

interface MeTokenStockVaultProps {
  meToken: MeTokenData;
  walletAddress?: string;
}

interface BasketDraftItem {
  address: Address;
  symbol: string;
  name: string;
  weightPct: number;
}

export function MeTokenStockVault({
  meToken,
  walletAddress,
}: MeTokenStockVaultProps) {
  const meTokenAddress = meToken.address as Address;

  const {
    stocks: catalog,
    loading: catalogLoading,
    error: catalogError,
  } = useTokenizedStocks();

  const catalogAddresses = useMemo(
    () => catalog.map((t) => t.contractAddress as Address),
    [catalog]
  );

  const {
    isFacetInstalled,
    isPhase2Installed,
    isPaused,
    maxFeeToStockBps,
    hubAsset,
    isHubAssetApprovedForKeeper,
    config,
    pendingFeeBalances,
    approvedStockSet,
    positions,
    dividendPositionsByStock,
    cumulativeDividendDonated,
    loading: vaultLoading,
    isSubmitting,
    refetch,
    configureStrategy,
    disableStrategy,
    withdrawStock,
    withdrawPendingFees,
    syncDividendBaseline,
    lookupCustomStock,
    lookupCustomPendingFee,
  } = useMeTokenStockVault(meTokenAddress, catalogAddresses);

  const [selectedMode, setSelectedMode] = useState<StockStrategyMode>(
    StockStrategyMode.RETIREMENT_VAULT
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [basketDraft, setBasketDraft] = useState<BasketDraftItem[]>([]);
  const [feeToStockPct, setFeeToStockPct] = useState<number>(0);
  const [maxSlippagePct, setMaxSlippagePct] = useState<number>(2);
  const [allowKeeper, setAllowKeeper] = useState<boolean>(true);
  const [beneficiaryInput, setBeneficiaryInput] = useState<string>(
    walletAddress ?? ''
  );
  const [customAssetInput, setCustomAssetInput] = useState<string>('');
  const [customQueriedContext, setCustomQueriedContext] = useState<{
    meToken: string;
    asset: string;
  } | null>(null);
  const [recoveryRecipientInput, setRecoveryRecipientInput] =
    useState<string>('');
  const [customStockResult, setCustomStockResult] = useState<
    Awaited<ReturnType<typeof lookupCustomStock>>
  >(null);
  const [customFeeResult, setCustomFeeResult] = useState<
    Awaited<ReturnType<typeof lookupCustomPendingFee>>
  >(null);
  const [customLookupError, setCustomLookupError] = useState<string | null>(
    null
  );
  const [isLookingUpCustom, setIsLookingUpCustom] = useState<boolean>(false);
  const lookupSeqRef = useRef<number>(0);

  // Invalidate any in-flight lookups and clear recovery results whenever the active MeToken changes
  useEffect(() => {
    lookupSeqRef.current += 1;
    setSelectedMode(StockStrategyMode.RETIREMENT_VAULT);
    setIsLookingUpCustom(false);
    setCustomStockResult(null);
    setCustomFeeResult(null);
    setCustomQueriedContext(null);
    setCustomLookupError(null);
  }, [meTokenAddress]);

  // Sync draft state from on-chain config when available (preserving explicit 0% fee shares)
  useEffect(() => {
    if (!config) return;
    if (
      config.mode === StockStrategyMode.DIVIDEND_BUYBACK ||
      config.mode === StockStrategyMode.RETIREMENT_VAULT
    ) {
      setSelectedMode(config.mode);
    } else {
      setSelectedMode(StockStrategyMode.RETIREMENT_VAULT);
    }
    setFeeToStockPct(
      config.enabled
        ? config.feeToStockBps / 100
        : Math.min(25, maxFeeToStockBps / 100)
    );
    if (config.maxSlippageBps > 0) {
      setMaxSlippagePct(config.maxSlippageBps / 100);
    }
    setAllowKeeper(config.allowKeeperExecution);
    if (config.beneficiary && config.beneficiary !== zeroAddress) {
      setBeneficiaryInput(config.beneficiary);
    }
    if (config.basketStocks.length > 0) {
      setBasketDraft(
        config.basketStocks.map((addr, idx) => {
          const match = catalog.find(
            (t) => t.contractAddress.toLowerCase() === addr.toLowerCase()
          );
          return {
            address: addr,
            symbol: match?.symbol ?? `${addr.slice(0, 6)}...${addr.slice(-4)}`,
            name: match?.name ?? 'Tokenized Stock (B20)',
            weightPct: (config.basketWeightsBps[idx] ?? 0) / 100,
          };
        })
      );
    }
  }, [config, catalog, maxFeeToStockBps]);

  const handleCustomAssetInputChange = (value: string) => {
    lookupSeqRef.current += 1;
    setCustomAssetInput(value);
    setIsLookingUpCustom(false);
    setCustomStockResult(null);
    setCustomFeeResult(null);
    setCustomQueriedContext(null);
    setCustomLookupError(null);
  };

  const handleLookupCustomAsset = async (overrideAddress?: string) => {
    const trimmed = (overrideAddress ?? customAssetInput).trim();
    if (!isAddress(trimmed)) return;
    const seq = ++lookupSeqRef.current;
    const reqMeToken = meTokenAddress.toLowerCase();

    setIsLookingUpCustom(true);
    setCustomStockResult(null);
    setCustomFeeResult(null);
    setCustomQueriedContext(null);
    setCustomLookupError(null);
    try {
      const addr = trimmed as Address;
      const [stockPos, feeBal] = await Promise.all([
        lookupCustomStock(addr),
        lookupCustomPendingFee(addr),
      ]);
      if (seq !== lookupSeqRef.current) return;
      setCustomStockResult(stockPos);
      setCustomFeeResult(feeBal);
      setCustomQueriedContext({
        meToken: reqMeToken,
        asset: addr.toLowerCase(),
      });
    } catch (err) {
      if (seq !== lookupSeqRef.current) return;
      setCustomLookupError(
        err instanceof Error
          ? err.message
          : 'Failed to query onchain balance for this token address'
      );
    } finally {
      if (seq === lookupSeqRef.current) {
        setIsLookingUpCustom(false);
      }
    }
  };

  const trimmedRecoveryRecipient = recoveryRecipientInput.trim();
  const isRecoveryRecipientValid =
    !trimmedRecoveryRecipient || isAddress(trimmedRecoveryRecipient);
  const resolvedRecoveryRecipient = (
    trimmedRecoveryRecipient && isAddress(trimmedRecoveryRecipient)
      ? trimmedRecoveryRecipient
      : zeroAddress
  ) as Address;

  const recoveryResultsFresh = Boolean(
    customQueriedContext &&
      customQueriedContext.meToken === meTokenAddress.toLowerCase() &&
      customQueriedContext.asset === customAssetInput.trim().toLowerCase()
  );

  const handleRecoverStock = async (stock: Address, rawAmount: bigint) => {
    if (!isRecoveryRecipientValid || !recoveryResultsFresh) return;
    const reqSeq = lookupSeqRef.current;
    const txHash = await withdrawStock(stock, rawAmount, resolvedRecoveryRecipient);
    if (txHash && reqSeq === lookupSeqRef.current) {
      await handleLookupCustomAsset(stock);
    }
  };

  const handleRecoverPendingFees = async (asset: Address, amount: bigint) => {
    if (!isRecoveryRecipientValid || !recoveryResultsFresh) return;
    const reqSeq = lookupSeqRef.current;
    const txHash = await withdrawPendingFees(
      asset,
      amount,
      resolvedRecoveryRecipient
    );
    if (txHash && reqSeq === lookupSeqRef.current) {
      await handleLookupCustomAsset(asset);
    }
  };

  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return catalog.slice(0, 12);
    return catalog
      .filter(
        (t) =>
          t.symbol.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q)
      )
      .slice(0, 12);
  }, [catalog, searchQuery]);

  const submittedWeightsBps = useMemo(
    () => basketDraft.map((item) => Math.round((Number(item.weightPct) || 0) * 100)),
    [basketDraft]
  );

  const totalWeightBps = useMemo(
    () => submittedWeightsBps.reduce((sum, w) => sum + w, 0),
    [submittedWeightsBps]
  );

  const hasAllPositiveWeights = useMemo(
    () => submittedWeightsBps.every((w) => w > 0),
    [submittedWeightsBps]
  );

  const totalWeightPct = totalWeightBps / 100;

  const maxAllowedFeePct = isFacetInstalled ? maxFeeToStockBps / 100 : 50;

  const handleAddStock = (address: string, symbol: string, name: string) => {
    if (basketDraft.length >= 5) return;
    if (
      basketDraft.some((b) => b.address.toLowerCase() === address.toLowerCase())
    ) {
      return;
    }
    const next = [
      ...basketDraft,
      { address: address as Address, symbol, name, weightPct: 0 },
    ];
    // Evenly split weights when adding a new stock
    const baseWeight = Math.floor(100 / next.length);
    const remainder = 100 - baseWeight * next.length;
    setBasketDraft(
      next.map((item, idx) => ({
        ...item,
        weightPct: baseWeight + (idx === 0 ? remainder : 0),
      }))
    );
  };

  const handleRemoveStock = (address: Address) => {
    setBasketDraft((prev) =>
      prev.filter((b) => b.address.toLowerCase() !== address.toLowerCase())
    );
  };

  const handleWeightChange = (address: Address, value: string) => {
    const parsed = Math.max(0, Math.min(100, Number(value) || 0));
    setBasketDraft((prev) =>
      prev.map((item) =>
        item.address.toLowerCase() === address.toLowerCase()
          ? { ...item, weightPct: parsed }
          : item
      )
    );
  };

  const allDraftStocksApproved = useMemo(() => {
    if (!isFacetInstalled) return true;
    return basketDraft.every((item) =>
      approvedStockSet.has(item.address.toLowerCase())
    );
  }, [isFacetInstalled, basketDraft, approvedStockSet]);

  const canSubmitStrategy =
    isFacetInstalled &&
    !isPaused &&
    !isSubmitting &&
    basketDraft.length > 0 &&
    basketDraft.length <= 5 &&
    allDraftStocksApproved &&
    hasAllPositiveWeights &&
    totalWeightBps === 10_000 &&
    feeToStockPct >= 0 &&
    feeToStockPct <= maxAllowedFeePct &&
    maxSlippagePct > 0 &&
    maxSlippagePct <= 10 &&
    (!beneficiaryInput || isAddress(beneficiaryInput));

  const effectiveAllowKeeper =
    allowKeeper && (!isFacetInstalled || isHubAssetApprovedForKeeper);

  const effectiveMode =
    selectedMode === StockStrategyMode.DIVIDEND_BUYBACK && isPhase2Installed
      ? StockStrategyMode.DIVIDEND_BUYBACK
      : StockStrategyMode.RETIREMENT_VAULT;

  const handleSaveStrategy = async () => {
    if (!canSubmitStrategy) return;
    const beneficiary = (
      beneficiaryInput && isAddress(beneficiaryInput)
        ? beneficiaryInput
        : zeroAddress
    ) as Address;

    await configureStrategy({
      mode: effectiveMode,
      feeToStockBps: Math.round(feeToStockPct * 100),
      maxSlippageBps: Math.round(maxSlippagePct * 100),
      allowKeeperExecution: effectiveAllowKeeper,
      beneficiary,
      basketStocks: basketDraft.map((b) => b.address),
      basketWeightsBps: submittedWeightsBps,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header & Status */}
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              Creator Stock Vault (Base B20)
            </CardTitle>
            <CardDescription>
              Route a portion of your {meToken.symbol} trading fees into Coinbase
              Tokenized Stocks on Base while keeping stablecoins as your bonding
              curve floor.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={isFacetInstalled ? 'default' : 'secondary'}>
              {isFacetInstalled ? 'Live on Base' : 'Preview — Upgrade Pending'}
            </Badge>
            <Button
              variant="outline"
              size="icon"
              onClick={refetch}
              disabled={vaultLoading}
              title="Refresh Stock Vault state"
            >
              <RefreshCw
                className={`h-4 w-4 ${vaultLoading ? 'animate-spin' : ''}`}
              />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {/* Reg S Compliance Notice */}
          <Alert>
            <Globe className="h-4 w-4" />
            <AlertTitle>Regulation S Eligibility (Non-US Only)</AlertTitle>
            <AlertDescription className="text-xs sm:text-sm">
              Coinbase Tokenized Stocks (Base B20) are offered under Regulation S
              and restricted for US persons. Your core stablecoin-backed MeToken
              remains open globally—US fans can mint and burn normally because
              stock conversions happen separately from bonding-curve trades.
            </AlertDescription>
          </Alert>

          {!isFacetInstalled && !vaultLoading && (
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>StockFacet Upgrade Pending on Base Mainnet</AlertTitle>
              <AlertDescription className="text-xs sm:text-sm">
                The <code>StockFacet</code> contract has passed local and Base
                fork verification (including live B20 <code>GOOGLc</code> smoke
                tests), and is awaiting production <code>diamondCut</code>{' '}
                deployment. You can browse live Base B20 stocks and preview your
                basket below.
              </AlertDescription>
            </Alert>
          )}

          {/* Live Vault Summary */}
          {isFacetInstalled && (
            <div
              className={`grid grid-cols-1 gap-4 ${
                isPhase2Installed ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'
              }`}
            >
              <div className="rounded-lg border bg-muted/30 p-4 space-y-1">
                <p className="text-xs text-muted-foreground">Strategy Mode</p>
                <p className="font-semibold text-sm">
                  {config?.enabled
                    ? STOCK_STRATEGY_LABELS[config.mode]
                    : 'Not Configured'}
                </p>
              </div>
              <div className="rounded-lg border bg-muted/30 p-4 space-y-2">
                <p className="text-xs text-muted-foreground">Pending Fees</p>
                {pendingFeeBalances.length === 0 ? (
                  <p className="font-semibold text-sm">—</p>
                ) : (
                  <div className="space-y-1.5">
                    {pendingFeeBalances.map((fee) => (
                      <div
                        key={fee.asset}
                        className="flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="font-semibold text-sm truncate">
                            {Number(
                              formatUnits(fee.amount, fee.decimals)
                            ).toFixed(2)}{' '}
                            {fee.symbol}
                          </p>
                          {!fee.isCurrentHub && (
                            <Badge variant="outline" className="text-[10px]">
                              Previous hub
                            </Badge>
                          )}
                        </div>
                        {fee.amount > BigInt(0) && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isSubmitting}
                            onClick={() =>
                              withdrawPendingFees(fee.asset, fee.amount)
                            }
                          >
                            Withdraw
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-lg border bg-muted/30 p-4 space-y-1">
                <p className="text-xs text-muted-foreground">
                  Governance Fee Cap
                </p>
                <p className="font-semibold text-sm">
                  Up to {(maxFeeToStockBps / 100).toFixed(1)}% of trading fees
                </p>
              </div>
              {isPhase2Installed && (
                <div className="rounded-lg border bg-muted/30 p-4 space-y-1">
                  <p className="text-xs text-muted-foreground">
                    Dividends Donated to Backing
                  </p>
                  <p className="font-semibold text-sm">
                    {Number(
                      formatUnits(
                        cumulativeDividendDonated,
                        hubAsset?.decimals ?? 6
                      )
                    ).toFixed(2)}{' '}
                    {hubAsset?.symbol ?? 'USDC'}
                  </p>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Active B20 Positions */}
      {isFacetInstalled && positions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <TrendingUp className="h-4 w-4" />
              Held Tokenized Stock Positions
            </CardTitle>
            <CardDescription>
              Balances reflect Base B20 ERC-8056 multipliers (stock splits &amp;
              reinvested dividends).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {positions.map((pos) => {
              const meta = catalog.find(
                (t) =>
                  t.contractAddress.toLowerCase() === pos.stock.toLowerCase()
              );
              const stockDecimals = pos.stockDecimals ?? 8;
              const scaledShares = Number(
                formatUnits(pos.scaledBalance, stockDecimals)
              );
              const rawTokens = Number(
                formatUnits(pos.rawBalance, stockDecimals)
              );
              const mult = Number(formatUnits(pos.currentMultiplier, 18));
              const costBasisFormatted = Number(
                formatUnits(pos.costBasis, pos.costBasisDecimals)
              ).toFixed(2);
              const divPos =
                dividendPositionsByStock[pos.stock.toLowerCase()];
              const harvestableFormatted = divPos
                ? Number(
                    formatUnits(divPos.harvestableDividendRaw, stockDecimals)
                  ).toFixed(6)
                : null;
              const needsBaselineSync = Boolean(
                isPhase2Installed &&
                  pos.rawBalance > BigInt(0) &&
                  divPos?.corporateActionVerified &&
                  !divPos.baselineInitialized
              );

              return (
                <div
                  key={pos.stock}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold">
                        {meta?.symbol ?? pos.stock.slice(0, 10)}
                      </span>
                      <Badge variant="outline" className="text-xs">
                        {mult.toFixed(4)}x multiplier
                      </Badge>
                      {isPhase2Installed && divPos && (
                        <Badge
                          variant={
                            divPos.corporateActionVerified
                              ? 'default'
                              : 'secondary'
                          }
                          className="text-xs"
                        >
                          {divPos.corporateActionVerified
                            ? 'Corporate Action Verified'
                            : 'Awaiting Corporate-Action Verification'}
                        </Badge>
                      )}
                      {isPhase2Installed &&
                        divPos?.baselineInitialized && (
                          <Badge variant="outline" className="text-xs">
                            Baseline Synced
                          </Badge>
                        )}
                      {!pos.inActiveBasket && (
                        <Badge variant="secondary" className="text-xs">
                          Removed from basket
                        </Badge>
                      )}
                      {!pos.isApproved && (
                        <Badge variant="destructive" className="text-xs">
                          Delisted — Withdraw Available
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {scaledShares.toFixed(6)} scaled shares ({rawTokens.toFixed(6)}{' '}
                      raw B20) · Cost basis: {costBasisFormatted}{' '}
                      {pos.costBasisSymbol}
                    </p>
                    {isPhase2Installed &&
                      divPos &&
                      divPos.harvestableDividendRaw > BigInt(0) && (
                        <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                          Harvestable dividend: {harvestableFormatted} raw B20
                          (keeper/CLI converts into locked{' '}
                          {hubAsset?.symbol ?? 'hub'} backing)
                        </p>
                      )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {needsBaselineSync && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={isSubmitting}
                        onClick={() => syncDividendBaseline(pos.stock)}
                      >
                        Sync Dividend Baseline
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={isSubmitting || pos.rawBalance === BigInt(0)}
                      onClick={() => withdrawStock(pos.stock, pos.rawBalance)}
                    >
                      Withdraw to Beneficiary
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Basket Configurator */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" />
            Configure Stock Vault Strategy &amp; Basket
          </CardTitle>
          <CardDescription>
            Choose your vault strategy and up to 5 Coinbase Tokenized Stocks on
            Base (weights must total 100%).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Strategy Mode Selector (Phase 1 vs Phase 2) */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Vault Strategy Mode</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() =>
                  setSelectedMode(StockStrategyMode.RETIREMENT_VAULT)
                }
                className={`rounded-lg border p-3 text-left transition-colors ${
                  effectiveMode === StockStrategyMode.RETIREMENT_VAULT
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:bg-muted/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm">
                    {STOCK_STRATEGY_LABELS[StockStrategyMode.RETIREMENT_VAULT]}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    Phase 1
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Accumulate B20 stocks in your creator vault and withdraw
                  shares to your beneficiary wallet.
                </p>
              </button>

              <button
                type="button"
                disabled={!isPhase2Installed}
                onClick={() =>
                  setSelectedMode(StockStrategyMode.DIVIDEND_BUYBACK)
                }
                className={`rounded-lg border p-3 text-left transition-colors ${
                  effectiveMode === StockStrategyMode.DIVIDEND_BUYBACK
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:bg-muted/40'
                } ${!isPhase2Installed ? 'opacity-60 cursor-not-allowed' : ''}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm">
                    {STOCK_STRATEGY_LABELS[StockStrategyMode.DIVIDEND_BUYBACK]}
                  </span>
                  <Badge
                    variant={isPhase2Installed ? 'default' : 'secondary'}
                    className="text-[10px]"
                  >
                    {isPhase2Installed ? 'Phase 2' : 'Upgrade Pending'}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Convert verified B20 dividend proceeds into locked{' '}
                  {hubAsset?.symbol ?? 'hub'} backing via authorized keepers or
                  CLI while keeping stock principal intact.
                </p>
              </button>
            </div>
          </div>
          {/* Selected Basket */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>Selected Basket ({basketDraft.length}/5)</Label>
              <Badge
                variant={
                  totalWeightBps === 10_000 && hasAllPositiveWeights
                    ? 'default'
                    : 'destructive'
                }
              >
                Total: {totalWeightPct.toFixed(2)}% ({totalWeightBps} / 10,000 bps)
              </Badge>
            </div>

            {basketDraft.length === 0 ? (
              <p className="text-sm text-muted-foreground rounded-lg border border-dashed p-4 text-center">
                Select stocks from the Base B20 catalog below to build your
                basket.
              </p>
            ) : (
              <div className="space-y-2">
                {basketDraft.map((item) => (
                  <div
                    key={item.address}
                    className="flex items-center justify-between gap-3 rounded-lg border p-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-sm">{item.symbol}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {item.name}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min={1}
                        max={100}
                        value={item.weightPct}
                        onChange={(e) =>
                          handleWeightChange(item.address, e.target.value)
                        }
                        className="w-20 text-right"
                      />
                      <span className="text-xs text-muted-foreground">%</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleRemoveStock(item.address)}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Strategy Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="fee-to-stock-pct">
                Fee Share Routed to Stocks (0–{maxAllowedFeePct}%)
              </Label>
              <Input
                id="fee-to-stock-pct"
                type="number"
                min={0}
                max={maxAllowedFeePct}
                step={1}
                value={feeToStockPct}
                onChange={(e) => setFeeToStockPct(Number(e.target.value) || 0)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="max-slippage-pct">
                Max Keeper Slippage vs Chainlink Oracle (0.5–10%)
              </Label>
              <Input
                id="max-slippage-pct"
                type="number"
                min={0.5}
                max={10}
                step={0.5}
                value={maxSlippagePct}
                onChange={(e) => setMaxSlippagePct(Number(e.target.value) || 1)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="stock-beneficiary">
              Eligible Non-US Beneficiary Wallet (Optional)
            </Label>
            <Input
              id="stock-beneficiary"
              placeholder="0x... (defaults to MeToken owner)"
              value={beneficiaryInput}
              onChange={(e) => setBeneficiaryInput(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between rounded-lg border p-3">
            <div className="space-y-0.5">
              <Label htmlFor="allow-keeper">Automated Keeper Conversions</Label>
              <p className="text-xs text-muted-foreground">
                {isFacetInstalled && !isHubAssetApprovedForKeeper
                  ? `Keeper automation is not enabled for ${
                      hubAsset?.symbol ?? 'this hub asset'
                    }. You can still convert fees manually.`
                  : 'Allow authorized keepers to convert accrued fees within your Chainlink oracle slippage cap.'}
              </p>
            </div>
            <Switch
              id="allow-keeper"
              checked={effectiveAllowKeeper}
              disabled={isFacetInstalled && !isHubAssetApprovedForKeeper}
              onCheckedChange={setAllowKeeper}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              onClick={handleSaveStrategy}
              disabled={!canSubmitStrategy}
              className="flex items-center gap-2"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {isFacetInstalled
                ? 'Save Stock Strategy'
                : 'Awaiting Base Diamond Upgrade'}
            </Button>
            {isFacetInstalled && config?.enabled && (
              <Button
                variant="outline"
                onClick={disableStrategy}
                disabled={isSubmitting}
              >
                Disable Strategy
              </Button>
            )}
          </div>

          {/* Live Coinbase Tokenized Stocks Catalog */}
          <div className="border-t pt-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <Label>Base Tokenized Stocks Catalog (Coinbase B20)</Label>
              <Input
                placeholder="Search ticker or company (e.g. GOOGLc, TSLAc)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="sm:w-72"
              />
            </div>

            {catalogLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading live Base B20 stocks...
              </div>
            ) : catalogError ? (
              <Alert variant="destructive">
                <AlertDescription>{catalogError}</AlertDescription>
              </Alert>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {filteredCatalog.map((stock) => {
                  const stockKey = stock.contractAddress.toLowerCase();
                  const selected = basketDraft.some(
                    (b) => b.address.toLowerCase() === stockKey
                  );
                  const isApprovedOnchain =
                    !isFacetInstalled || approvedStockSet.has(stockKey);
                  return (
                    <div
                      key={stock.contractAddress}
                      className="flex items-center justify-between gap-2 rounded-lg border p-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-medium truncate">{stock.symbol}</p>
                          {isFacetInstalled && (
                            <Badge
                              variant={isApprovedOnchain ? 'default' : 'outline'}
                              className="text-[10px] px-1.5 py-0"
                            >
                              {isApprovedOnchain ? 'Approved' : 'Unapproved'}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {stock.name} · {stock.multiplier.toFixed(4)}x
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={selected ? 'secondary' : 'outline'}
                        disabled={
                          selected ||
                          basketDraft.length >= 5 ||
                          !isApprovedOnchain
                        }
                        onClick={() =>
                          handleAddStock(
                            stock.contractAddress,
                            stock.symbol,
                            stock.name
                          )
                        }
                      >
                        {selected ? (
                          'Added'
                        ) : !isApprovedOnchain ? (
                          'Unavailable'
                        ) : (
                          <>
                            <Plus className="h-3.5 w-3.5 mr-1" />
                            Add
                          </>
                        )}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Recovery Escape Hatch for Off-Catalog Stocks & Historical Settlement Assets */}
      {isFacetInstalled && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Asset Recovery (Off-Catalog / Historical Hubs)
            </CardTitle>
            <CardDescription>
              Inspect and withdraw any B20 stock or pending settlement token by
              contract address, even if removed from the Coinbase catalog or
              known hub list.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                placeholder="Paste B20 stock or ERC-20 token address (0x...)"
                value={customAssetInput}
                onChange={(e) => handleCustomAssetInputChange(e.target.value)}
              />
              <Button
                variant="outline"
                disabled={
                  !isAddress(customAssetInput.trim()) ||
                  isLookingUpCustom ||
                  isSubmitting
                }
                onClick={() => handleLookupCustomAsset()}
              >
                {isLookingUpCustom ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'Check Onchain Balance'
                )}
              </Button>
            </div>

            <div className="space-y-1">
              <Label htmlFor="recovery-recipient" className="text-xs">
                Eligible Recipient Wallet (Optional — defaults to configured
                beneficiary)
              </Label>
              <Input
                id="recovery-recipient"
                placeholder="0x... (override if configured beneficiary is policy-blocked)"
                value={recoveryRecipientInput}
                onChange={(e) => setRecoveryRecipientInput(e.target.value)}
              />
              {!isRecoveryRecipientValid && (
                <p className="text-xs text-destructive">
                  Enter a valid 0x Ethereum address or leave blank to use your
                  configured beneficiary.
                </p>
              )}
            </div>

            {customLookupError && (
              <Alert variant="destructive">
                <AlertDescription>{customLookupError}</AlertDescription>
              </Alert>
            )}

            {recoveryResultsFresh &&
              customStockResult &&
              customStockResult.rawBalance > BigInt(0) && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <div>
                    <p className="font-medium">
                      Stock Position: {customStockResult.stock.slice(0, 10)}...
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {Number(
                        formatUnits(customStockResult.rawBalance, 8)
                      ).toFixed(6)}{' '}
                      raw B20 · Cost basis:{' '}
                      {Number(
                        formatUnits(
                          customStockResult.costBasis,
                          customStockResult.costBasisDecimals
                        )
                      ).toFixed(2)}{' '}
                      {customStockResult.costBasisSymbol}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isSubmitting || !isRecoveryRecipientValid}
                    onClick={() =>
                      handleRecoverStock(
                        customStockResult.stock,
                        customStockResult.rawBalance
                      )
                    }
                  >
                    Withdraw Stock
                  </Button>
                </div>
              )}

            {recoveryResultsFresh &&
              customFeeResult &&
              customFeeResult.amount > BigInt(0) && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border p-3 text-sm">
                  <div>
                    <p className="font-medium">
                      Pending Fees:{' '}
                      {Number(
                        formatUnits(
                          customFeeResult.amount,
                          customFeeResult.decimals
                        )
                      ).toFixed(2)}{' '}
                      {customFeeResult.symbol}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {customFeeResult.asset}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isSubmitting || !isRecoveryRecipientValid}
                    onClick={() =>
                      handleRecoverPendingFees(
                        customFeeResult.asset,
                        customFeeResult.amount
                      )
                    }
                  >
                    Withdraw Pending Fees
                  </Button>
                </div>
              )}

            {recoveryResultsFresh &&
              customStockResult &&
              customStockResult.rawBalance === BigInt(0) &&
              customFeeResult &&
              customFeeResult.amount === BigInt(0) && (
                <p className="text-xs text-muted-foreground">
                  No open stock balance or pending fees found for this token
                  address.
                </p>
              )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
