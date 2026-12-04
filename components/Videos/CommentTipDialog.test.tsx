// @vitest-environment jsdom
import React, { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CommentTipRecord } from "@/lib/video/comment-tip";
import { CommentTipDialog } from "./CommentTipDialog";
import { VideoComments } from "./VideoComments";

const wallet = vi.hoisted(() => ({
  account: { address: "0x1111111111111111111111111111111111111111" },
  chain: { id: 8453 },
  sendUserOperation: vi.fn(),
  waitForUserOperationTransaction: vi.fn(),
}));
const smartAccount = vi.hoisted(() => ({
  address: undefined as `0x${string}` | undefined,
}));
const payer = "0x1111111111111111111111111111111111111111";
const author = "0x2222222222222222222222222222222222222222";
const eoa = "0x3333333333333333333333333333333333333333";
const txHash = `0x${"11".repeat(32)}` as const;

vi.mock("@/lib/hooks/accountkit/useModularAccount", () => ({
  default: () => smartAccount,
}));
vi.mock("@/lib/hooks/video/useVideoComments", () => ({
  useVideoComments: () => ({
    comments: [{ id: 1, commenter_address: author, content: "A comment", created_at: "2026-01-01" }],
    commentCount: 1,
  }),
}));
vi.mock("@/components/heartbit/HeartBitProvider", () => ({
  HeartBitProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock("@/components/heartbit/CommentHeartBitButton", () => ({ CommentHeartBitButton: () => null }));
vi.mock("@/components/User/UserDisplay", () => ({
  UserDisplayCompact: () => null,
  UserNameDisplay: () => null,
}));
vi.mock("@/lib/wallet/react", () => ({
  useUser: () => ({ address: eoa }),
  useSmartAccountClient: () => ({ client: wallet, address: wallet.account.address }),
}));
const getAccessToken = vi.hoisted(() => async () => "test-session");
vi.mock("@privy-io/react-auth", () => ({
  usePrivy: () => ({ getAccessToken }),
}));
vi.mock("@/lib/auth/useWalletAuth", () => ({
  useWalletAuth: () => ({ getAuthHeaders: async () => ({ "X-Wallet-Address": payer }) }),
}));

describe("Comment tips", () => {
  let root: Root;
  let container: HTMLElement;
  let record: CommentTipRecord | null;
  let staleList: boolean;
  const onClose = vi.fn();
  const returnFocus = vi.fn();

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.clearAllMocks();
    wallet.chain.id = 8453;
    smartAccount.address = payer;
    wallet.sendUserOperation.mockResolvedValue({ hash: "batch-id" });
    wallet.waitForUserOperationTransaction.mockResolvedValue(txHash);
    record = null;
    staleList = false;
    vi.stubGlobal("fetch", vi.fn(async (_url: string, options?: RequestInit) => {
      const json = (body: unknown) => ({ ok: true, json: async () => body });
      if (!options?.body) {
        return json({ tips: record && !staleList
          ? [{ commentId: record.comment_id, status: record.tx_hash ? "confirmed" : "pending" }]
          : [] });
      }

      const body = JSON.parse(String(options.body));
      switch (body.action) {
        case "reserve":
          if (record) return json({ tip: record, reserved: false });
          record = {
            comment_id: body.commentId, payer, recipient: author, cents: body.cents,
            reservation_id: "reservation-id", operation_id: null, tx_hash: null,
          };
          return json({ tip: record, reserved: true });
        case "submitted":
          record = { ...record!, operation_id: body.operationId };
          break;
        case "confirm":
          record = { ...record!, tx_hash: body.txHash };
          break;
        case "release":
          record = null;
          break;
      }
      return json({ tip: record });
    }));
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  function DialogHarness({ isReply }: { isReply: boolean }) {
    const [tip, setTip] = useState<CommentTipRecord | null>(null);
    return (
      <CommentTipDialog
        commentId={1}
        author={author}
        initialPayer={payer}
        isReply={isReply}
        cents={3}
        tip={tip}
        onTipChange={setTip}
        onClose={onClose}
        returnFocus={returnFocus}
      />
    );
  }

  async function render(isReply = false) {
    await act(async () => root.render(<DialogHarness isReply={isReply} />));
  }

  async function submitTwice() {
    const form = document.querySelector('[role="dialog"] form')!;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
  }

  it("previews the author and amount without spending, then confirms just one transfer", async () => {
    await render(true);
    expect(document.body.textContent).toContain("Tip reply author");
    expect(document.body.textContent).toContain(author);
    expect(document.body.textContent).toContain("Send 0.03 USDC");
    expect(document.querySelector("input")).toBeNull();
    expect(wallet.sendUserOperation).not.toHaveBeenCalled();

    await submitTwice();
    expect(wallet.sendUserOperation).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("0.03 USDC sent.");
    expect(document.querySelector("a")?.href).toBe(`https://basescan.org/tx/${txHash}`);
  });

  it("does not send on the wrong chain or after the wallet changes", async () => {
    wallet.chain.id = 1;
    await render();
    await submitTwice();
    expect(wallet.sendUserOperation).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("Switch your wallet to Base");
    wallet.chain.id = 8453;
    wallet.account.address = eoa;
    try {
      await render();
      await submitTwice();
      expect(wallet.sendUserOperation).not.toHaveBeenCalled();
      expect(document.body.textContent).toContain("Your wallet changed");
    } finally {
      wallet.account.address = payer;
    }
  });

  function button(label: string) {
    const match = [...document.querySelectorAll("button")].find((item) => item.textContent === label);
    expect(match).toBeDefined();
    return match!;
  }

  it("waits for the smart account before offering a comment tip", async () => {
    smartAccount.address = undefined;
    await act(async () => root.render(<VideoComments videoAssetId={1} />));
    expect(document.body.textContent).not.toContain("1¢ Tip");

    smartAccount.address = payer;
    await act(async () => root.render(<VideoComments videoAssetId={1} />));
    await act(async () => button("1¢ Tip").click());
    expect(button("Send 0.01 USDC").disabled).toBe(false);
  });

  it("restores an uncertain tip after closing and reopening the dialog", async () => {
    wallet.waitForUserOperationTransaction.mockRejectedValueOnce(new Error("Timeout"));
    await act(async () => root.render(<VideoComments videoAssetId={1} />));
    await act(async () => button("1¢ Tip").click());
    await submitTwice();
    expect(document.body.textContent).toContain("The tip was submitted but isn’t confirmed yet");

    await act(async () => button("Close").click());
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => root.render(null));
    await act(async () => root.render(<VideoComments videoAssetId={1} />));
    await act(async () => button("Check tip status").click());
    expect(document.body.textContent).not.toContain("Send 0.01 USDC");
    await submitTwice();
    await act(async () => button("Check status").click());
    expect(wallet.sendUserOperation).toHaveBeenCalledTimes(1);
    expect(wallet.waitForUserOperationTransaction.mock.calls).toEqual([
      [{ hash: "batch-id" }], [{ hash: "batch-id" }],
    ]);
    expect(document.body.textContent).toContain("0.01 USDC sent.");

    await act(async () => button("Done").click());
    expect(document.body.textContent).toContain("✓ Tipped");
    expect(document.body.textContent).not.toContain("1¢ Tip");

    await act(async () => root.render(null));
    await act(async () => root.render(<VideoComments videoAssetId={1} />));
    expect(document.body.textContent).toContain("✓ Tipped");
    expect(document.body.textContent).not.toContain("1¢ Tip");

    // A stale tab can still open the dialog, but the reservation blocks a second send.
    staleList = true;
    await act(async () => root.render(null));
    await act(async () => root.render(<VideoComments videoAssetId={1} />));
    await act(async () => button("1¢ Tip").click());
    await submitTwice();
    expect(wallet.sendUserOperation).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).toContain("✓ Tipped");
  });
});
