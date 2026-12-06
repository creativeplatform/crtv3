"use client";

import { MembershipVerifiedBadge } from "@/components/User/MembershipVerifiedBadge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { TokenPriceChart } from './TokenPriceChart';
import { MarketToken } from '@/app/api/market/tokens/route';

interface TokenChartDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  token: MarketToken | null;
}

export function TokenChartDialog({
  open,
  onOpenChange,
  token,
}: TokenChartDialogProps) {
  if (!token) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 pr-8 leading-snug sm:justify-start">
            <span className="inline-flex max-w-full items-center gap-1.5">
              <span className="min-w-0 break-words">{token.symbol}</span>
              <MembershipVerifiedBadge address={token.owner_address} size="md" />
            </span>{" "}
            <span>Price Chart</span>
          </DialogTitle>
          <DialogDescription>
            Historical price data for {token.name}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4">
          <TokenPriceChart
            tokenAddress={token.address}
            tokenSymbol={token.symbol}
            spotPrice={token.price > 0 ? token.price : null}
            height={400}
            showControls={true}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}

