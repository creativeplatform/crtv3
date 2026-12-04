import {
  encodeFunctionData,
  getAddress,
  isAddress,
  parseEventLogs,
  zeroAddress,
  type Address,
  type Hash,
  type TransactionReceipt,
} from "viem";
import { getUsdcTokenContract } from "@/lib/contracts/USDCToken";
import { appendBuilderCode } from "@/lib/utils/builder-code";

export const COMMENT_TIP_CHAIN_ID = 8453;
const usdc = getUsdcTokenContract("base");

export function getCommentTipRecipient(author: string, sender: string | null): Address | null {
  if (!sender || !isAddress(sender) || !isAddress(author)) return null;
  const recipient = getAddress(author);
  return recipient === zeroAddress || recipient === getAddress(sender) ? null : recipient;
}

export const COMMENT_TIP_MAX_CENTS = 5;
export type CommentTipCents = 1 | 2 | 3 | 4 | 5;

export type CommentTipStatus = "pending" | "confirmed";
export type CommentTipRecord = {
  comment_id: number;
  payer: Address;
  recipient: Address;
  cents: CommentTipCents;
  reservation_id: string;
  operation_id: string | null;
  tx_hash: Hash | null;
};

export function getCommentTipCents(durationMs: number): CommentTipCents {
  return Math.min(COMMENT_TIP_MAX_CENTS, Math.max(1, Math.floor(durationMs / 1000))) as CommentTipCents;
}

export function getCommentTipAmount(cents: CommentTipCents): bigint {
  return BigInt(cents) * 10_000n; // One cent in six-decimal USDC.
}

export function buildCommentTipTransfer(recipient: Address, amount: bigint) {
  return {
    target: usdc.address,
    data: appendBuilderCode(encodeFunctionData({
      abi: usdc.abi,
      functionName: "transfer",
      args: [recipient, amount],
    })),
    value: 0n,
  };
}

export function hasCommentTipTransfer(
  receipt: Pick<TransactionReceipt, "status" | "logs">,
  payer: Address,
  recipient: Address,
  amount: bigint,
): boolean {
  if (receipt.status !== "success") return false;
  // A successful bundle transaction alone does not prove our transfer succeeded.
  const logs = receipt.logs.filter((log) => log.address.toLowerCase() === usdc.address.toLowerCase());
  return parseEventLogs({ abi: usdc.abi, eventName: "Transfer", logs }).some(({ args }) =>
    args.from.toLowerCase() === payer.toLowerCase() &&
    args.to.toLowerCase() === recipient.toLowerCase() &&
    args.value === amount,
  );
}
