import { NextRequest, NextResponse } from "next/server";
import { isAddress, isHash, type Hash } from "viem";
import { z } from "zod";
import { getPrivyUserId } from "@/lib/auth/privy-server-auth";
import { requireWalletAuth, WalletAuthError } from "@/lib/auth/require-wallet";
import { rateLimiters } from "@/lib/middleware/rateLimit";
import { supabaseService } from "@/lib/sdk/supabase/service";
import { fallbackPublicClient, publicClient } from "@/lib/viem";
import { getCommentTipAmount, getCommentTipRecipient, hasCommentTipTransfer, type CommentTipRecord } from "@/lib/video/comment-tip";
import { serverLogger } from "@/lib/utils/logger";

const commentId = z.number().int().positive().max(2_147_483_647);
const reservationId = z.string().uuid();
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("status"), commentId }),
  z.object({ action: z.literal("reserve"), commentId, cents: z.number().int().min(1).max(5) }),
  z.object({ action: z.literal("submitted"), commentId, reservationId, operationId: z.string().min(1).max(256) }),
  z.object({ action: z.literal("confirm"), commentId, reservationId, txHash: z.string().refine(isHash) }),
  z.object({ action: z.literal("release"), commentId, reservationId }),
]);

const fields = "comment_id,payer,recipient,cents,reservation_id,operation_id,tx_hash";
const noStore = { "Cache-Control": "no-store" };

function tipResponse(tip: CommentTipRecord | null, extra?: { reserved?: boolean }) {
  return NextResponse.json({ tip, ...extra }, { headers: noStore });
}

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: noStore });
}

async function getBaseReceipt(hash: Hash) {
  try {
    return await publicClient.getTransactionReceipt({ hash });
  } catch {
    return fallbackPublicClient.getTransactionReceipt({ hash });
  }
}

export async function GET(request: NextRequest) {
  const limited = await rateLimiters.generous(request);
  if (limited) return limited;
  const { searchParams } = request.nextUrl;
  const payer = searchParams.get("payer") || "";
  const videoId = commentId.safeParse(Number(searchParams.get("videoId")));
  if (!isAddress(payer) || !videoId.success) return fail("Invalid tip lookup.", 400);
  if (!supabaseService) return fail("Tip status is temporarily unavailable.", 503);

  const owner = await getPrivyUserId(request);
  if (!owner) return fail("Sign in to view your tip history.", 401);
  const { data, error } = await supabaseService.from("comment_tip_receipts")
    .select("comment_id,tx_hash")
    .eq("owner_id", owner)
    .eq("payer", payer.toLowerCase())
    .eq("video_asset_id", videoId.data);
  if (error) {
    serverLogger.error("Failed to look up comment tip statuses", { code: error.code });
    return fail("Tip status is temporarily unavailable.", 503);
  }
  return NextResponse.json({
    tips: data.map((row) => ({ commentId: row.comment_id, status: row.tx_hash ? "confirmed" : "pending" })),
  }, { headers: noStore });
}

export async function POST(request: NextRequest) {
  const limited = await rateLimiters.standard(request);
  if (limited) return limited;
  const parsed = inputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("Invalid tip request.", 400);
  if (!supabaseService) return fail("Tipping is temporarily unavailable.", 503);

  const owner = await getPrivyUserId(request);
  if (!owner) return fail("Sign in to tip.", 401);
  try {
    const { address } = await requireWalletAuth(request);
    const payer = address.toLowerCase();
    const input = parsed.data;
    const db = supabaseService;
    const findTip = async () => {
      const { data, error } = await db.from("comment_tip_receipts").select(fields)
        .eq("owner_id", owner).eq("payer", payer).eq("comment_id", input.commentId).maybeSingle<CommentTipRecord>();
      if (error) throw error;
      return data;
    };

    if (input.action === "reserve") {
      const { data: comment, error: commentError } = await db.from("video_comments")
        .select("video_asset_id,commenter_address").eq("id", input.commentId).eq("is_deleted", false).maybeSingle();
      if (commentError) throw commentError;
      if (!comment) return fail("This comment is unavailable.", 404);
      const recipient = getCommentTipRecipient(comment.commenter_address, payer);
      if (!recipient) return fail("This wallet can’t tip this comment.", 400);
      const { data, error } = await db.from("comment_tip_receipts").insert({
        owner_id: owner, payer, recipient: recipient.toLowerCase(), comment_id: input.commentId,
        video_asset_id: comment.video_asset_id, cents: input.cents,
      }).select(fields).single<CommentTipRecord>();
      if (!error) return tipResponse(data, { reserved: true });
      if (error.code !== "23505") throw error;
      const existingTip = await findTip();
      if (existingTip) return tipResponse(existingTip, { reserved: false });
      return fail("A tip to this comment or author is already recorded for this wallet.", 409);
    }

    const tip = await findTip();
    if (input.action === "status") return tipResponse(tip);
    if (tip?.reservation_id !== input.reservationId) return fail("The tip reservation is unavailable.", 409);
    if (tip.tx_hash) return tipResponse(tip);

    if (input.action === "submitted") {
      const { error } = await db.from("comment_tip_receipts").update({ operation_id: input.operationId })
        .eq("payer", payer).eq("comment_id", input.commentId)
        .eq("owner_id", owner).eq("reservation_id", tip.reservation_id)
        .is("operation_id", null).is("tx_hash", null);
      if (error) throw error;
      const submitted = await findTip();
      if (submitted?.operation_id !== input.operationId) return fail("Another operation is recorded for this tip.", 409);
      return tipResponse(submitted);
    }

    if (input.action === "confirm") {
      if (!tip.operation_id) return fail("The wallet operation is not recorded yet.", 409);
      const hash = input.txHash.toLowerCase() as Hash;
      const receipt = await getBaseReceipt(hash);
      if (!hasCommentTipTransfer(receipt, tip.payer, tip.recipient, getCommentTipAmount(tip.cents))) {
        // A receipt that lacks the expected transfer is inconclusive for this wallet operation.
        return fail("This receipt is missing the expected tip transfer. Check your wallet activity.", 409);
      }
      const { error } = await db.from("comment_tip_receipts").update({ tx_hash: hash })
        .eq("payer", payer).eq("comment_id", input.commentId)
        .eq("owner_id", owner).eq("reservation_id", tip.reservation_id).is("tx_hash", null);
      if (error?.code === "23505") return fail("This transfer was already recorded. Check wallet activity.", 409);
      if (error) throw error;
      return tipResponse(await findTip());
    }

    const { error } = await db.from("comment_tip_receipts").delete()
      .eq("payer", payer).eq("comment_id", input.commentId)
      .eq("owner_id", owner).eq("reservation_id", tip.reservation_id).is("tx_hash", null);
    if (error) throw error;
    return tipResponse(await findTip());
  } catch (error) {
    if (error instanceof WalletAuthError) return fail(error.message, error.status);
    serverLogger.error("Comment tip update failed", {
      action: parsed.data.action,
      errorType: error instanceof Error ? error.name : "DatabaseOrUnexpectedError",
    });
    return fail("Tip status is temporarily unavailable. Please check again.", 503);
  }
}
