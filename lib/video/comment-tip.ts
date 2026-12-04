import {
  encodeFunctionData,
  getAddress,
  isAddress,
  parseEventLogs,
  parseUnits,
  zeroAddress,
  type Address,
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

export function parseCommentTipAmount(value: string): bigint | null {
  // Validate precision before parseUnits, which can round excess digits.
  const decimal = value.trim().replace(",", ".");
  if (!/^\d{0,9}(?:\.\d{1,6})?$/.test(decimal) || !decimal) return null;
  const raw = parseUnits(decimal, usdc.decimals);
  return raw > 0n ? raw : null;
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
