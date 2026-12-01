"use client";

import { useState, useCallback } from "react";
import { video, MediaVideoMimeType, MetadataLicenseType } from "@lens-protocol/metadata";
import { post } from "@lens-protocol/client/actions";
import { uri, evmAddress } from "@lens-protocol/client";
import { groveService } from "@/lib/sdk/grove/service";
import { useLensSession } from "@/context/LensSessionContext";
import { toast } from "sonner";
import { submitLensOperation } from "@/lib/sdk/lens/operations";

export interface CreatePostParams {
  content: string;
  mediaUrl: string;
  title?: string;
  coverUrl?: string;
  mimeType?: MediaVideoMimeType;
  /** Custom Lens feed address; posts appear in fetchPosts for that feed. */
  feedId?: string;
}

export interface UseLensReturn {
  isLoggedIn: boolean;
  isPosting: boolean;
  login: () => void;
  createPost: (params: CreatePostParams) => Promise<string | undefined>;
}

export function useLens(): UseLensReturn {
  const [isPosting, setIsPosting] = useState(false);
  const { canWrite, walletClient, getSessionClient, openConnectModal } = useLensSession();

  const login = useCallback(() => {
    openConnectModal();
  }, [openConnectModal]);

  const createPost = useCallback(
    async ({
      content,
      mediaUrl,
      title = "Creative TV Video",
      coverUrl,
      mimeType = MediaVideoMimeType.MP4,
      feedId,
    }: CreatePostParams) => {
      if (!canWrite) {
        openConnectModal();
        toast.info("Connect your Lens profile to post.");
        return;
      }

      setIsPosting(true);
      try {
        const client = await getSessionClient();

        const metadata = video({
          title,
          content,
          video: {
            item: mediaUrl,
            type: mimeType,
            cover: coverUrl,
            license: MetadataLicenseType.CCO,
          },
          locale: "en",
        });

        const uploadResult = await groveService.uploadJson(metadata);
        if (!uploadResult.success || !uploadResult.url) {
          throw new Error("Failed to upload post metadata to Grove");
        }

        if (!walletClient) {
          throw new Error('Wallet signer not available');
        }

        const result = await post(client, {
          contentUri: uri(uploadResult.url),
          ...(feedId ? { feed: evmAddress(feedId) } : {}),
        });

        if (result.isErr()) {
          throw new Error(result.error.message);
        }

        const submission = await submitLensOperation(client, walletClient, result.value);
        if (!submission.postId) {
          toast.info("Post submitted. Check the feed before posting again.");
          return;
        }

        toast.success("Posted to Lens!");
        return submission.postId;
      } catch (err: unknown) {
        console.error("Lens Post Error:", err);
        toast.error(
          `Posting failed: ${err instanceof Error ? err.message : "Unknown error"}`,
        );
      } finally {
        setIsPosting(false);
      }
    },
    [canWrite, getSessionClient, openConnectModal, walletClient],
  );

  return {
    isLoggedIn: canWrite,
    isPosting,
    login,
    createPost,
  };
}
