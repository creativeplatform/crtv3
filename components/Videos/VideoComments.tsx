"use client";

import { usePrivy } from "@privy-io/react-auth";
import React, { useState, useRef, useEffect } from "react";
import { useVideoComments } from "@/lib/hooks/video/useVideoComments";
import { useUser } from "@/lib/wallet/react";
import useModularAccount from "@/lib/hooks/accountkit/useModularAccount";
import { type Address } from "viem";
import { Button } from "@/components/ui/button";
import { CommentTipDialog } from "./CommentTipDialog";
import { CommentPennyTipButton } from "./CommentPennyTipButton";
import { getCommentTipRecipient, type CommentTipCents, type CommentTipRecord, type CommentTipStatus } from "@/lib/video/comment-tip";
import { CommentHeartBitButton } from "@/components/heartbit/CommentHeartBitButton";
import { HeartBitProvider } from "@/components/heartbit/HeartBitProvider";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  MessageSquare,
  Send,
  AlertCircle,
  Reply,
  Edit2,
  Trash2,
  MoreVertical,
  ChevronDown,
  ChevronUp
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatAddress } from "@/lib/helpers";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserDisplayCompact, UserNameDisplay } from "@/components/User/UserDisplay";
import { logger } from '@/lib/utils/logger';


interface VideoCommentsProps {
  videoAssetId: number;
  videoName?: string;
  className?: string;
}

/**
 * Video Comments Component
 * 
 * Persistent comment system for video uploads
 * Features:
 * - Threaded comments (replies)
 * - Like/unlike
 * - Edit/delete
 * - Pagination
 * - Structured UI
 */
export function VideoComments(props: VideoCommentsProps) {
  return (
    <HeartBitProvider>
      <VideoCommentsContent {...props} />
    </HeartBitProvider>
  );
}

function VideoCommentsContent({ videoAssetId, videoName, className }: VideoCommentsProps) {
  const [newComment, setNewComment] = useState("");
  const [replyingTo, setReplyingTo] = useState<number | null>(null);
  const [replyContent, setReplyContent] = useState("");
  const [editingComment, setEditingComment] = useState<number | null>(null);
  const [editContent, setEditContent] = useState("");
  const [expandedReplies, setExpandedReplies] = useState<Set<number>>(new Set());
  const [loadingReplies, setLoadingReplies] = useState<Set<number>>(new Set());
  const [replies, setReplies] = useState<Record<number, any[]>>({});

  const [tipTarget, setTipTarget] = useState<{ commentId: number; author: Address; payer: Address; isReply: boolean; cents: CommentTipCents } | null>(null);
  const [tipStatuses, setTipStatuses] = useState(() => new Map<string, CommentTipStatus>());
  const [knownTips, setKnownTips] = useState(() => new Map<string, CommentTipRecord>());
  const tipKey = tipTarget ? `${tipTarget.payer.toLowerCase()}:${tipTarget.commentId}` : null;
  const tipTrigger = useRef<HTMLButtonElement | null>(null);

  const { getAccessToken } = usePrivy();
  const user = useUser();
  const { address: smartAccountAddress } = useModularAccount();
  const userAddress = smartAccountAddress || user?.address || null;

  useEffect(() => {
    if (!smartAccountAddress) return;
    const payer = smartAccountAddress.toLowerCase();
    const controller = new AbortController();
    const query = new URLSearchParams({ payer, videoId: String(videoAssetId) });
    void (async () => {
      try {
        const token = await getAccessToken();
        if (!token || controller.signal.aborted) return;
        const response = await fetch(`/api/video-comments/tips?${query}`, {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) return;
        const { tips }: { tips: Array<{ commentId: number; status: CommentTipStatus }> } = await response.json();
        if (controller.signal.aborted || !Array.isArray(tips)) return;
        setTipStatuses((previous) => {
          const next = new Map(previous);
          for (const { commentId, status } of tips) {
            const key = `${payer}:${commentId}`;
            if (!next.has(key)) next.set(key, status);
          }
          return next;
        });
      } catch {
        // The server still checks eligibility before any payment can be sent.
      }
    })();
    return () => controller.abort();
  }, [getAccessToken, smartAccountAddress, videoAssetId]);

  const renderTipAction = (commentId: number, author: string, isReply = false) => {
    if (!smartAccountAddress) return null;
    const recipient = getCommentTipRecipient(author, smartAccountAddress);
    if (!recipient) return null;
    const status = tipStatuses.get(`${smartAccountAddress.toLowerCase()}:${commentId}`);
    if (status === "confirmed") {
      return <span tabIndex={-1} className="px-3 text-xs text-muted-foreground" data-comment-tip={commentId}>✓ Tipped</span>;
    }

    const open = (cents: CommentTipCents, trigger: HTMLButtonElement) => {
      tipTrigger.current = trigger;
      setTipTarget({ commentId, author: recipient, payer: smartAccountAddress, isReply, cents });
    };
    if (status === "pending") {
      return (
        <Button type="button" variant="ghost" size="sm" data-comment-tip={commentId} className="h-11 text-xs sm:h-8"
          onClick={(event) => open(1, event.currentTarget)}>
          Check tip status
        </Button>
      );
    }

    return <CommentPennyTipButton commentId={commentId} isReply={isReply} onPick={open} />;
  };

  const {
    comments,
    isLoading,
    error,
    commentCount,
    hasMore,
    createComment,
    updateComment,
    deleteComment,
    toggleLike,
    loadMore,
    refresh,
  } = useVideoComments(videoAssetId);

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComment.trim() || !userAddress) return;

    try {
      await createComment(newComment.trim());
      setNewComment("");
    } catch (err) {
      // Error is handled in hook
    }
  };

  const handleSubmitReply = async (parentId: number) => {
    if (!replyContent.trim() || !userAddress) return;

    try {
      await createComment(replyContent.trim(), parentId);
      setReplyContent("");
      setReplyingTo(null);
      // Refresh to get updated replies count
      await refresh();
    } catch (err) {
      // Error is handled in hook
    }
  };

  const handleStartEdit = (comment: any) => {
    setEditingComment(comment.id);
    setEditContent(comment.content);
  };

  const handleSaveEdit = async (commentId: number) => {
    if (!editContent.trim()) return;

    try {
      await updateComment(commentId, editContent.trim());
      setEditingComment(null);
      setEditContent("");
    } catch (err) {
      // Error is handled in hook
    }
  };

  const handleDelete = async (commentId: number) => {
    if (!confirm("Are you sure you want to delete this comment?")) return;

    try {
      await deleteComment(commentId);
    } catch (err) {
      // Error is handled in hook
    }
  };

  const loadReplies = async (commentId: number) => {
    if (loadingReplies.has(commentId) || expandedReplies.has(commentId)) return;

    setLoadingReplies(prev => new Set(prev).add(commentId));
    try {
      // Import here to avoid circular dependency
      const { getComments } = await import("@/services/video-comments");
      const replyComments = await getComments({
        video_asset_id: videoAssetId,
        parent_comment_id: commentId,
        limit: 50,
        orderBy: 'created_at',
        orderDirection: 'asc',
      });

      // Load like status
      if (userAddress && replyComments.length > 0) {
        const { getCommentLikesStatus } = await import("@/services/video-comments");
        const commentIds = replyComments.map(c => c.id);
        const likesStatus = await getCommentLikesStatus(commentIds, userAddress);
        replyComments.forEach(comment => {
          comment.is_liked = likesStatus[comment.id] || false;
        });
      }

      setReplies(prev => ({ ...prev, [commentId]: replyComments }));
      setExpandedReplies(prev => new Set(prev).add(commentId));
    } catch (err) {
      logger.error('Error loading replies:', err);
    } finally {
      setLoadingReplies(prev => {
        const next = new Set(prev);
        next.delete(commentId);
        return next;
      });
    }
  };

  const toggleReplies = (commentId: number) => {
    if (expandedReplies.has(commentId)) {
      setExpandedReplies(prev => {
        const next = new Set(prev);
        next.delete(commentId);
        return next;
      });
    } else {
      loadReplies(commentId);
    }
  };

  return (
    <div className={cn("border rounded-lg flex min-w-0 flex-col", className)}>
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          <h3 className="font-semibold">Comments</h3>
          {commentCount > 0 && (
            <span className="text-sm text-muted-foreground">
              ({commentCount})
            </span>
          )}
        </div>
      </div>

      {/* Comments Area */}
      <div className="min-w-0 flex-1 space-y-4 p-3 sm:max-h-[800px] sm:overflow-y-auto sm:p-4">
        {isLoading && comments.length === 0 ? (
          <div className="space-y-4">
            {[1, 2, 3].map(i => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-16 w-full" />
              </div>
            ))}
          </div>
        ) : error ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        ) : comments.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground">
            <MessageSquare className="h-12 w-12 mb-4 opacity-50" />
            <h4 className="font-semibold text-foreground mb-2">No comments yet</h4>
            <p className="text-sm">
              Be the first to share your thoughts about &quot;{videoName || "this video"}&quot;
            </p>
          </div>
        ) : (
          <>
            {comments.map((comment) => {
              const userEOA = user?.address?.toLowerCase();
              const userSCA = smartAccountAddress?.toLowerCase();
              const commenterAddress = comment.commenter_address?.toLowerCase();
              const isOwnComment = commenterAddress && (
                (userEOA && commenterAddress === userEOA) ||
                (userSCA && commenterAddress === userSCA)
              );
              const isEditing = editingComment === comment.id;
              const isReplying = replyingTo === comment.id;
              const hasReplies = comment.replies_count > 0;
              const repliesLoaded = expandedReplies.has(comment.id);
              const commentReplies = replies[comment.id] || [];

              return (
                <div key={comment.id} className="space-y-2">
                  {/* Comment */}
                  <div className="flex min-w-0 gap-2 sm:gap-3">
                    <div className="flex-shrink-0">
                      <UserDisplayCompact
                        address={comment.commenter_address}
                        avatarSize="md"
                        avatarOnly
                      />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="mb-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <UserNameDisplay
                          address={comment.commenter_address}
                          size="sm"
                          showAddress={true}
                          className="block min-w-0 max-w-full [overflow-wrap:anywhere]"
                        />
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {new Date(comment.created_at).toLocaleDateString([], {
                            month: "short",
                            day: "numeric",
                            year: new Date(comment.created_at).getFullYear() !== new Date().getFullYear() ? "numeric" : undefined,
                          })}
                          {comment.is_edited && (
                            <span className="ml-1 italic">(edited)</span>
                          )}
                        </span>
                        {isOwnComment && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-9 w-9 p-0 sm:h-6 sm:w-6" aria-label="Comment actions">
                                <MoreVertical className="h-3 w-3" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => handleStartEdit(comment)}>
                                <Edit2 className="h-4 w-4 mr-2" />
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleDelete(comment.id)}
                                className="text-destructive"
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>

                      {isEditing ? (
                        <div className="space-y-2">
                          <label htmlFor={`edit-comment-${comment.id}`} className="sr-only">
                            Edit comment
                          </label>
                          <Textarea
                            id={`edit-comment-${comment.id}`}
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            className="min-h-[80px]"
                            maxLength={500}
                          />
                          <div className="flex flex-wrap gap-2">
                            <Button
                              size="sm"
                              onClick={() => handleSaveEdit(comment.id)}
                              disabled={!editContent.trim()}
                            >
                              Save
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setEditingComment(null);
                                setEditContent("");
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <p className="text-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                            {comment.content}
                          </p>
                          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-4">
                            <CommentHeartBitButton
                              videoAssetId={videoAssetId}
                              commentId={comment.id}
                              account={userAddress}
                              liked={Boolean(comment.is_liked)}
                              count={comment.likes_count}
                              onToggle={async () => { await toggleLike(comment.id); }}
                            />
                            {renderTipAction(comment.id, comment.commenter_address)}
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-11 gap-1.5 sm:h-8"
                              onClick={() => setReplyingTo(isReplying ? null : comment.id)}
                              aria-expanded={isReplying}
                              disabled={!userAddress}
                              title={!userAddress ? "Connect wallet to reply" : ""}
                            >
                              <Reply className="h-4 w-4" />
                              <span className="text-xs">Reply</span>
                            </Button>
                            {hasReplies && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-11 gap-1.5 sm:h-8"
                                onClick={() => toggleReplies(comment.id)}
                                aria-expanded={repliesLoaded}
                                aria-controls={repliesLoaded && commentReplies.length > 0 ? `video-comment-replies-${comment.id}` : undefined}
                                disabled={loadingReplies.has(comment.id)}
                              >
                                {repliesLoaded ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                                <span className="text-xs">
                                  {loadingReplies.has(comment.id)
                                    ? "Loading..."
                                    : `${comment.replies_count} ${comment.replies_count === 1 ? "reply" : "replies"}`}
                                </span>
                              </Button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                  {/* Reply Input */}
                  {isReplying && (
                    <div className="min-w-0 space-y-2 border-l-2 pl-2 sm:ml-[3.25rem] sm:pl-4">
                      {!userAddress && (
                        <Alert className="mb-2">
                          <AlertCircle className="h-4 w-4" />
                          <AlertDescription className="text-xs">
                            Connect your wallet to reply
                          </AlertDescription>
                        </Alert>
                      )}
                      <label htmlFor={`reply-comment-${comment.id}`} className="sr-only">
                        Reply to comment
                      </label>
                      <Textarea
                        id={`reply-comment-${comment.id}`}
                        value={replyContent}
                        onChange={(e) => setReplyContent(e.target.value)}
                        placeholder={userAddress ? "Write a reply..." : "Connect your wallet to reply..."}
                        className="min-h-[60px] w-full min-w-0 text-base sm:text-sm"
                        maxLength={500}
                        disabled={!userAddress}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          className="h-11 sm:h-8"
                          onClick={() => handleSubmitReply(comment.id)}
                          disabled={!replyContent.trim() || !userAddress}
                        >
                          Reply
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-11 sm:h-8"
                          onClick={() => {
                            setReplyingTo(null);
                            setReplyContent("");
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Replies */}
                  {repliesLoaded && commentReplies.length > 0 && (
                    <div id={`video-comment-replies-${comment.id}`} className="min-w-0 space-y-3 border-l-2 pl-2 sm:ml-[3.25rem] sm:pl-4">
                      {commentReplies.map((reply) => (
                        <div key={reply.id} className="flex min-w-0 gap-2">
                          <div className="flex-shrink-0">
                            <UserDisplayCompact
                              address={reply.commenter_address}
                              avatarSize="sm"
                              avatarOnly
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="mb-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                              <UserNameDisplay
                                address={reply.commenter_address}
                                size="sm"
                                showAddress={true}
                                className="block min-w-0 max-w-full [overflow-wrap:anywhere]"
                              />
                              <span className="shrink-0 text-[10px] text-muted-foreground">
                                {new Date(reply.created_at).toLocaleDateString([], {
                                  month: "short",
                                  day: "numeric",
                                })}
                              </span>
                            </div>
                            <p className="text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">
                              {reply.content}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 sm:gap-x-3">
                              <CommentHeartBitButton
                                videoAssetId={videoAssetId}
                                commentId={reply.id}
                                account={userAddress}
                                liked={Boolean(reply.is_liked)}
                                count={reply.likes_count}
                                isReply
                                onToggle={async () => {
                                  const result = await toggleLike(reply.id);
                                  setReplies((previous) => ({
                                    ...previous,
                                    [comment.id]: (previous[comment.id] ?? []).map((item) =>
                                      item.id === reply.id ? { ...item, ...result } : item,
                                    ),
                                  }));
                                }}
                              />
                              {renderTipAction(reply.id, reply.commenter_address, true)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Load More */}
            {hasMore && (
              <div className="flex justify-center pt-4">
                <Button
                  variant="outline"
                  onClick={loadMore}
                  disabled={isLoading}
                >
                  {isLoading ? "Loading..." : "Load More Comments"}
                </Button>
              </div>
            )}
          </>
        )}
      </div>

      {tipTarget && tipKey && (
        <CommentTipDialog
          key={tipKey}
          commentId={tipTarget.commentId}
          author={tipTarget.author}
          initialPayer={tipTarget.payer}
          isReply={tipTarget.isReply}
          cents={tipTarget.cents}
          status={tipStatuses.get(tipKey)}
          tip={knownTips.get(tipKey) ?? null}
          onTipChange={(tip) => {
            setKnownTips((previous) => {
              const next = new Map(previous);
              if (tip) next.set(tipKey, tip);
              else next.delete(tipKey);
              return next;
            });
            setTipStatuses((previous) => {
              const next = new Map(previous);
              if (tip) next.set(tipKey, tip.tx_hash ? "confirmed" : "pending");
              else next.delete(tipKey);
              return next;
            });
          }}
          onClose={() => setTipTarget(null)}
          returnFocus={() => {
            if (tipTrigger.current?.isConnected) tipTrigger.current.focus();
            else document.querySelector<HTMLElement>(`[data-comment-tip="${tipTarget.commentId}"]`)?.focus();
          }}
        />
      )}

      {/* New Comment Input */}
      <div className="border-t p-3 sm:p-4">
        {!userAddress && (
          <Alert className="mb-3">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="text-sm">
              Connect your wallet to post comments
            </AlertDescription>
          </Alert>
        )}
        <form onSubmit={handleSubmitComment}>
          <div className="space-y-2">
            <label htmlFor="new-comment" className="sr-only">
              Add a comment
            </label>
            <Textarea
              id="new-comment"
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              placeholder={
                userAddress
                  ? `Add a comment about "${videoName || "this video"}"...`
                  : "Connect your wallet to comment..."
              }
              className="min-h-[80px] resize-none"
              maxLength={500}
              disabled={isLoading || !userAddress}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                {newComment.length}/500
              </span>
              <Button
                type="submit"
                disabled={!newComment.trim() || isLoading || !userAddress}
                size="sm"
              >
                <Send className="h-4 w-4 mr-2" />
                Post Comment
              </Button>
            </div>
          </div>
        </form>
        {error && !isLoading && (
          <Alert variant="destructive" className="mt-2">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="text-xs">{error.message}</AlertDescription>
          </Alert>
        )}
      </div>
    </div>
  );
}

