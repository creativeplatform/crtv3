"use client";
import { getLivepeerAsset } from "@/app/api/livepeer/assetUploadActions";
import { Player } from "@/components/Player/Player";
import { Button } from "@/components/ui/button";
import type { Src } from "@livepeer/react";
import { getDetailPlaybackSource, PlaybackAuthorizationError } from "@/lib/hooks/livepeer/useDetailPlaybackSources";
import type { Asset } from "livepeer/models/components";
import { useEffect, useRef, useState, useCallback } from "react";
import { useWalletAuth } from "@/lib/auth/useWalletAuth";
import { LoaderCircle } from "lucide-react";
import CreateThumbnailForm from "./CreateThumbnailForm";
import { toast } from "sonner";
import { logger } from "@/lib/utils/logger";

type CreateThumbnailProps = {
  livePeerAssetId: string | undefined;
  thumbnailUri?: string;
  videoAssetId?: number;
  creatorAddress?: string;
  metadataURI?: string;
  onLeave: () => void;
  onComplete: (data: {
    thumbnailUri: string;
    meTokenConfig?: {
      requireMeToken: boolean;
      priceInMeToken: number;
    };
    storyConfig?: {
      registerIP: boolean;
      licenseTerms?: any;
    };
    nftMintResult?: {
      tokenId: string;
      contractAddress: string;
      txHash: string;
    };
    createdMeToken?: {
      address: string;
      id: string;
    };
  }) => Promise<void> | void;
};

export default function CreateThumbnail({
  livePeerAssetId,
  thumbnailUri,
  videoAssetId,
  creatorAddress,
  metadataURI,
  onLeave,
  onComplete,
}: CreateThumbnailProps) {
  const [livepeerAssetData, setLivepeerAssetData] = useState<Asset>();
  const [lastCheckedAt, setLastCheckedAt] = useState<Date>();
  const [statusUnavailable, setStatusUnavailable] = useState(false);
  const [preview, setPreview] = useState<{ state: "loading" | "verify" | "failed" } | { state: "ready"; sources: Src[] }>({ state: "loading" });
  const [previewAttempt, setPreviewAttempt] = useState(0);
  const walletAuth = useWalletAuth();
  const walletAuthRef = useRef(walletAuth);
  walletAuthRef.current = walletAuth;
  const [selectedThumbnail, setSelectedThumbnail] = useState<string>();
  const [meTokenConfig, setMeTokenConfig] = useState<{
    requireMeToken: boolean;
    priceInMeToken: number;
  } | undefined>(undefined);
  const [storyConfig, setStoryConfig] = useState<{
    registerIP: boolean;
    licenseTerms?: any;
  } | undefined>(undefined);
  const [nftMintResult, setNftMintResult] = useState<{
    tokenId: string;
    contractAddress: string;
    txHash: string;
  } | null>(null);
  const [createdMeToken, setCreatedMeToken] = useState<{
    address: string;
    id: string;
  } | null>(null);

  const [isPublishing, setIsPublishing] = useState(false);

  const phase = livepeerAssetData?.status?.phase;
  const playbackId = phase === "ready" ? livepeerAssetData?.playbackId : undefined;

  useEffect(() => {
    if (!livePeerAssetId) return;
    let active = true;
    let inFlight = false;
    let terminal = false;
    let timer: ReturnType<typeof setTimeout>;

    async function checkStatus() {
      if (!active || inFlight || terminal || !livePeerAssetId) return;
      clearTimeout(timer);
      inFlight = true;
      try {
        const asset = await getLivepeerAsset(livePeerAssetId);
        if (!asset?.status?.phase) throw new Error("Video status unavailable");
        if (!active) return;
        setLivepeerAssetData(asset);
        setLastCheckedAt(new Date());
        setStatusUnavailable(false);
        terminal = asset.status.phase === "ready" || asset.status.phase === "failed";
        const finalizedMark = `creative-tv:upload-finalized:${livePeerAssetId}`;
        if (terminal && performance.getEntriesByName(finalizedMark, "mark").length) {
          if (asset.status.phase === "ready") {
            performance.measure("creative-tv:upload-processing", { start: finalizedMark });
          }
          performance.clearMarks(finalizedMark);
        }
      } catch {
        if (active) setStatusUnavailable(true);
      } finally {
        inFlight = false;
        if (active && !terminal && !document.hidden) timer = setTimeout(checkStatus, 5_000);
      }
    }

    function checkOnReturn() {
      if (!document.hidden) void checkStatus();
      else clearTimeout(timer);
    }

    void checkStatus();
    document.addEventListener("visibilitychange", checkOnReturn);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkOnReturn);
    };
  }, [livePeerAssetId]);

  useEffect(() => {
    if (!playbackId) return;
    const previewPlaybackId = playbackId;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      setPreview({ state: "failed" });
      controller.abort();
    }, 35_000);

    async function loadPreview() {
      setPreview({ state: "loading" });
      try {
        const auth = walletAuthRef.current;
        const headers = previewAttempt ? await auth.getAuthHeaders() : auth.getCachedAuthHeaders();
        if (controller.signal.aborted) return;
        const sources = await getDetailPlaybackSource(previewPlaybackId, {
          authHeaders: headers ?? undefined,
          signal: controller.signal,
        });
        if (!sources?.length) throw new Error("Playback preview missing a source");
        if (!controller.signal.aborted) setPreview({ state: "ready", sources });
      } catch (error) {
        if (!controller.signal.aborted) {
          setPreview({ state: error instanceof PlaybackAuthorizationError && !previewAttempt ? "verify" : "failed" });
        }
      } finally {
        clearTimeout(timeout);
      }
    }

    void loadPreview();
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [playbackId, previewAttempt]);

  const handlePreviewStalled = useCallback(() => setPreview({ state: "failed" }), []);

  const handleSubmit = async () => {
    // Require thumbnail selection for better UX and to avoid breaking downstream code
    if (!selectedThumbnail) {
      toast.error("Please select a thumbnail before publishing.");
      return;
    }

    try {
      setIsPublishing(true);
      await onComplete({
        thumbnailUri: selectedThumbnail,
        meTokenConfig: meTokenConfig,
        storyConfig: storyConfig,
        nftMintResult: nftMintResult || undefined,
        createdMeToken: createdMeToken || undefined,
      });
    } catch (error) {
      logger.error("Publication failed:", error);
      toast.error("Failed to publish video. Please try again.");
    } finally {
      setIsPublishing(false);
    }
  };

  // Memoize callbacks to prevent infinite loops in child component
  const handleSelectThumbnailImages = useCallback((thumbnailUri: string) => {
    setSelectedThumbnail(thumbnailUri);
  }, []);

  const handleMeTokenConfigChange = useCallback((config: {
    requireMeToken: boolean;
    priceInMeToken: number;
  }) => {
    setMeTokenConfig(config);
  }, []);

  const handleStoryConfigChange = useCallback((config: {
    registerIP: boolean;
    licenseTerms?: any;
  }) => {
    setStoryConfig(config);
  }, []);

  return (
    <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
      <div className="my-6 text-center">
        <h4 className="text-2xl font-bold">Almost Done...</h4>
      </div>

      {/* Asset ID is guaranteed to exist when this component renders */}
      {livePeerAssetId && (
        <>
          <div className="my-4 rounded-lg border bg-card p-4">
            <div role="status">
              <h3 className="flex items-center gap-2 font-semibold">
                {phase !== "ready" && phase !== "failed" && (
                  <LoaderCircle aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
                )}
                {phase === "ready" ? "Video ready" : phase === "failed" ? "Video processing failed"
                  : statusUnavailable ? "Checking again…" : "Preparing your video"}
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {phase === "failed"
                  ? livepeerAssetData?.status?.errorMessage || "This video couldn’t be prepared for playback. Share the video reference below with support."
                  : phase === "ready"
                    ? "Your upload is saved. Choose a thumbnail when you’re ready to publish."
                    : "Your upload is saved. You can leave while your video is being prepared."}
              </p>
            </div>
            {phase === "failed" && (
              <p className="mt-2 break-all text-xs text-muted-foreground">
                Video reference <code>{livePeerAssetId}</code>
              </p>
            )}
            {lastCheckedAt && phase !== "ready" && phase !== "failed" && (
              <p className="mt-2 text-xs text-muted-foreground">
                Last checked at {lastCheckedAt.toLocaleTimeString()}
              </p>
            )}
            {phase !== "ready" && (
              <Button type="button" variant="outline" className="mt-3" onClick={onLeave}>
                {phase === "failed" ? "Back to uploads" : "Leave and finish later"}
              </Button>
            )}
          </div>

          {phase === "ready" && (
            <div className="my-6">
              {preview.state === "ready" ? (
                <>
                  <Player
                    title={livepeerAssetData?.name || "Video preview"}
                    assetId={livepeerAssetData?.id}
                    src={preview.sources}
                    autoPlay={false}
                    lowLatency={false}
                    onStalled={handlePreviewStalled}
                  />
                  <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setPreviewAttempt(attempt => attempt + 1)}>
                    Reload preview
                  </Button>
                </>
              ) : (
                <div className="flex min-h-36 flex-col items-center justify-center gap-3 rounded-lg border p-5 text-center">
                  <p role="status" className="text-sm text-muted-foreground">
                    {preview.state === "verify" ? "Verify your wallet to play this private preview."
                      : preview.state === "failed" || !playbackId
                        ? "Your video is saved, but the preview couldn’t play."
                        : "Loading your private preview…"}
                  </p>
                  {playbackId && preview.state !== "loading" && (
                    <Button type="button" variant="outline" onClick={() => setPreviewAttempt(attempt => attempt + 1)}>
                      {preview.state === "verify" ? "Verify and load preview" : "Retry preview"}
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {phase === "ready" && <>
          <div className="my-5">
            <div className="mx-auto my-4">
              <h3 className="text-xl font-bold">Generate a Thumbnail</h3>
            </div>
            <CreateThumbnailForm
              livepeerAssetId={livePeerAssetId}
              assetReady={livepeerAssetData?.status?.phase === "ready"}
              videoAssetId={videoAssetId}
              creatorAddress={creatorAddress as `0x${string}` | undefined}
              metadataURI={metadataURI || livepeerAssetData?.storage?.ipfs?.nftMetadata?.url}
              onSelectThumbnailImages={handleSelectThumbnailImages}
              onMeTokenConfigChange={handleMeTokenConfigChange}
              onStoryConfigChange={handleStoryConfigChange}
              onNFTMinted={(result) => {
                setNftMintResult({
                  tokenId: result.tokenId,
                  contractAddress: result.contractAddress,
                  txHash: result.txHash,
                });
              }}
              onMeTokenCreated={(address, txHash, id) => {
                if (address && id) {
                  setCreatedMeToken({ address, id });
                }
              }}
            />
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full px-4">
            <Button
              disabled={isPublishing}
              onClick={onLeave}
              variant="outline"
              className="w-full sm:w-auto min-w-[120px] touch-manipulation"
              style={{ WebkitTapHighlightColor: 'transparent' }}
            >
              Leave and finish later
            </Button>
            <Button
              disabled={
                !selectedThumbnail || livepeerAssetData?.status?.phase !== "ready" || isPublishing
              }
              onClick={handleSubmit}
              className="w-full sm:w-auto min-w-[120px] touch-manipulation relative"
              style={{ WebkitTapHighlightColor: 'transparent' }}
              id="publish-video-btn"
            >
              {isPublishing ? (
                <>
                  <span className="opacity-0">Publish</span>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <div className="h-5 w-5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  </div>
                </>
              ) : (
                "Publish"
              )}
            </Button>
          </div>
          </>}
        </>
      )}
    </div>
  );
}
