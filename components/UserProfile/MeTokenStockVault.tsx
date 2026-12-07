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
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import {
  AlertTriangle,
  Building2,
  ChevronDown,
  Globe,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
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
  iconUrl: string | null;
  weightPct: number;
}

/** Mobile-friendly info tooltip: works on desktop hover AND mobile tap. */
function InfoTip({ label, content }: { label: string; content: string }) {
  const [open, setOpen] = useState(false);

  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOpen((prev) => !prev);
          }}
          className="inline-flex items-center justify-center rounded-full p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring align-middle shrink-0"
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className="max-w-[260px] text-xs leading-relaxed font-normal"
      >
        {content}
      </TooltipContent>
    </Tooltip>
  );
}

/** Renders the stock's Coinbase logo when available, falling back to a clean ticker badge. */
function StockAvatar({
  iconUrl,
  symbol,
  name,
}: {
  iconUrl?: string | null;
  symbol: string;
  name?: string;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const initials = symbol.replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'ST';

  if (iconUrl && !imgFailed) {
    return (
      <img
        src={iconUrl}
        alt={name ? `${name} logo` : `${symbol} logo`}
        className="h-8 w-8 rounded-full object-cover bg-muted border shrink-0"
        loading="lazy"
        onError={() => setImgFailed(true)}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="h-8 w-8 rounded-full bg-primary/10 text-primary border border-primary/20 flex items-center justify-center text-xs font-semibold shrink-0"
    >
      {initials}
    </div>
  );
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
    meTokenOwner,
    hubAsset,
    isHubAssetApprovedForKeeper,
    config,
    pendingFeeBalances,
    approvedStockSet,
    positions,
    dividendPositionsByStock,
    cumulativeDividendDonated,
    loading: vaultLoading,
    error: vaultError,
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
  const [showAdvancedSettings, setShowAdvancedSettings] =
    useState<boolean>(false);
  const [showRecoverySection, setShowRecoverySection] =
    useState<boolean>(false);
  const [useCustomRecoveryRecipient, setUseCustomRecoveryRecipient] =
    useState<boolean>(false);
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
            name: match?.name ?? 'Tokenized Stock',
            iconUrl: match?.iconUrl ?? null,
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
          : 'Could not check balance for this token address'
      );
    } finally {
      if (seq === lookupSeqRef.current) {
        setIsLookingUpCustom(false);
      }
    }
  };

  const trimmedRecoveryRecipient = useCustomRecoveryRecipient
    ? recoveryRecipientInput.trim()
    : '';
  const isCustomRecoveryRecipientValid =
    isAddress(trimmedRecoveryRecipient) &&
    trimmedRecoveryRecipient.toLowerCase() !== zeroAddress;
  const isRecoveryRecipientValid = useCustomRecoveryRecipient
    ? isCustomRecoveryRecipientValid
    : true;

  const hasLoadedVaultConfig = !vaultLoading && !vaultError && config !== null;

  const defaultRecoveryDestination: Address | null = !hasLoadedVaultConfig
    ? null
    : config.beneficiary && config.beneficiary !== zeroAddress
      ? config.beneficiary
      : meTokenOwner && meTokenOwner !== zeroAddress
        ? meTokenOwner
        : null;

  const effectiveRecoveryDestination: Address | null = useCustomRecoveryRecipient
    ? isCustomRecoveryRecipientValid
      ? (trimmedRecoveryRecipient as Address)
      : null
    : defaultRecoveryDestination;

  const canSubmitRecoveryWithdrawal = Boolean(
    isRecoveryRecipientValid && effectiveRecoveryDestination
  );

  const recoveryResultsFresh = Boolean(
    customQueriedContext &&
      customQueriedContext.meToken === meTokenAddress.toLowerCase() &&
      customQueriedContext.asset === customAssetInput.trim().toLowerCase()
  );

  const handleRecoverStock = async (stock: Address, rawAmount: bigint) => {
    if (!effectiveRecoveryDestination || !recoveryResultsFresh) return;
    const reqSeq = lookupSeqRef.current;
    const txHash = await withdrawStock(
      stock,
      rawAmount,
      effectiveRecoveryDestination
    );
    if (txHash && reqSeq === lookupSeqRef.current) {
      await handleLookupCustomAsset(stock);
    }
  };

  const handleRecoverPendingFees = async (asset: Address, amount: bigint) => {
    if (!effectiveRecoveryDestination || !recoveryResultsFresh) return;
    const reqSeq = lookupSeqRef.current;
    const txHash = await withdrawPendingFees(
      asset,
      amount,
      effectiveRecoveryDestination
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
  const formattedTotalWeight =
    totalWeightBps % 100 === 0
      ? `${totalWeightPct.toFixed(0)}%`
      : `${totalWeightPct.toFixed(2)}%`;
  const weightDeltaBps = 10_000 - totalWeightBps;
  const formattedWeightDelta =
    Math.abs(weightDeltaBps) % 100 === 0
      ? `${(Math.abs(weightDeltaBps) / 100).toFixed(0)}%`
      : `${(Math.abs(weightDeltaBps) / 100).toFixed(2)}%`;

  const maxAllowedFeePct = isFacetInstalled ? maxFeeToStockBps / 100 : 50;

  const handleAddStock = (
    address: string,
    symbol: string,
    name: string,
    iconUrl: string | null = null
  ) => {
    if (basketDraft.length >= 5) return;
    if (
      basketDraft.some((b) => b.address.toLowerCase() === address.toLowerCase())
    ) {
      return;
    }
    const next = [
      ...basketDraft,
      { address: address as Address, symbol, name, iconUrl, weightPct: 0 },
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

  const modeDisplayName = (mode: StockStrategyMode) => {
    if (mode === StockStrategyMode.RETIREMENT_VAULT) return 'Save Stocks';
    if (mode === StockStrategyMode.DIVIDEND_BUYBACK) return 'Dividend Buyback';
    return STOCK_STRATEGY_LABELS[mode];
  };

  return (
    <TooltipProvider delayDuration={150}>
      <div className="space-y-5">
        {/* Header & Summary */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
            <div className="space-y-1 min-w-0">
              <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
                <Building2 className="h-5 w-5 shrink-0" />
                <span>Creator Stock Vault</span>
                <InfoTip
                  label="About Creator Stock Vault"
                  content={`Powered by Coinbase Tokenized Stocks on Base. A slice of your ${meToken.symbol} trading fees is routed into stocks you pick, while stablecoins remain the backing floor for your token.`}
                />
              </CardTitle>
              <CardDescription className="text-xs sm:text-sm">
                Invest a portion of your {meToken.symbol} fees into real-world
                stocks.
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Badge
                variant={isFacetInstalled ? 'default' : 'secondary'}
                className="text-xs"
              >
                {isFacetInstalled ? 'Live' : 'Preview'}
              </Badge>
              <Button
                variant="outline"
                size="icon"
                className="h-8 w-8"
                onClick={refetch}
                disabled={vaultLoading}
                title="Refresh Stock Vault"
              >
                <RefreshCw
                  className={`h-4 w-4 ${vaultLoading ? 'animate-spin' : ''}`}
                />
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Compact Eligibility Note */}
            <div className="flex items-center gap-2 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span>Available for non-US creators</span>
              <InfoTip
                label="Eligibility details"
                content="Tokenized stocks follow Regulation S rules and are restricted for US persons. Your core creator token stays open globally — US fans can still buy and sell normally."
              />
            </div>

            {!isFacetInstalled && !vaultLoading && (
              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle className="text-sm">Upgrade Pending</AlertTitle>
                <AlertDescription className="text-xs">
                  You can browse stocks and preview your basket now. Saving
                  unlocks once the Base upgrade completes.
                </AlertDescription>
              </Alert>
            )}

            {/* Live Vault Summary */}
            {isFacetInstalled && (
              <div
                className={`grid grid-cols-2 gap-3 ${
                  isPhase2Installed ? 'lg:grid-cols-4' : 'sm:grid-cols-3'
                }`}
              >
                <div className="rounded-lg border bg-muted/20 p-3 space-y-1">
                  <p className="text-xs text-muted-foreground">Strategy</p>
                  <p className="font-semibold text-sm">
                    {config?.enabled ? modeDisplayName(config.mode) : 'Not set'}
                  </p>
                </div>

                <div className="rounded-lg border bg-muted/20 p-3 space-y-1">
                  <div className="flex items-center gap-1">
                    <p className="text-xs text-muted-foreground">Pending Fees</p>
                    <InfoTip
                      label="About pending fees"
                      content="Fees collected from trades that are waiting to be invested into your selected stocks. You can withdraw them anytime."
                    />
                  </div>
                  {pendingFeeBalances.length === 0 ? (
                    <p className="font-semibold text-sm">—</p>
                  ) : (
                    <div className="space-y-2">
                      {pendingFeeBalances.map((fee) => (
                        <div
                          key={fee.asset}
                          className="flex flex-col items-start gap-1.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <p className="font-semibold text-sm break-words">
                            {Number(
                              formatUnits(fee.amount, fee.decimals)
                            ).toFixed(2)}{' '}
                            {fee.symbol}
                          </p>
                          {fee.amount > BigInt(0) && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-xs shrink-0"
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

                <div className="rounded-lg border bg-muted/20 p-3 space-y-1">
                  <div className="flex items-center gap-1">
                    <p className="text-xs text-muted-foreground">Max Fee Cap</p>
                    <InfoTip
                      label="About max fee cap"
                      content="The maximum percentage of trading fees that can be routed into stocks."
                    />
                  </div>
                  <p className="font-semibold text-sm">
                    Up to {(maxFeeToStockBps / 100).toFixed(0)}%
                  </p>
                </div>

                {isPhase2Installed && (
                  <div className="rounded-lg border bg-muted/20 p-3 space-y-1">
                    <div className="flex items-center gap-1">
                      <p className="text-xs text-muted-foreground">
                        Dividends Donated
                      </p>
                      <InfoTip
                        label="About dividends donated"
                        content="Total stock dividends converted into stablecoins and added to your token's locked backing."
                      />
                    </div>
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

        {/* Held Stock Positions */}
        {isFacetInstalled && positions.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <TrendingUp className="h-4 w-4" />
                <span>Your Stocks</span>
                <InfoTip
                  label="About held stocks"
                  content="Shares held in your vault. Balances automatically reflect stock splits and reinvested dividends."
                />
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {positions.map((pos) => {
                const meta = catalog.find(
                  (t) =>
                    t.contractAddress.toLowerCase() === pos.stock.toLowerCase()
                );
                const stockDecimals = pos.stockDecimals ?? meta?.decimals ?? 8;
                const scaledShares = Number(
                  formatUnits(pos.scaledBalance, stockDecimals)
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
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border p-3.5"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <StockAvatar
                        iconUrl={meta?.iconUrl}
                        symbol={meta?.symbol ?? pos.stock.slice(0, 6)}
                        name={meta?.name}
                      />
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-semibold text-sm">
                            {meta?.symbol ?? pos.stock.slice(0, 10)}
                          </span>
                          {meta?.name && (
                            <span className="text-xs text-muted-foreground truncate">
                              {meta.name}
                            </span>
                          )}
                          {isPhase2Installed && divPos && (
                            <Badge
                              variant={
                                divPos.corporateActionVerified
                                  ? 'default'
                                  : 'secondary'
                              }
                              className="text-[10px]"
                            >
                              {divPos.corporateActionVerified
                                ? 'Verified'
                                : 'Pending verification'}
                            </Badge>
                          )}
                          {isPhase2Installed && divPos?.baselineInitialized && (
                            <Badge variant="outline" className="text-[10px]">
                              Baseline synced
                            </Badge>
                          )}
                          {!pos.inActiveBasket && (
                            <Badge variant="secondary" className="text-[10px]">
                              Not in basket
                            </Badge>
                          )}
                          {!pos.isApproved && (
                            <Badge variant="destructive" className="text-[10px]">
                              Delisted
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {scaledShares.toFixed(4)} shares · Cost:{' '}
                          {costBasisFormatted} {pos.costBasisSymbol} ·{' '}
                          {mult.toFixed(4)}x
                        </p>
                        {isPhase2Installed &&
                          divPos &&
                          divPos.harvestableDividendRaw > BigInt(0) && (
                            <p className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                              Ready to harvest: {harvestableFormatted} shares
                            </p>
                          )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap sm:shrink-0">
                      {needsBaselineSync && (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={isSubmitting}
                          onClick={() => syncDividendBaseline(pos.stock)}
                        >
                          Sync Baseline
                        </Button>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={isSubmitting || pos.rawBalance === BigInt(0)}
                        onClick={() => withdrawStock(pos.stock, pos.rawBalance)}
                      >
                        Withdraw
                      </Button>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        )}

        {/* Strategy & Basket Configurator */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              <span>Set Up Your Vault</span>
            </CardTitle>
            <CardDescription className="text-xs sm:text-sm">
              Pick a goal, choose up to 5 stocks, and set how much of your fees
              to invest.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* Step 1: Strategy Mode */}
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Label className="text-sm font-medium">Vault Goal</Label>
                <InfoTip
                  label="About vault goals"
                  content="Choose whether to simply accumulate stocks for yourself, or automatically route verified stock dividends back into your token's locked backing."
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div
                  className={`relative rounded-lg border transition-colors ${
                    effectiveMode === StockStrategyMode.RETIREMENT_VAULT
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:bg-muted/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedMode(StockStrategyMode.RETIREMENT_VAULT)
                    }
                    className="w-full p-3 pr-9 text-left"
                  >
                    <span className="font-medium text-sm block">
                      Save Stocks
                    </span>
                    <p className="text-xs text-muted-foreground mt-1">
                      Build a stock portfolio you can withdraw anytime.
                    </p>
                  </button>
                  <div className="absolute top-2.5 right-2.5">
                    <InfoTip
                      label="About Save Stocks"
                      content="Accumulate tokenized stocks in your creator vault and withdraw your shares to your wallet anytime."
                    />
                  </div>
                </div>

                <div
                  className={`relative rounded-lg border transition-colors ${
                    effectiveMode === StockStrategyMode.DIVIDEND_BUYBACK
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:bg-muted/40'
                  } ${!isPhase2Installed ? 'opacity-60' : ''}`}
                >
                  <button
                    type="button"
                    disabled={!isPhase2Installed}
                    onClick={() =>
                      setSelectedMode(StockStrategyMode.DIVIDEND_BUYBACK)
                    }
                    className={`w-full p-3 pr-9 text-left ${
                      !isPhase2Installed ? 'cursor-not-allowed' : ''
                    }`}
                  >
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-medium text-sm">
                        Dividend Buyback
                      </span>
                      {!isPhase2Installed && (
                        <Badge variant="secondary" className="text-[10px]">
                          Coming soon
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Turn stock dividends into stronger backing for your token.
                    </p>
                  </button>
                  <div className="absolute top-2.5 right-2.5">
                    <InfoTip
                      label="About Dividend Buyback"
                      content={`Verified dividends from your stocks are converted into ${
                        hubAsset?.symbol ?? 'stablecoins'
                      } and added to your token's locked backing — strengthening its floor while keeping your stock shares intact.`}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Step 2: Selected Basket */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <Label className="text-sm font-medium">
                  Your Stocks ({basketDraft.length}/5)
                </Label>
                <Badge
                  variant={
                    totalWeightBps === 10_000 && hasAllPositiveWeights
                      ? 'default'
                      : 'destructive'
                  }
                  className="text-xs"
                >
                  Total: {formattedTotalWeight}
                </Badge>
              </div>

              {basketDraft.length > 0 &&
                (totalWeightBps !== 10_000 || !hasAllPositiveWeights) && (
                  <p className="text-xs text-destructive">
                    {!hasAllPositiveWeights
                      ? 'Every stock in your basket must have a weight above 0%.'
                      : weightDeltaBps > 0
                        ? `Add ${formattedWeightDelta} more so your basket totals 100%.`
                        : `Reduce by ${formattedWeightDelta} so your basket totals 100%.`}
                  </p>
                )}

              {basketDraft.length === 0 ? (
                <p className="text-xs sm:text-sm text-muted-foreground rounded-lg border border-dashed p-4 text-center">
                  Tap <strong>Add</strong> on any stock below to build your
                  basket.
                </p>
              ) : (
                <div className="space-y-2">
                  {basketDraft.map((item) => (
                    <div
                      key={item.address}
                      className="flex items-center justify-between gap-2.5 rounded-lg border p-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <StockAvatar
                          iconUrl={item.iconUrl}
                          symbol={item.symbol}
                          name={item.name}
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-sm leading-tight">
                            {item.symbol}
                          </p>
                          <p className="text-xs text-muted-foreground truncate">
                            {item.name}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Input
                          type="number"
                          min={1}
                          max={100}
                          value={item.weightPct}
                          onChange={(e) =>
                            handleWeightChange(item.address, e.target.value)
                          }
                          className="w-16 h-8 text-right text-sm px-2"
                        />
                        <span className="text-xs text-muted-foreground">%</span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          aria-label={`Remove ${item.symbol}`}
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

            {/* Step 3: Simple Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="fee-to-stock-pct" className="text-sm">
                    Fee share to stocks (0–{maxAllowedFeePct}%)
                  </Label>
                  <InfoTip
                    label="About fee share"
                    content={`Percentage of your ${meToken.symbol} trading fees set aside to buy your chosen stocks.`}
                  />
                </div>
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

              <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Label htmlFor="allow-keeper" className="text-sm">
                      Auto-invest
                    </Label>
                    <InfoTip
                      label="About auto-invest"
                      content={
                        isFacetInstalled && !isHubAssetApprovedForKeeper
                          ? `Auto-invest isn't enabled for ${
                              hubAsset?.symbol ?? 'this token'
                            } yet. You can still convert fees manually.`
                          : 'Lets an automated keeper buy your stocks (and harvest dividends in Dividend Buyback mode) using live price-protection limits so you do not have to run trades yourself.'
                      }
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {isFacetInstalled && !isHubAssetApprovedForKeeper
                      ? `Not available for ${hubAsset?.symbol ?? 'this hub'}`
                      : 'Buy stocks automatically as fees come in.'}
                  </p>
                </div>
                <Switch
                  id="allow-keeper"
                  checked={effectiveAllowKeeper}
                  disabled={isFacetInstalled && !isHubAssetApprovedForKeeper}
                  onCheckedChange={setAllowKeeper}
                />
              </div>
            </div>

            {/* Collapsible Advanced Settings */}
            <div>
              <button
                type="button"
                aria-expanded={showAdvancedSettings}
                onClick={() => setShowAdvancedSettings((prev) => !prev)}
                className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>Advanced settings</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    showAdvancedSettings ? 'rotate-180' : ''
                  }`}
                />
              </button>
              {showAdvancedSettings && (
                <div className="pt-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <Label htmlFor="max-slippage-pct" className="text-xs">
                          Max price slippage (0.5–10%)
                        </Label>
                        <InfoTip
                          label="About max slippage"
                          content="Maximum price difference allowed against the Chainlink market price during auto-invest swaps."
                        />
                      </div>
                      <Input
                        id="max-slippage-pct"
                        type="number"
                        min={0.5}
                        max={10}
                        step={0.5}
                        value={maxSlippagePct}
                        onChange={(e) =>
                          setMaxSlippagePct(Number(e.target.value) || 1)
                        }
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <Label htmlFor="stock-beneficiary" className="text-xs">
                          Payout wallet
                        </Label>
                        <InfoTip
                          label="About payout wallet"
                          content="The non-US wallet that receives your stocks when you withdraw. Defaults to your connected creator wallet."
                        />
                      </div>
                      <Input
                        id="stock-beneficiary"
                        placeholder="0x... (your wallet)"
                        value={beneficiaryInput}
                        onChange={(e) => setBeneficiaryInput(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Primary Save / Disable Actions */}
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={handleSaveStrategy}
                disabled={!canSubmitStrategy}
                className="flex items-center gap-2"
              >
                {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {isFacetInstalled
                  ? 'Save Stock Strategy'
                  : 'Awaiting Base Upgrade'}
              </Button>
              {isFacetInstalled && config?.enabled && (
                <Button
                  variant="outline"
                  onClick={disableStrategy}
                  disabled={isSubmitting}
                >
                  Disable
                </Button>
              )}
            </div>

            {/* Stock Catalog */}
            <div className="border-t pt-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Label className="text-sm font-medium">Browse Stocks</Label>
                  <InfoTip
                    label="About stock catalog"
                    content="Live Coinbase Tokenized Stocks on Base. Only stocks marked Approved can be added to your vault."
                  />
                </div>
                <Input
                  placeholder="Search stocks (e.g. GOOGLc, TSLAc)"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full sm:w-64"
                />
              </div>

              {catalogLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading stocks...
                </div>
              ) : catalogError ? (
                <Alert variant="destructive">
                  <AlertDescription>{catalogError}</AlertDescription>
                </Alert>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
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
                        className="flex items-center justify-between gap-2.5 rounded-lg border p-2.5 text-sm"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <StockAvatar
                            iconUrl={stock.iconUrl}
                            symbol={stock.symbol}
                            name={stock.name}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <p className="font-semibold text-sm leading-tight">
                                {stock.symbol}
                              </p>
                              {isFacetInstalled && (
                                <Badge
                                  variant={
                                    isApprovedOnchain ? 'default' : 'outline'
                                  }
                                  className="text-[10px] px-1.5 py-0"
                                >
                                  {isApprovedOnchain ? 'Approved' : 'Soon'}
                                </Badge>
                              )}
                            </div>
                            <p className="text-xs text-muted-foreground line-clamp-2 break-words leading-snug">
                              {stock.name}
                            </p>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          className="shrink-0 h-8 px-2.5"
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
                              stock.name,
                              stock.iconUrl
                            )
                          }
                        >
                          {selected ? (
                            'Added'
                          ) : !isApprovedOnchain ? (
                            'Soon'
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

        {/* Collapsible Asset Recovery */}
        {isFacetInstalled && (
          <Card>
            <div className="flex items-center justify-between p-4 sm:p-5">
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  aria-expanded={showRecoverySection}
                  onClick={() => setShowRecoverySection((prev) => !prev)}
                  className="flex items-center gap-2 font-semibold text-sm text-left hover:underline"
                >
                  <span>Recover Unlisted Tokens</span>
                </button>
                <InfoTip
                  label="About token recovery"
                  content="Withdraw any stock or token held in your vault that isn't shown above. Only your token's owner wallet can withdraw."
                />
              </div>
              <button
                type="button"
                aria-label="Toggle token recovery"
                aria-expanded={showRecoverySection}
                onClick={() => setShowRecoverySection((prev) => !prev)}
                className="p-1 text-muted-foreground hover:text-foreground"
              >
                <ChevronDown
                  className={`h-4 w-4 shrink-0 transition-transform ${
                    showRecoverySection ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>

            {showRecoverySection && (
              <CardContent className="pt-0 space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Paste a token contract address to check for leftover stocks
                    or fees in your vault.
                  </p>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      placeholder="Paste token address (0x...)"
                      value={customAssetInput}
                      onChange={(e) =>
                        handleCustomAssetInputChange(e.target.value)
                      }
                    />
                    <Button
                      variant="outline"
                      className="shrink-0"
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
                        'Check Balance'
                      )}
                    </Button>
                  </div>

                  {/* Opt-in recipient override (defaults safely to configured payout wallet) */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Label
                          htmlFor="use-custom-recovery-recipient"
                          className="text-xs text-muted-foreground"
                        >
                          Send to a different wallet
                        </Label>
                        <InfoTip
                          label="About custom withdrawal wallet"
                          content="Optional escape hatch if your default payout wallet is blocked. Only your MeToken owner wallet can authorize withdrawals."
                        />
                      </div>
                      <Switch
                        id="use-custom-recovery-recipient"
                        checked={useCustomRecoveryRecipient}
                        onCheckedChange={(checked) => {
                          setUseCustomRecoveryRecipient(checked);
                          if (!checked) setRecoveryRecipientInput('');
                        }}
                      />
                    </div>

                    {useCustomRecoveryRecipient && (
                      <div className="space-y-1">
                        <Input
                          id="recovery-recipient"
                          placeholder="0x... recipient wallet address"
                          value={recoveryRecipientInput}
                          onChange={(e) =>
                            setRecoveryRecipientInput(e.target.value)
                          }
                        />
                        {!isRecoveryRecipientValid && (
                          <p className="text-xs text-destructive">
                            Enter a valid non-zero 0x wallet address.
                          </p>
                        )}
                      </div>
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
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-medium">
                            Stock: {customStockResult.stock.slice(0, 10)}...
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {Number(
                              formatUnits(
                                customStockResult.scaledBalance,
                                customStockResult.stockDecimals ?? 8
                              )
                            ).toFixed(4)}{' '}
                            shares · Cost:{' '}
                            {Number(
                              formatUnits(
                                customStockResult.costBasis,
                                customStockResult.costBasisDecimals
                              )
                            ).toFixed(2)}{' '}
                            {customStockResult.costBasisSymbol}
                          </p>
                          <p className="text-xs text-muted-foreground break-all">
                            Destination:{' '}
                            <span className="font-mono">
                              {effectiveRecoveryDestination ??
                                (useCustomRecoveryRecipient
                                  ? 'Enter a valid wallet above'
                                  : 'Unavailable — enable a custom wallet or refresh')}
                            </span>
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="shrink-0"
                          disabled={isSubmitting || !canSubmitRecoveryWithdrawal}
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
                        <div className="space-y-0.5 min-w-0">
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
                          <p className="text-xs text-muted-foreground truncate">
                            {customFeeResult.asset}
                          </p>
                          <p className="text-xs text-muted-foreground break-all">
                            Destination:{' '}
                            <span className="font-mono">
                              {effectiveRecoveryDestination ??
                                (useCustomRecoveryRecipient
                                  ? 'Enter a valid wallet above'
                                  : 'Unavailable — enable a custom wallet or refresh')}
                            </span>
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="shrink-0"
                          disabled={isSubmitting || !canSubmitRecoveryWithdrawal}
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
                        No vault balance or pending fees found for this address.
                      </p>
                    )}
              </CardContent>
            )}
          </Card>
        )}
      </div>
    </TooltipProvider>
  );
}
