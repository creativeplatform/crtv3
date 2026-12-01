"use server";

import { verifyWalletAuthArgs, type WalletAuthArgs } from "@/lib/auth/require-wallet";
import { createServiceClient } from "@/lib/sdk/supabase/service";

export type UploadDraft = {
  id: number;
  asset_id: string;
  creator_id: string;
  title: string;
  creator_metoken_id: string | null;
};

async function ownedUploadDrafts(auth: WalletAuthArgs) {
  const { address } = await verifyWalletAuthArgs(auth);
  const db = createServiceClient();
  const query = db.from("video_assets")
    .select("id, asset_id, creator_id, title, creator_metoken_id")
    .ilike("creator_id", address)
    .eq("status", "draft")
    .eq("source_type", "Upload");
  return { db, query };
}

export async function listUploadDrafts(auth: WalletAuthArgs): Promise<UploadDraft[]> {
  const { query } = await ownedUploadDrafts(auth);
  const { data, error } = await query.order("id", { ascending: false }).limit(50);
  if (error) throw new Error("Could not load upload drafts");
  return data ?? [];
}

export async function getUploadDraft(auth: WalletAuthArgs, id: number) {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const { db, query } = await ownedUploadDrafts(auth);
  const { data, error } = await query.eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load upload draft");
  if (!data) return null;

  const { data: collaborators, error: collaboratorsError } = await db.from("video_collaborators")
    .select("video_id").eq("video_id", data.id).limit(1);
  if (collaboratorsError) throw new Error("Could not load draft collaborators");

  return { draft: data as UploadDraft, hasCollaborators: Boolean(collaborators?.length) };
}
