"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { getCommentTipCents, type CommentTipCents } from "@/lib/video/comment-tip";

type Press = { start: number } & (
  | { kind: "pointer"; id: number; x: number; y: number }
  | { kind: "keyboard" }
);

export function CommentPennyTipButton({
  commentId, isReply, onPick,
}: {
  commentId: number;
  isReply: boolean;
  onPick: (cents: CommentTipCents, trigger: HTMLButtonElement) => void;
}) {
  const press = useRef<Press | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [cents, setCents] = useState<CommentTipCents | null>(null);

  const cancel = useCallback(() => {
    press.current = null;
    if (timer.current !== null) clearInterval(timer.current);
    timer.current = null;
    setCents(null);
  }, []);

  const holding = cents !== null;
  useEffect(() => {
    if (!holding) return;
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, [holding, cancel]);

  useEffect(() => () => {
    if (timer.current !== null) clearInterval(timer.current);
  }, []);

  function start(next: Press) {
    if (press.current) return;
    press.current = next;
    setCents(1);
    timer.current = setInterval(() => setCents(getCommentTipCents(performance.now() - next.start)), 100);
  }

  function finish(trigger: HTMLButtonElement) {
    const active = press.current;
    if (!active) return;
    const picked = getCommentTipCents(performance.now() - active.start);
    cancel();
    onPick(picked, trigger);
  }

  return (
    <Button
      type="button" variant="ghost" size="sm" data-comment-tip={commentId}
      className={`h-11 touch-pan-y select-none text-xs tabular-nums ${isReply ? "sm:h-6" : "sm:h-8"}`}
      aria-label={`${cents ?? 1}¢ Tip (${isReply ? "reply author" : "commenter"}; hold for more)`}
      title="Tap for 1¢ or hold for up to 5¢. Confirm before sending."
      onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (!event.isPrimary || event.button !== 0 || press.current) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        start({ kind: "pointer", id: event.pointerId, x: event.clientX, y: event.clientY, start: performance.now() });
      }}
      onPointerMove={(event) => {
        const active = press.current;
        if (active?.kind === "pointer" && active.id === event.pointerId &&
            Math.hypot(event.clientX - active.x, event.clientY - active.y) > 12) cancel();
      }}
      onPointerCancel={(event) => {
        if (press.current?.kind === "pointer" && press.current.id === event.pointerId) cancel();
      }}
      onLostPointerCapture={(event) => {
        if (press.current?.kind === "pointer" && press.current.id === event.pointerId) cancel();
      }}
      onPointerUp={(event) => {
        const active = press.current;
        if (active?.kind !== "pointer" || active.id !== event.pointerId) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (event.clientX < box.left || event.clientX > box.right ||
            event.clientY < box.top || event.clientY > box.bottom ||
            Math.hypot(event.clientX - active.x, event.clientY - active.y) > 12) {
          cancel();
          return;
        }
        finish(event.currentTarget);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") cancel();
        if (event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) start({ kind: "keyboard", start: performance.now() });
      }}
      onKeyUp={(event) => {
        if (event.key !== " ") return;
        event.preventDefault();
        if (press.current?.kind === "keyboard") finish(event.currentTarget);
      }}
      onBlur={() => { if (press.current?.kind === "keyboard") cancel(); }}
      onClick={(event) => {
        // Pointer releases were already handled above. Enter and assistive
        // technology's synthetic activation get the one-cent shortcut.
        if (event.detail === 0 && !press.current) onPick(1, event.currentTarget);
      }}
    >
      {cents ?? 1}¢ Tip
    </Button>
  );
}
