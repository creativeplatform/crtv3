import { describe, expect, it } from "vitest";
import {
  decodeFunctionData, encodeAbiParameters, encodeEventTopics, zeroAddress, type TransactionReceipt,
} from "viem";
import { getUsdcTokenContract } from "@/lib/contracts/USDCToken";
import {
  buildCommentTipTransfer, getCommentTipRecipient, hasCommentTipTransfer, parseCommentTipAmount,
} from "./comment-tip";

const sender = "0x1111111111111111111111111111111111111111";
const author = "0x2222222222222222222222222222222222222222";
const other = "0x3333333333333333333333333333333333333333";
const usdc = getUsdcTokenContract("base");

describe("comment tips", () => {
  it("accepts an exact USDC amount and rejects amounts that would be rounded or signed", () => {
    expect(parseCommentTipAmount("1.23")).toBe(1_230_000n);
    expect(parseCommentTipAmount(",000001")).toBe(1n);
    for (const value of ["", ".", "0", "0.0000009", "1.0000009", "-1", "1e2", "1,000.00"]) {
      expect(parseCommentTipAmount(value)).toBeNull();
    }
  });

  it("only offers a tip to a different, valid nonzero wallet", () => {
    expect(getCommentTipRecipient(author, sender)).toBe(author);
    expect(getCommentTipRecipient(author, null)).toBeNull();
    expect(getCommentTipRecipient(sender, sender)).toBeNull();
    expect(getCommentTipRecipient(zeroAddress, sender)).toBeNull();
    expect(getCommentTipRecipient("invalid", sender)).toBeNull();
  });

  it("uses Base USDC with the exact author and amount, and transfers no native currency", () => {
    const call = buildCommentTipTransfer(author, 1_230_000n);
    expect(call.target).toBe(usdc.address);
    expect(call.value).toBe(0n);
    expect(decodeFunctionData({ abi: usdc.abi, data: call.data })).toEqual({
      functionName: "transfer",
      args: [author, 1_230_000n],
    });
  });

  it("verifies the exact token, payer, author, and amount in a successful receipt", () => {
    const log = {
      address: usdc.address,
      topics: encodeEventTopics({ abi: usdc.abi, eventName: "Transfer", args: { from: sender, to: author } }),
      data: encodeAbiParameters([{ type: "uint256" }], [1_230_000n]),
    } as TransactionReceipt["logs"][number];
    const receipt = { status: "success", logs: [log] } as const;
    const check = { ...receipt, logs: [...receipt.logs] };
    expect(hasCommentTipTransfer(check, sender, author, 1_230_000n)).toBe(true);
    expect(hasCommentTipTransfer(check, sender, other, 1_230_000n)).toBe(false);
    expect(hasCommentTipTransfer(check, other, author, 1_230_000n)).toBe(false);
    expect(hasCommentTipTransfer(check, sender, author, 2n)).toBe(false);
    expect(hasCommentTipTransfer({ ...check, status: "reverted" }, sender, author, 1_230_000n)).toBe(false);
    expect(hasCommentTipTransfer({
      ...check, logs: [{ ...log, address: other }],
    }, sender, author, 1_230_000n)).toBe(false);
  });
});
