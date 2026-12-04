"use client";

import { useRef, useState } from "react";
import { Heart, HeartOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useHeartBit } from "./HeartBitProvider";

type CommentHeartBitButtonProps = {
  videoAssetId: number;
  commentId: number;
  account: string | null;
  liked: boolean;
  count: number;
  isReply?: boolean;
  onToggle: () => Promise<void>;
};

export function CommentHeartBitButton({
  videoAssetId,
  commentId,
  account,
  liked,
  count,
  isReply = false,
  onToggle,
}: CommentHeartBitButtonProps) {
  const { mintHeartBit } = useHeartBit();
  const inFlight = useRef(false);
  const acceptedMint = useRef<string | null>(null);
  const [pending, setPending] = useState(false);
  const hash = `crtv:video:${videoAssetId}:comment:${commentId}`;
  const label = !account
    ? "Connect wallet to like"
    : liked
      ? "Remove like (does not undo a sent HeartBit)"
      : "Like with HeartBit (no tip)";
  const iconClass = isReply ? "h-3 w-3" : "h-4 w-4";

  async function handleClick() {
    if (!account || inFlight.current) return;

    const mintKey = `${account.toLowerCase()}:${hash}`;
    inFlight.current = true;
    setPending(true);
    try {
      if (!liked && acceptedMint.current !== mintKey) {
        // A tap is one HeartBit, rather than the variable duration used for tips.
        const endTime = Math.floor(Date.now() / 1000);
        await mintHeartBit({ account, hash, startTime: endTime - 1, endTime });
        acceptedMint.current = mintKey;
      }

      // Keep the existing visible like count (including legacy likes). The
      // existing unlike removes the app's like only; it cannot undo an onchain mint.
      await onToggle();
      acceptedMint.current = null;
    } catch {
      toast.error(
        acceptedMint.current === mintKey
          ? "HeartBit sent, but the like didn’t update. Tap again to update it."
          : liked
            ? "Couldn’t remove the like. Try again."
            : "Couldn’t send the HeartBit. Try again.",
      );
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={isReply ? "h-10 gap-1 sm:h-6" : "h-11 gap-1.5 sm:h-8"}
      onClick={handleClick}
      disabled={!account || pending}
      aria-pressed={liked}
      aria-busy={pending}
      aria-label={label}
      title={label}
    >
      {liked ? (
        <Heart aria-hidden className={`${iconClass} fill-red-500 text-red-500`} />
      ) : (
        <HeartOff aria-hidden className={iconClass} />
      )}
      <span className={isReply ? "text-[10px]" : "text-xs"}>{count}</span>
    </Button>
  );
}
