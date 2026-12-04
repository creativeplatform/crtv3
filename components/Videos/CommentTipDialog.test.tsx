// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeAbiParameters, encodeEventTopics } from "viem";
import { getUsdcTokenContract } from "@/lib/contracts/USDCToken";
import { CommentTipDialog } from "./CommentTipDialog";

const wallet = vi.hoisted(() => ({
  account: { address: "0x1111111111111111111111111111111111111111" },
  chain: { id: 8453 },
  sendUserOperation: vi.fn(),
  waitForUserOperationTransaction: vi.fn(),
}));
const receipt = vi.hoisted(() => vi.fn());
vi.mock("@/lib/wallet/react", () => ({
  useSmartAccountClient: () => ({ client: wallet, address: wallet.account.address }),
}));
vi.mock("@/lib/viem", () => ({ publicClient: { getTransactionReceipt: receipt } }));

const author = "0x2222222222222222222222222222222222222222";
const txHash = "0x" + "11".repeat(32);

describe("CommentTipDialog", () => {
  let root: Root;
  let container: HTMLElement;
  const onClose = vi.fn();
  const returnFocus = vi.fn();

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    wallet.chain.id = 8453;
    wallet.sendUserOperation.mockResolvedValue({ hash: "batch-id" });
    wallet.waitForUserOperationTransaction.mockResolvedValue(txHash);
    const usdc = getUsdcTokenContract("base");
    receipt.mockResolvedValue({
      status: "success",
      logs: [{
        address: usdc.address,
        topics: encodeEventTopics({
          abi: usdc.abi, eventName: "Transfer", args: { from: wallet.account.address as `0x${string}`, to: author },
        }),
        data: encodeAbiParameters([{ type: "uint256" }], [1_250_000n]),
      }],
    });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.resetAllMocks();
  });

  async function render(isReply = false) {
    await act(async () => root.render(
      <CommentTipDialog author={author} initialPayer="0x1111111111111111111111111111111111111111" isReply={isReply} onClose={onClose} returnFocus={returnFocus} />,
    ));
  }

  async function enter(value: string) {
    const input = document.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }

  async function submitTwice() {
    const form = document.querySelector("form")!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  }

  it("previews the author and amount without spending, then confirms just one transfer", async () => {
    await render(true);
    await enter("1.25");
    expect(document.body.textContent).toContain("Tip reply author");
    expect(document.body.textContent).toContain(author);
    expect(document.body.textContent).toContain("Send 1.25 USDC");
    expect(wallet.sendUserOperation).not.toHaveBeenCalled();

    await submitTwice();
    expect(wallet.sendUserOperation).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("1.25 USDC sent.");
    expect(document.querySelector("a")?.href).toBe(`https://basescan.org/tx/${txHash}`);
  });

  it("does not send on the wrong chain or send a rounded amount", async () => {
    wallet.chain.id = 1;
    await render();
    await enter("1.25");
    await submitTwice();
    expect(wallet.sendUserOperation).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Switch your wallet to Base");
    wallet.chain.id = 8453;
    await render();
    await enter("1.2500001");
    await submitTwice();
    expect(wallet.sendUserOperation).not.toHaveBeenCalled();
  });

  it("checks an uncertain receipt without sending another payment", async () => {
    wallet.waitForUserOperationTransaction.mockRejectedValueOnce(new Error("Timeout"));
    await render();
    await enter("1.25");
    await submitTwice();
    expect(document.body.textContent).toContain("isn’t confirmed yet");
    const check = [...document.querySelectorAll("button")].find((button) => button.textContent === "Check status");
    expect(check).toBeDefined();
    await act(async () => check!.click());
    expect(wallet.sendUserOperation).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("1.25 USDC sent.");
  });
});
