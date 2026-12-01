"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  OrbEventDayGroup,
  OrbFootballEvent,
  OrbEventGamesResponse,
} from "@/lib/songchain/song-cup/orb-event-types";
import { gameHasLivePeriod } from "@/lib/songchain/song-cup/predict-format";
import { logger } from "@/lib/utils/logger";

const LIVE_POLL_MS = 30_000;

export type SongCupGamesError = {
  /** Public data is still readable; this is a feature-specific upstream issue. */
  requiresToken: boolean;
  message: string;
};

export function useSongCupOrbGames() {
  const [event, setEvent] = useState<OrbFootballEvent | null>(null);
  const [dayGroups, setDayGroups] = useState<OrbEventDayGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<SongCupGamesError | null>(null);

  const fetchGames = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/song-cup/orb-event/games", {
        cache: "no-store",
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (res.status === 401 || body.requiresToken) {
          setError({
            requiresToken: true,
            message:
              body.error ||
              "Orb event games require a connected account. Public games are not available right now.",
          });
        } else {
          throw new Error(`HTTP ${res.status}`);
        }
        return;
      }

      const json = (await res.json()) as OrbEventGamesResponse;
      setEvent(json.data.event);
      setDayGroups(json.data.items ?? []);
    } catch (err) {
      logger.error("[useSongCupOrbGames] fetch failed:", err);
      setError({
        requiresToken: false,
        message: err instanceof Error ? err.message : "Failed to load games",
      });
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    setIsLoading(true);
    void fetchGames();
  }, [fetchGames]);

  const allGames = useMemo(
    () => dayGroups.flatMap((group) => group.games),
    [dayGroups],
  );

  const shouldPoll = useMemo(() => gameHasLivePeriod(allGames), [allGames]);

  useEffect(() => {
    if (!shouldPoll || error?.requiresToken) return;
    const id = window.setInterval(() => {
      void fetchGames();
    }, LIVE_POLL_MS);
    return () => window.clearInterval(id);
  }, [shouldPoll, fetchGames, error?.requiresToken]);

  return {
    event,
    dayGroups,
    isLoading,
    error,
    refetch: fetchGames,
  };
}
