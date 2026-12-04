"use client";

import { usePrivy } from "@privy-io/react-auth";
import React, { useRef, useState, type FormEvent } from "react";
import { BaseError, UserRejectedRequestError, formatUnits, type Address } from "viem";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { useWalletAuth, type AuthHeaders } from "@/lib/auth/useWalletAuth";
import { USDC_TOKEN_DECIMALS } from "@/lib/contracts/USDCToken";
import { useSmartAccountClient } from "@/lib/wallet/react";
import {
  buildCommentTipTransfer, COMMENT_TIP_CHAIN_ID, getCommentTipRecipient, getCommentTipAmount,
  type CommentTipCents, type CommentTipRecord, type CommentTipStatus,
} from "@/lib/video/comment-tip";

type TipResult = {
  tip: CommentTipRecord | null;
  reserved?: boolean;
  invalid?: boolean;
  error?: string;
};

export function CommentTipDialog({
  commentId, author, initialPayer, isReply, cents, status, tip, onTipChange, onClose, returnFocus,
}: {
  commentId: number;
  author: Address;
  initialPayer: Address;
  isReply: boolean;
  cents: CommentTipCents;
  status?: CommentTipStatus;
  tip: CommentTipRecord | null;
  onTipChange: (tip: CommentTipRecord | null) => void;
  onClose: () => void;
  returnFocus: () => void;
}) {
  const { client, address } = useSmartAccountClient();
  const { getAccessToken } = usePrivy();
  const { getAuthHeaders } = useWalletAuth();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const inFlight = useRef(false);
  const [activity, setActivity] = useState<"send" | "check" | null>(null);
  const busy = activity !== null;
  const [message, setMessage] = useState("");
  const recipient = getCommentTipRecipient(author, address ?? null);
  const onBase = client?.chain?.id === COMMENT_TIP_CHAIN_ID;
  const payer = initialPayer.toLowerCase();
  const samePayer = address?.toLowerCase() === payer && client?.account.address.toLowerCase() === payer;
  const activeWallet = useRef({ address, client, onBase });
  activeWallet.current = { address, client, onBase };
  const displayAmount = formatUnits(getCommentTipAmount(tip?.cents ?? cents), USDC_TOKEN_DECIMALS);
  const locked = status !== undefined || tip !== null;
  const confirmed = status === "confirmed" || !!tip?.tx_hash;

  async function requestTip(headers: AuthHeaders, action: string, fields = {}): Promise<TipResult> {
    if (headers["X-Wallet-Address"].toLowerCase() !== payer) {
      throw new Error("Your wallet changed. Reopen the tip to continue.");
    }
    const token = await getAccessToken();
    if (!token) throw new Error("Sign in to tip.");
    const response = await fetch("/api/video-comments/tips", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action, commentId, ...fields }),
    });
    const result: TipResult = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Tip status is temporarily unavailable.");
    return result;
  }

  async function confirm(headers: AuthHeaders, submitted: CommentTipRecord) {
    if (!client || !submitted.operation_id) return;
    let hash;
    try {
      hash = await client.waitForUserOperationTransaction({ hash: submitted.operation_id });
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "Transaction reverted") {
        setMessage("The tip was submitted but isn’t confirmed yet. Check its status again.");
        return;
      }
      const result = await requestTip(headers, "release", { reservationId: submitted.reservation_id });
      onTipChange(result.tip);
      if (!result.tip) setMessage("The transaction was reverted. No tip was sent.");
      return;
    }

    const result = await requestTip(headers, "confirm", { reservationId: submitted.reservation_id, txHash: hash });
    onTipChange(result.tip);
    if (result.invalid && !result.tip) {
      setMessage("The transaction did not confirm this tip. Check your wallet before trying again.");
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || locked || !client || !onBase || !samePayer || !recipient) return;
    inFlight.current = true;
    setActivity("send");
    setMessage("");
    try {
      const headers = await getAuthHeaders();
      const { tip: reservation, reserved } = await requestTip(headers, "reserve", { cents });
      onTipChange(reservation);
      if (!reserved || !reservation) return;

      const latest = activeWallet.current;
      if (latest.address?.toLowerCase() !== payer || latest.client !== client || !latest.onBase ||
        reservation.recipient.toLowerCase() !== recipient.toLowerCase()) {
        const result = await requestTip(headers, "release", { reservationId: reservation.reservation_id });
        onTipChange(result.tip);
        setMessage("Your wallet or the recipient changed. Reopen the tip to continue.");
        return;
      }

      let operation;
      try {
        operation = await client.sendUserOperation({
          uo: buildCommentTipTransfer(reservation.recipient, getCommentTipAmount(reservation.cents)),
        });
      } catch (error) {
        const userRejected = error instanceof UserRejectedRequestError ||
          (error instanceof BaseError && error.walk((cause) => cause instanceof UserRejectedRequestError) instanceof UserRejectedRequestError);
        if (userRejected) {
          const result = await requestTip(headers, "release", { reservationId: reservation.reservation_id });
          onTipChange(result.tip);
        }
        setMessage(userRejected ? "The wallet declined the tip." : "The wallet didn’t confirm submission. Check wallet activity before trying again.");
        return;
      }
      const submitted = { ...reservation, operation_id: operation.hash };
      onTipChange(submitted);
      await requestTip(headers, "submitted", {
        reservationId: submitted.reservation_id, operationId: operation.hash,
      });
      await confirm(headers, submitted);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Tip status is temporarily unavailable.");
    } finally {
      inFlight.current = false;
      setActivity(null);
    }
  }

  async function checkStatus() {
    if (inFlight.current || !samePayer || !onBase) return;
    inFlight.current = true;
    setActivity("check");
    setMessage("");
    try {
      const headers = await getAuthHeaders();
      const { tip: savedTip } = await requestTip(headers, "status");
      if (!savedTip || savedTip.tx_hash) {
        onTipChange(savedTip);
        return;
      }

      const operationId = savedTip.operation_id ??
        (tip?.reservation_id === savedTip.reservation_id ? tip.operation_id : null);
      if (!operationId) {
        setMessage("This tip is awaiting wallet confirmation. Check your wallet activity for this payment.");
        return;
      }
      if (!savedTip.operation_id) {
        await requestTip(headers, "submitted", { reservationId: savedTip.reservation_id, operationId });
      }
      const submitted = { ...savedTip, operation_id: operationId };
      onTipChange(submitted);
      await confirm(headers, submitted);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Tip status is temporarily unavailable.");
    } finally {
      inFlight.current = false;
      setActivity(null);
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
            <p role="status">{tip ? `${displayAmount} USDC sent.` : "You already tipped this comment."}</p>
            {tip?.tx_hash && (
              <a className="text-sm underline" href={`https://basescan.org/tx/${tip.tx_hash}`} target="_blank" rel="noopener noreferrer">
                View transaction
              </a>
            )}
            <DialogFooter><Button type="button" onClick={onClose} disabled={busy}>Done</Button></DialogFooter>
          </>
        ) : (
          <form className="min-w-0 space-y-3" onSubmit={send}>
            {(!client || !samePayer || !onBase || !recipient) && (
              <p className="text-xs text-muted-foreground">
                {!client || !address ? "Connect your wallet to tip."
                  : !samePayer ? "Your wallet changed. Reopen the tip to continue."
                  : !onBase ? "Switch your wallet to Base to tip."
                  : "This wallet can’t send a tip to the selected recipient."}
              </p>
            )}
            {message && <p className="text-sm text-muted-foreground" role="status">{message}</p>}
            <DialogFooter className="gap-2 sm:space-x-0">
              <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
                {locked ? "Close" : "Cancel"}
              </Button>
              {locked ? (
                <Button type="button" disabled={busy || !samePayer || !onBase} onClick={checkStatus}>
                  {activity === "send" && !tip?.operation_id ? "Waiting for wallet…" : busy ? "Checking tip…" : "Check status"}
                </Button>
              ) : (
                <Button type="submit" disabled={busy || !recipient || !onBase || !samePayer}>
                  {busy ? "Preparing tip…" : `Send ${displayAmount} USDC`}
                </Button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
