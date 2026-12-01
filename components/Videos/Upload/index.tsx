"use client";

import { useForm } from "react-hook-form";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FaExclamationTriangle } from "react-icons/fa";

import { toast } from "sonner";
import { Asset } from "livepeer/models/components";

import { StepperFormValues } from "@/lib/types/hook-stepper";
import StepperIndicator from "@/components/Videos/Upload/Stepper-Indicator";
import CreateDetailsAndUpload from "@/components/Videos/Upload/CreateDetailsAndUpload";
import CreateThumbnailWrapper from "@/components/Videos/Upload/CreateThumbnailWrapper";
import { CreateDetailsAndUploadSkeleton } from "@/components/Videos/Upload/CreateDetailsAndUploadSkeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { VideoAsset } from "@/lib/types/video-asset";
import type { TVideoMetaForm } from "@/components/Videos/Upload/Create-info";
import { useWalletAuth } from "@/lib/auth/useWalletAuth";
import { walletAuthHeadersToArgs } from "@/lib/auth/require-wallet";
import { updateVideoAsset } from "@/services/video-assets";
import { createVideoAsset } from "@/services/video-assets";
import { getUploadDraft, type UploadDraft } from "@/services/upload-drafts";
import UploadDrafts from "./UploadDrafts";
import { Button } from "@/components/ui/button";

import { useUniversalAccount } from "@/lib/hooks/accountkit/useUniversalAccount";
import { getLivepeerAsset } from "@/app/api/livepeer/assetUploadActions";
import { useAutoDeployContentCoin } from "@/lib/hooks/marketplace/useAutoDeployContentCoin";
import { useSmartAccountClient } from "@/lib/wallet/react";
import { createSplitForVideo } from "@/services/splits";
import { logger } from "@/lib/utils/logger";
import { UploadCaptionsNotice } from "@/components/Videos/Upload/UploadCaptionsNotice";

const HookMultiStepForm = ({ uploadPath, draftId }: { uploadPath: string; draftId?: number }) => {
  const [erroredInputName, setErroredInputName] = useState("");

  const methods = useForm<StepperFormValues>({
    mode: "onTouched",
  });

  const [videoAsset, setVideoAsset] = useState<UploadDraft | null>(null);
  const [hasCollaborators, setHasCollaborators] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);
  const [resumeError, setResumeError] = useState(false);
  const [resumeAttempt, setResumeAttempt] = useState(0);
  const [creatorMeToken, setCreatorMeToken] = useState<string | null>(null);

  const { handleUploadSuccess } = useAutoDeployContentCoin();

  const { address, loading } = useUniversalAccount();
  const { client: smartAccountClient } = useSmartAccountClient({ type: 'MultiOwnerModularAccount' });

  const router = useRouter();
  const { getAuthHeaders, isReady: walletReady } = useWalletAuth();
  const getAuth = useRef(getAuthHeaders);
  getAuth.current = getAuthHeaders;
  const activeDraft = videoAsset?.creator_id.toLowerCase() === address?.toLowerCase()
    && (!draftId || videoAsset?.id === draftId) ? videoAsset : null;
  const activeDraftId = activeDraft?.id;

  useEffect(() => {
    if (!draftId || activeDraftId === draftId || !address || !walletReady || loading) return;
    const requestedDraft = draftId;
    let current = true;
    setResumeError(false);
    async function resume() {
      try {
        const auth = walletAuthHeadersToArgs(await getAuth.current());
        const result = await getUploadDraft(auth, requestedDraft);
        if (!current) return;
        if (!result || result.draft.creator_id.toLowerCase() !== address?.toLowerCase()) {
          setResumeError(true);
          return;
        }
        setVideoAsset(result.draft);
        setHasCollaborators(result.hasCollaborators);
        setCreatorMeToken(result.draft.creator_metoken_id);
      } catch {
        if (current) setResumeError(true);
      }
    }
    void resume();
    return () => { current = false; };
  }, [draftId, activeDraftId, address, walletReady, loading, resumeAttempt]);

  function leaveDraft() {
    setResumeError(false);
    setVideoAsset(null);
    router.replace(uploadPath, { scroll: false });
  }

  const {
    formState: { errors },
  } = methods;

  // focus errored input on submit
  useEffect(() => {
    const erroredInputElement =
      document.getElementsByName(erroredInputName)?.[0];
    if (erroredInputElement instanceof HTMLInputElement) {
      erroredInputElement.focus();
      setErroredInputName("");
    }
  }, [erroredInputName]);

  const handleStep1Submit = async (data: TVideoMetaForm, asset: Asset) => {
    logger.debug('Step 1 Submit:', { data, assetId: asset.id });

    if (!asset?.id || !asset?.playbackId) {
      toast.error("Video asset invalid. Please try again.");
      return;
    }

    if (!address || saving.current) return;
    saving.current = true;
    setIsSaving(true);

    // Fetch creator's MeToken
    let creatorMeTokenId: string | null = null;
    try {
      const meTokenResponse = await fetch(`/api/metokens?owner=${address}`);
      const meTokenResult = await meTokenResponse.json();
      creatorMeTokenId = meTokenResult.data?.id || null;
    } catch {
      logger.debug("MeToken lookup skipped");
    }

    // Create Video Asset in DB
    try {
      const auth = walletAuthHeadersToArgs(await getAuthHeaders());
      const dbAsset = await createVideoAsset({
        title: data.title,
        asset_id: asset.id,
        category: data.category || "",
        location: data.location || "",
        playback_id: asset.playbackId || "",
        description: data.description || "",
        creator_id: address || "",
        status: "draft",
        thumbnailUri: "",
        duration: asset.videoSpec?.duration || null,
        views_count: 0,
        likes_count: 0,
        is_minted: false,
        token_id: null,
        contract_address: null,
        minted_at: null,
        mint_transaction_hash: null,
        royalty_percentage: null,
        price: null,
        max_supply: null,
        current_supply: 0,
        metadata_uri: null,
        attributes: null,
        requires_metoken: false,
        metoken_price: null,
        creator_metoken_id: creatorMeTokenId,
        subtitles_uri: null,
        subtitles: null,
        story_ip_registered: false,
        story_ip_id: null,
        story_ip_registration_tx: null,
        story_ip_registered_at: null,
        story_license_terms_id: null,
        story_license_template_id: null,
        splits_address: null,
        livepeer_attestation_id: null,
      }, data.collaborators, auth);

      setVideoAsset(dbAsset as UploadDraft);
      setCreatorMeToken(dbAsset.creator_metoken_id);
      setHasCollaborators(Boolean(data.collaborators?.length));
      router.replace(`${uploadPath}?draft=${dbAsset.id}`, { scroll: false });
    } catch (error) {
      logger.error('Failed to create video asset in DB:', error);
      toast.error("Failed to save video data. Please try again.");
    } finally {
      saving.current = false;
      setIsSaving(false);
    }
  };

  return (
    <>
      <StepperIndicator activeStep={activeDraft || draftId ? 2 : 1} />
      {errors.root?.formError && (
        <Alert variant="destructive" className="mt-[28px]">
          <FaExclamationTriangle className="h-4 w-4" />
          <AlertTitle>Form Error</AlertTitle>
          <AlertDescription>{errors.root?.formError?.message}</AlertDescription>
        </Alert>
      )}

      {!activeDraft && (loading ? <CreateDetailsAndUploadSkeleton /> : draftId ? (
        <section className="mx-auto my-4 max-w-4xl space-y-3 rounded-lg border bg-card p-4">
          <p role="status">{resumeError
            ? "Couldn’t open this draft. It may have been published or belong to another wallet."
            : walletReady ? "Opening your saved draft…" : "Connect your creator wallet to open this draft."}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={leaveDraft}>Back to uploads</Button>
            {resumeError && <Button type="button" onClick={() => setResumeAttempt(attempt => attempt + 1)}>Retry</Button>}
          </div>
        </section>
      ) : (
        <>
          <UploadDrafts uploadPath={uploadPath} />
          <CreateDetailsAndUpload onPressNext={handleStep1Submit} isSaving={isSaving} />
        </>
      ))}

      {activeDraft && (
        <>
        <UploadCaptionsNotice />
        <CreateThumbnailWrapper
          key={activeDraft.id}
          livePeerAssetId={activeDraft.asset_id}
          videoAssetId={activeDraft.id}
          creatorAddress={address || undefined}
          onLeave={leaveDraft}
          onComplete={async (data: {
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
            livepeerAttestationId?: string;
          }) => {
            // If a new MeToken was created in this step, update our local state and the video asset
            let finalMeTokenId = creatorMeToken;
            if (data.createdMeToken?.id) {
              logger.debug("New MeToken created during upload:", data.createdMeToken);
              setCreatorMeToken(data.createdMeToken.id);
              finalMeTokenId = data.createdMeToken.id;

              // Update the video asset in DB to associate it with this new MeToken
              if (videoAsset?.id) {
                try {
                  await updateVideoAsset(videoAsset.id, {
                    creator_metoken_id: data.createdMeToken.id
                  } as any);
                  logger.debug("Updated video asset with new MeToken ID");
                } catch (err) {
                  logger.error("Failed to update video asset with new MeToken:", err);
                }
              }
            }

            if (data.livepeerAttestationId && videoAsset?.id) {
              try {
                await updateVideoAsset(videoAsset.id, {
                  livepeer_attestation_id: data.livepeerAttestationId,
                });
                logger.debug("Updated video asset with Livepeer attestation ID");
              } catch (err) {
                logger.error("Failed to update video asset with attestation ID:", err);
              }
            }

            if (!address) {
              toast.error("Wallet address is required.");
              return;
            }

            if (!videoAsset?.id) {
              toast.error("Video asset not found. Please try uploading again.");
              logger.error("Video asset is null or missing ID:", videoAsset);
              return;
            }

            const latestAsset = await getLivepeerAsset(activeDraft.asset_id);

            // Helper for timeouts
            const withTimeout = <T,>(promise: Promise<T>, ms: number, fallbackValue?: T): Promise<T | undefined> => {
              return Promise.race([
                promise,
                new Promise<T | undefined>((resolve) => setTimeout(() => resolve(fallbackValue), ms))
              ]);
            };

            // --- CREATE SPLIT CONTRACT (if collaborators exist) ---
            let splitsAddress: string | null = null;

            if (videoAsset && smartAccountClient) {
              try {
                if (hasCollaborators) {
                  toast.info("Creating revenue split contract...");
                  // 15s timeout for splits
                  const splitResult = await withTimeout(
                    createSplitForVideo(videoAsset.id, smartAccountClient),
                    15000
                  );

                  if (splitResult && splitResult.success && splitResult.splitAddress) {
                    splitsAddress = splitResult.splitAddress;
                    toast.success("Revenue split contract created!", {
                      description: `Split address: ${splitResult.splitAddress.slice(0, 10)}...`,
                    });
                  } else if (!splitResult) {
                    logger.warn("Split creation timed out");
                    toast.warning("Split creation timed out", {
                      description: "Video will be published without revenue splits.",
                    });
                  } else {
                    logger.error("Split creation failed:", splitResult.error);
                    toast.warning("Failed to create split contract", {
                      description: splitResult.error || "Split creation failed. Video will be published without splits.",
                    });
                    // Continue with publishing even if split creation fails
                  }
                }
              } catch (splitError) {
                logger.error("Error creating split contract:", splitError);
                toast.warning("Split creation error", {
                  description: "Video will be published without revenue splits. You can add them later.",
                });
                // Continue with publishing
              }
            }

            // --- PUBLISH LOGIC (Atomic Update with Split Address) ---
            // This is critical, no timeout wrapper here (or a long one if needed), but usually DB updates are fast
            const publishAuth = walletAuthHeadersToArgs(await getAuthHeaders());
            const updatedAsset = await updateVideoAsset(videoAsset.id, {
              thumbnailUri: data.thumbnailUri,
              status: "published",
              metadata_uri: latestAsset?.storage?.ipfs?.nftMetadata?.url || null,
              requires_metoken: data.meTokenConfig?.requireMeToken || false,
              metoken_price: data.meTokenConfig?.priceInMeToken || null,
              splits_address: splitsAddress, // Include split address in atomic update
            }, publishAuth);

            toast.success("Video uploaded and published successfully!");

            if (data.storyConfig?.registerIP && address) {
              try {
                const metadataURI = latestAsset?.storage?.ipfs?.nftMetadata?.url;
                const sourceVideoUrl = updatedAsset?.asset_id
                  ? `${window.location.origin}/discover/${encodeURIComponent(updatedAsset.asset_id)}`
                  : undefined;

                // Check if user already minted an NFT via NFTMintingStep
                if (data.nftMintResult?.tokenId && data.nftMintResult?.contractAddress) {
                  // User already minted an NFT - register the existing NFT on Story Protocol
                  logger.debug("Using existing NFT for Story Protocol registration:", data.nftMintResult);

                  // First, update the video asset with the NFT info
                  await updateVideoAsset(videoAsset.id, {
                    contract_address: data.nftMintResult.contractAddress,
                    token_id: data.nftMintResult.tokenId,
                    metadata_uri: metadataURI,
                  });

                  // Then register the existing NFT as an IP Asset
                  toast.info("Registering existing NFT as IP Asset on Story Protocol...");
                  const { registerVideoAsIPAsset } = await import("@/services/story-protocol");

                  const registrationResult = await registerVideoAsIPAsset(
                    {
                      ...updatedAsset,
                      contract_address: data.nftMintResult.contractAddress,
                      token_id: data.nftMintResult.tokenId,
                      metadata_uri: metadataURI,
                    } as VideoAsset,
                    address as `0x${string}`,
                    {
                      registerIP: true,
                      licenseTerms: data.storyConfig?.licenseTerms,
                      metadataURI: metadataURI,
                      sourceVideoUrl,
                    },
                    publishAuth,
                  );

                  if (registrationResult.success) {
                    toast.success("IP registered on Story Protocol!", {
                      description: registrationResult.ipId
                        ? `IP ID: ${registrationResult.ipId} | Token ID: ${data.nftMintResult.tokenId}`
                        : undefined,
                    });
                  } else {
                    toast.error(`Story Protocol registration failed: ${registrationResult.error}`);
                  }
                } else {
                  // No existing NFT - mint and register on Story Protocol in one transaction
                  toast.info("Minting NFT and registering IP on Story Protocol...");
                  const { mintAndRegisterVideoIP } = await import("@/services/story-protocol");
                  const licenseTermsWithUri = data.storyConfig?.licenseTerms
                    ? {
                        ...data.storyConfig.licenseTerms,
                        licenseTermsUri:
                          data.storyConfig.licenseTerms.licenseTermsUri ?? sourceVideoUrl,
                      }
                    : undefined;
                  const mintResult = await mintAndRegisterVideoIP(
                    updatedAsset as VideoAsset,
                    address as `0x${string}`,
                    metadataURI,
                    undefined, // collectionName - will use default
                    undefined, // collectionSymbol - will use default
                    licenseTermsWithUri,
                    publishAuth,
                  );

                  if (mintResult.success && mintResult.collectionAddress && mintResult.tokenId) {
                    // Set royalty recipient to split contract if available
                    const splitsAddress = updatedAsset?.splits_address
                      ? (updatedAsset.splits_address as `0x${string}`)
                      : undefined;

                    if (splitsAddress && smartAccountClient) {
                      try {
                        const { setTokenRoyaltyToSplit } = await import("@/lib/sdk/nft/royalty-service");
                        toast.info("Setting royalties to split contract...");

                        const royaltyResult = await setTokenRoyaltyToSplit(
                          smartAccountClient,
                          mintResult.collectionAddress,
                          mintResult.tokenId,
                          splitsAddress,
                          500 // Default 5% royalty
                        );

                        if (royaltyResult.success && royaltyResult.txHash) {
                          logger.debug("Royalty set to split contract:", royaltyResult.txHash);
                        } else {
                          logger.warn("Failed to set royalty to split:", royaltyResult.error);
                          toast.warning("Failed to set royalties to split contract", {
                            description: royaltyResult.error || "You can set this manually later",
                          });
                        }
                      } catch (royaltyError) {
                        logger.error("Error setting royalty to split:", royaltyError);
                        toast.warning("Error setting royalties to split contract", {
                          description: "You can set this manually later",
                        });
                      }
                    }

                    toast.success("NFT minted and IP registered on Story Protocol!", {
                      description: mintResult.ipId
                        ? `IP ID: ${mintResult.ipId} | Token ID: ${mintResult.tokenId}`
                        : undefined,
                    });
                  } else {
                    toast.error(`Story Protocol mint and register failed: ${mintResult.error}`);
                  }
                }
              } catch (storyError) {
                logger.error("Story Protocol registration error:", storyError);
                toast.error("Your video is published. Story Protocol registration failed.");
              }
            }

            // Navigate to Discover so the user can see their published video.
            // Wrapped defensively: the video is already live, so a navigation
            // hiccup must not surface a false "Failed to publish" toast.
            logger.debug("Redirecting to discover page...");
            try {
              router.replace("/discover");
            } catch (navError) {
              logger.error("Navigation to /discover failed:", navError);
            }

            // --- AUTO DEPLOY CONTENT COIN (optional, non-blocking) ---
            // Publish already succeeded above. Content Coin is experimental post-publish
            // work — failures must only soft-warn, never look like publish failed.
            // Content Coin auto-deploy is disabled while ticker collection is removed from upload.
            // Re-enable once a non-upload ticker source (e.g. meToken symbol) is wired.
            // if (finalMeTokenId && address && metadata?.ticker) {
            //   toast.info("Setting up Content Coin market in the background…");
            //   handleUploadSuccess(
            //     metadata.title,
            //     metadata.ticker,
            //     finalMeTokenId,
            //     address,
            //     livepeerAsset.playbackId
            //   ).catch((ccError) => {
            //     logger.error("Content Coin deployment error:", ccError);
            //     toast.warning("Video published — Content Coin market can be finished later", {
            //       description: "Your video is live. Market deploy is optional and did not block publish.",
            //     });
            //   });
            // }
          }}
        />
        </>
      )}
    </>
  );
};

export default HookMultiStepForm;
