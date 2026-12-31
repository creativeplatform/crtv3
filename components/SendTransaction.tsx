/**
 * @file SendTransaction.tsx
 * @description Enhanced send component supporting ETH, USDC, and DAI transfers
 * 
 * This component enables users to send tokens with their modular smart account using AccountKit.
 * It supports ETH transfers and ERC-20 tokens (USDC, DAI) with proper encoding.
 * 
 * Key features:
 * - Send ETH, USDC, or DAI to any address
 * - Token selection dropdown
 * - Balance display for each token
 * - Automatic calldata encoding for ERC-20 transfers
 * - Uses ERC-4337 User Operations for transaction processing
 * - Full transaction status tracking and error handling
 * 
 * Usage:
 * ```tsx
 * <SendTransaction />
 * ```
 * 
 * @dev Uses encodeFunctionData for ERC-20 transfers
 * @dev Validates recipient address and transaction parameters before submission
 * @dev Provides real-time user feedback through toast notifications
 * @dev Requires a connected wallet to function
 */

"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { useChain, useSmartAccountClient } from "@/lib/wallet/react";
import { UsdcShortfall } from "@/components/wallet/funding/UsdcShortfall";
import { base } from "viem/chains";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Loader2, Send, CheckCircle, XCircle, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { type Address, type Hex, encodeFunctionData, parseAbi, parseUnits, formatUnits } from "viem";
import { USDC_TOKEN_ADDRESSES, USDC_TOKEN_DECIMALS } from "@/lib/contracts/USDCToken";
import { DAI_TOKEN_ADDRESSES, DAI_TOKEN_DECIMALS } from "@/lib/contracts/DAIToken";
import { logger } from '@/lib/utils/logger';
import { appendBuilderCode } from "@/lib/utils/builder-code";
import {
  formatSendError,
  getMaxEthSendAmount,
  validateSendBalance,
  normalizeRecipientAddress,
} from "@/lib/utils/sendHelpers";
import { getEthBalance, getErc20Balance } from "@/lib/viem";


// Token configuration
type TokenSymbol = 'ETH' | 'USDC' | 'DAI';

const TOKEN_INFO = {
  ETH: { 
    decimals: 18, 
    symbol: "ETH",
    address: null, // Native token
  },
  USDC: { 
    decimals: USDC_TOKEN_DECIMALS, 
    symbol: "USDC",
    address: USDC_TOKEN_ADDRESSES.base,
  },
  DAI: { 
    decimals: DAI_TOKEN_DECIMALS, 
    symbol: "DAI",
    address: DAI_TOKEN_ADDRESSES.base,
  },
} as const;

/**
 * Component for sending tokens using Account Kit smart account
 */
export default function SendTransaction() {
  const [selectedToken, setSelectedToken] = useState<TokenSymbol>('ETH');
  const [recipient, setRecipient] = useState<string>("");
  const [amount, setAmount] = useState<string>("");
  const [transactionHash, setTransactionHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isSendingUserOperation, setIsSendingUserOperation] = useState<boolean>(false);
  
  const [balances, setBalances] = useState<Record<TokenSymbol, string>>({
    ETH: '0',
    USDC: '0',
    DAI: '0',
  });

  const { address, client } = useSmartAccountClient({});
  const { chain } = useChain();
  const requestId = useRef(0);
  const [balanceAccount, setBalanceAccount] = useState<string | null>(null);
  const [balanceFailed, setBalanceFailed] = useState(false);
  const hasBalance = Boolean(address && balanceAccount === address);
  const checkingBalance = !hasBalance && !balanceFailed;

  // Fetch token balances
  const fetchBalances = useCallback(async () => {
    const request = ++requestId.current;
    setBalanceAccount(null);
    setBalanceFailed(false);
    if (!address || !client) return;

    try {
      logger.debug('Fetching balances for address:', address);
      
      // Get ETH balance via public client (smart-account client is write-only)
      const ethBalance = await getEthBalance(address as Address);
      
      // Get USDC balance
      const usdcBalance = await getErc20Balance({
        token: USDC_TOKEN_ADDRESSES.base as Address,
        owner: address as Address,
      });
      
      // Get DAI balance
      const daiBalance = await getErc20Balance({
        token: DAI_TOKEN_ADDRESSES.base as Address,
        owner: address as Address,
      });

      const newBalances: Record<TokenSymbol, string> = {
        ETH: formatUnits(ethBalance, 18),
        USDC: formatUnits(usdcBalance, USDC_TOKEN_DECIMALS),
        DAI: formatUnits(daiBalance, DAI_TOKEN_DECIMALS),
      };

      // Discard a slow response for a previous account or refresh.
      if (request !== requestId.current) return;
      logger.debug('Fetched balances:', newBalances);
      setBalances(newBalances);
      setBalanceAccount(address);
      
    } catch (error) {
      if (request !== requestId.current) return;
      setBalanceFailed(true);
      logger.error('Error fetching balances:', error);
    }
  }, [address, client]);

  // Fetch balances on mount and when address changes
  useEffect(() => {
    fetchBalances();
    return () => { requestId.current++; };
  }, [address, client, fetchBalances]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setTransactionHash(null);

    if (!recipient) {
      const errorMsg = "Please enter a recipient address";
      toast.error(errorMsg);
      setError(errorMsg);
      return;
    }

    const normalizedRecipient = normalizeRecipientAddress(recipient);
    if (!normalizedRecipient) {
      const errorMsg = "Please enter a valid Ethereum recipient address (0x...)";
      toast.error(errorMsg);
      setError(errorMsg);
      return;
    }

    if (!amount || parseFloat(amount) <= 0) {
      const errorMsg = "Please enter a valid amount";
      toast.error(errorMsg);
      setError(errorMsg);
      return;
    }

    // Check balance (ETH reserves gas buffer)
    const balanceError = validateSendBalance(selectedToken, amount, balances[selectedToken]);
    if (balanceError) {
      toast.error(balanceError);
      setError(balanceError);
      return;
    }

    setIsSendingUserOperation(true);
    try {
      const tokenInfo = TOKEN_INFO[selectedToken];
      
      let operation;
      
      if (selectedToken === 'ETH') {
        // Send native ETH
        const valueInWei = parseUnits(amount, tokenInfo.decimals);

        operation = await client!.sendUserOperation({
          uo: {
            target: normalizedRecipient,
            data: appendBuilderCode("0x" as Hex),
            value: valueInWei,
          },
        });
      } else {
        // Send ERC-20 token (USDC or DAI)
        const tokenAmount = parseUnits(amount, tokenInfo.decimals);
        
        // Encode the transfer calldata
        const transferCalldata = encodeFunctionData({
          abi: parseAbi(["function transfer(address,uint256) returns (bool)"]),
          functionName: "transfer",
          args: [normalizedRecipient, tokenAmount],
        });

        logger.debug('Sending ERC-20 transfer:', {
          token: selectedToken,
          tokenAddress: tokenInfo.address,
          recipient,
          amount: tokenAmount.toString(),
        });

        operation = await client!.sendUserOperation({
          uo: {
            target: tokenInfo.address as Address,
            data: appendBuilderCode(transferCalldata as Hex),
            value: BigInt(0), // No native value for ERC-20 transfers
          },
        });
      }

      // Wait for transaction to be mined
      const txHash = await client!.waitForUserOperationTransaction({
        hash: operation.hash,
      });

      // Success handling
      toast.success("Transaction sent successfully!");
      logger.debug("Transaction hash:", txHash);
      setTransactionHash(txHash);
      setRecipient("");
      setAmount("");
      // Refresh balances
      fetchBalances();
    } catch (error) {
      logger.error("Error preparing transaction:", error);
      const errorMsg = formatSendError(error);
      toast.error(errorMsg);
      setError(errorMsg);
    } finally {
      setIsSendingUserOperation(false);
    }
  };

  const handleMaxAmount = () => {
    const balance = balances[selectedToken];
    if (parseFloat(balance) > 0) {
      if (selectedToken === 'ETH') {
        setAmount(getMaxEthSendAmount(balance));
      } else {
        setAmount(balance);
      }
    }
  };

  if (!address || !client) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Send className="h-5 w-5" />
            Send Tokens
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Connecting wallet...
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Send className="h-5 w-5" />
          Send Tokens
        </CardTitle>
        <CardDescription>
          Send ETH, USDC, or DAI to any wallet address
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && !transactionHash && (
          <Alert variant="destructive">
            <XCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        {transactionHash && (
          <Alert className="bg-green-50 border-green-200 dark:bg-green-900/20 dark:border-green-800">
            <CheckCircle className="h-4 w-4 text-green-600 dark:text-green-400" />
            <AlertDescription className="flex items-center gap-2">
              <span className="text-green-800 dark:text-green-200">Transfer completed successfully!</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.open(`https://basescan.org/tx/${transactionHash}`, '_blank')}
              >
                <ExternalLink className="h-3 w-3 mr-1" />
                View on BaseScan
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {/* Smart Account Address */}
        <div className="p-3 bg-muted rounded-lg">
          <p className="text-xs text-muted-foreground mb-1">From Account</p>
          <p className="text-sm font-mono break-all">{address}</p>
        </div>

        {/* Token Selection */}
        <div className="space-y-2">
          <Label htmlFor="token">Token</Label>
          <Select value={selectedToken} onValueChange={(value) => setSelectedToken(value as TokenSymbol)}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ETH">ETH</SelectItem>
              <SelectItem value="USDC">USDC</SelectItem>
              <SelectItem value="DAI">DAI</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
            <span aria-live="polite">
              {hasBalance
                ? `Balance: ${parseFloat(balances[selectedToken]).toFixed(6)} ${selectedToken}`
                : balanceFailed ? 'Balance unavailable' : 'Checking balance…'}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-5 px-2 text-xs"
              disabled={isSendingUserOperation || checkingBalance}
              onClick={() => {
                if (error && error === validateSendBalance(selectedToken, amount, balances[selectedToken])) {
                  setError(null);
                }
                fetchBalances();
              }}
            >
              Refresh balance
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleMaxAmount}
              className="h-5 px-2 text-xs"
              disabled={isSendingUserOperation || !hasBalance}
            >
              MAX
            </Button>
          </div>
        </div>

        {/* Recipient Address */}
        <div className="space-y-2">
          <Label htmlFor="recipient">Recipient Address</Label>
          <Input
            id="recipient"
            placeholder="0x..."
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            disabled={isSendingUserOperation}
          />
        </div>

        {/* Amount */}
        <div className="space-y-2">
          <Label htmlFor="amount">Amount ({selectedToken})</Label>
          <Input
            id="amount"
            type="number"
            step="any"
            min="0"
            placeholder="0.0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            disabled={isSendingUserOperation}
          />
        </div>

        {selectedToken === 'USDC' && chain.id === base.id && hasBalance &&
          !isSendingUserOperation && !transactionHash && (
            <UsdcShortfall amount={amount} balance={balances.USDC} />
          )}

        {/* Send Button */}
        <Button
          onClick={handleSend}
          className="w-full"
          disabled={isSendingUserOperation || !hasBalance || !recipient || !amount}
        >
          {isSendingUserOperation ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Sending {selectedToken}...
            </>
          ) : (
            <>
              <Send className="mr-2 h-4 w-4" />
              Send {selectedToken}
            </>
          )}
        </Button>

        {/* Info */}
        <div className="text-xs text-muted-foreground space-y-1">
          <p>• Supported tokens on Base: ETH, USDC, DAI</p>
          <p>• Transactions are powered by Alchemy Smart Wallets</p>
          {selectedToken === 'ETH' && (
            <p>• A small amount of ETH will be reserved for gas fees</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
