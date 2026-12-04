"use client";

import React, { useRef, useState, type FormEvent } from "react";
import { formatUnits, getAddress, type Address, type Hash } from "viem";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { USDC_TOKEN_DECIMALS } from "@/lib/contracts/USDCToken";
import { publicClient } from "@/lib/viem";
import { useSmartAccountClient } from "@/lib/wallet/react";
import type { CompatSmartAccountClient } from "@/lib/wallet/smart-wallet-client";
import {
  buildCommentTipTransfer, COMMENT_TIP_CHAIN_ID, getCommentTipRecipient,
  hasCommentTipTransfer, getCommentTipAmount, type CommentTipCents,
} from "@/lib/video/comment-tip";

export type SubmittedTip = {
  wallet: CompatSmartAccountClient;
  id: string;
  payer: Address;
  recipient: Address;
  amount: bigint;
};

export function CommentTipDialog({
  author, initialPayer, isReply, cents, submitted, onSubmittedChange, onClose, returnFocus,
}: {
  author: Address;
  initialPayer: Address;
  isReply: boolean;
  cents: CommentTipCents;
  submitted: SubmittedTip | null;
  onSubmittedChange: (tip: SubmittedTip | null) => void;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { client, address } = useSmartAccountClient();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [confirmed, setConfirmed] = useState<{ hash: Hash; amount: bigint } | null>(null);
  const [message, setMessage] = useState("");
  const inFlight = useRef(false);
  const amount = getCommentTipAmount(cents);
  const locked = attempted || submitted !== null;
  const displayAmount = formatUnits(confirmed?.amount ?? submitted?.amount ?? amount, USDC_TOKEN_DECIMALS);
  const statusMessage = message || (submitted && !busy
    ? `The ${displayAmount} USDC tip was submitted but isn’t confirmed yet. Check its status before sending another.`
    : "");
  const recipient = getCommentTipRecipient(author, address ?? null);
  const onBase = client?.chain?.id === COMMENT_TIP_CHAIN_ID;
  const samePayer = address?.toLowerCase() === initialPayer.toLowerCase() &&
    client?.account.address.toLowerCase() === initialPayer.toLowerCase();

  async function confirm(tip: SubmittedTip) {
    try {
      const hash = await tip.wallet.waitForUserOperationTransaction({ hash: tip.id });
      const receipt = await publicClient.getTransactionReceipt({ hash });
      if (!hasCommentTipTransfer(receipt, tip.payer, tip.recipient, tip.amount)) {
        onSubmittedChange(null);
        setMessage("The transaction did not confirm this tip. Check your wallet before trying again.");
        return;
      }
      setConfirmed({ hash, amount: tip.amount });
      onSubmittedChange(null);
    } catch (error) {
      // Keep the operation available when the check is inconclusive.
      if (!(error instanceof Error) || error.message !== "Transaction reverted") return;
      onSubmittedChange(null);
      setMessage("The transaction was reverted. No tip was sent.");
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || locked || !client || !onBase || !samePayer || !address || !recipient) return;
    const payer = getAddress(address);
    inFlight.current = true;
    setBusy(true);
    setAttempted(true);
    setMessage("");
    try {
      // If the request fails ambiguously, never auto-resubmit a payment.
      const operation = await client.sendUserOperation({ uo: buildCommentTipTransfer(recipient, amount) });
      const tip = { wallet: client, id: operation.hash, payer, recipient, amount };
      onSubmittedChange(tip);
      await confirm(tip);
    } catch {
      setMessage("The wallet didn’t confirm submission. Check wallet activity before trying again.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function checkStatus() {
    if (!submitted || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setAttempted(true);
    setMessage("");
    try {
      await confirm(submitted);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !inFlight.current) onClose(); }}>
      <DialogContent
        className="max-h-[calc(100dvh_-_1rem)] w-[calc(100%_-_1rem)] max-w-sm overflow-y-auto"
        onOpenAutoFocus={(event) => { event.preventDefault(); titleRef.current?.focus(); }}
        onCloseAutoFocus={(event) => { event.preventDefault(); returnFocus(); }}
      >
        <DialogHeader className="pr-7 text-left">
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">{isReply ? "Tip reply author" : "Tip commenter"}</DialogTitle>
          <DialogDescription>Send USDC directly to this wallet on Base. Network fees may apply.</DialogDescription>
        </DialogHeader>
        <p className="break-all rounded-md bg-muted p-2 font-mono text-xs" aria-label="Recipient wallet">{author}</p>
        {confirmed ? (
          <>
            <p role="status">{displayAmount} USDC sent.</p>
            <a
              className="text-sm underline"
              href={`https://basescan.org/tx/${confirmed.hash}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              View transaction
            </a>
            <DialogFooter><Button type="button" onClick={onClose}>Done</Button></DialogFooter>
          </>
        ) : (
          <form className="min-w-0 space-y-3" onSubmit={send}>
            {!locked && (!client || !address || !samePayer || !onBase || !recipient) && (
              <p className="text-xs text-muted-foreground">
                {!client || !address ? "Connect your wallet to tip."
                  : !samePayer ? "Your wallet changed. Reopen the tip to continue."
                  : !onBase ? "Switch your wallet to Base to tip."
                  : "This wallet can’t send a tip to the selected recipient."}
              </p>
            )}
            {statusMessage && <p className="text-sm text-muted-foreground" role="status">{statusMessage}</p>}
            <DialogFooter className="gap-2 sm:space-x-0">
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
                {locked ? "Close" : "Cancel"}
              </Button>
              {!locked || busy || submitted ? (
                submitted && !busy
                  ? <Button type="button" onClick={checkStatus}>Check status</Button>
                  : <Button
                      type="submit"
                      disabled={locked || !recipient || !onBase || !samePayer}
                    >
                      {busy ? (submitted ? "Checking tip…" : "Sending tip…") : `Send ${displayAmount} USDC`}
                    </Button>
              ) : null}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
