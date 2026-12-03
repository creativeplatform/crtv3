import { Src } from "@livepeer/react";
import { LIVEPEER_HERO_PLAYBACK_ID } from "../../../context/context";
import { getDetailPlaybackSource } from "./useDetailPlaybackSources";
import { logger } from '@/lib/utils/logger';

export type HeroPlaybackSource = {
  src: Src[];
  playbackId: string;
};

/**
 * Resolves playback sources for the homepage hero intro video.
 * Uses the static LIVEPEER_HERO_PLAYBACK_ID from context — not the app video library —
 * so the hero keeps working if the asset is removed from Supabase.
 */
export const getHeroPlaybackSource = async (): Promise<HeroPlaybackSource | null> => {
  try {
    const playbackId = LIVEPEER_HERO_PLAYBACK_ID;
    const src = await getDetailPlaybackSource(playbackId);
    if (!src?.length) {
      return null;
    }
    return { src, playbackId };
  } catch (error) {
    logger.error("Error fetching hero playback source:", error);
    return null;
  }
};
