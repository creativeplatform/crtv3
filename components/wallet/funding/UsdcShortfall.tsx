import React from "react";
import { formatUnits, parseUnits } from "viem";
import { USDC_TOKEN_DECIMALS } from "@/lib/contracts/USDCToken";

interface UsdcShortfallProps {
  amount: string;
  balance: string;
}

export function UsdcShortfall({ amount, balance }: UsdcShortfallProps) {
  // Avoid floating point rounding and never suggest funding an incomplete input.
  if (!/^\d{1,72}(?:\.\d{1,6})?$/.test(amount)) return null;
  const missing = parseUnits(amount, USDC_TOKEN_DECIMALS) - parseUnits(balance, USDC_TOKEN_DECIMALS);
  if (missing <= 0n) return null;

  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p role="status">You need {formatUnits(missing, USDC_TOKEN_DECIMALS)} more USDC on Base.</p>
      <p className="text-xs text-muted-foreground">
        Reduce the amount or add native USDC to your From Account, then refresh the balance.
      </p>
      <details>
        <summary className="cursor-pointer font-medium">Funding options on Bitpont</summary>
        <p className="my-2 text-xs text-muted-foreground">
          Bitpont is a separate service and may charge fees. Check the minimum received and
          verify that the destination matches your own From Account on Base.
          These links omit both wallet addresses and the amount.
        </p>
        <div className="flex flex-col items-start gap-2">
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace">
            Swap ETH for USDC on Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket">
            Bridge USDC from Solana to Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket">
            Bridge Binance-Peg USDC from BNB Smart Chain to Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/evm-56/usdt/base/usdc/#bridgeTicket">
            Bridge Binance-Peg USDT from BNB Smart Chain to Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/evm-56/bnb/base/usdc/#bridgeTicket">
            Bridge BNB from BNB Smart Chain to Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket">
            Bridge USDC from Arbitrum to Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket">
            Bridge USDC from Ethereum to Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#bridgeTicket">
            Bridge USDC from Polygon to Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#bridgeTicket">
            Bridge USDC from Optimism to Base ↗
          </a>
          <a className="underline" target="_blank" rel="noopener noreferrer"
            href="https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#bridgeTicket">
            Bridge USDC from Avalanche to Base ↗
          </a>
        </div>
      </details>
    </div>
  );
}
