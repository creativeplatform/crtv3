-- Standalone script: add Orb/Lens columns to creator_profiles (existing databases) (required for Orb sign-in / link-orb API)
-- Run in Supabase Dashboard → SQL Editor if you see:
--   "Could not find the 'lens_account_id' column of 'creator_profiles' in the schema cache"
-- Canonical migration: supabase/migrations/20260519170000_add_orb_lens_to_creator_profiles.sql

ALTER TABLE public.creator_profiles
  ADD COLUMN IF NOT EXISTS orb_account_id TEXT,
  ADD COLUMN IF NOT EXISTS lens_account_id TEXT,
  ADD COLUMN IF NOT EXISTS lens_handle TEXT,
  ADD COLUMN IF NOT EXISTS lens_avatar_uri TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS creator_profiles_orb_account_id_key
  ON public.creator_profiles (orb_account_id)
  WHERE orb_account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS creator_profiles_lens_account_id_idx
  ON public.creator_profiles (lens_account_id)
  WHERE lens_account_id IS NOT NULL;

-- Case-insensitive unique index on linked Lens addresses (fails if duplicates exist).
DO $$
DECLARE
  dup_count INT;
BEGIN
  SELECT COUNT(*) INTO dup_count
  FROM (
    SELECT LOWER(lens_account_id)
    FROM public.creator_profiles
    WHERE lens_account_id IS NOT NULL
    GROUP BY LOWER(lens_account_id)
    HAVING COUNT(*) > 1
  ) d;

  IF dup_count > 0 THEN
    RAISE EXCEPTION 'Found % duplicate Lens address(es) in creator_profiles. Resolve them before applying the unique index.', dup_count;
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS creator_profiles_lens_account_id_key
      ON public.creator_profiles (LOWER(lens_account_id))
      WHERE lens_account_id IS NOT NULL;
  END IF;
END $$;

-- Atomic, verified-only profile linking function.
CREATE OR REPLACE FUNCTION public.link_lens_profile(
  p_owner_address text,
  p_lens_account_id text,
  p_lens_handle text,
  p_lens_avatar_uri text
)
RETURNS TABLE(
  out_owner_address text,
  out_lens_account_id text,
  out_lens_handle text,
  out_lens_avatar_uri text,
  out_updated_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_address text;
  v_lens_account_id text;
BEGIN
  v_owner_address := lower(p_owner_address);
  v_lens_account_id := lower(p_lens_account_id);

  IF EXISTS (
    SELECT 1 FROM public.creator_profiles AS cp
    WHERE cp.owner_address = v_owner_address
      AND cp.lens_account_id IS NOT NULL
      AND lower(cp.lens_account_id) IS DISTINCT FROM v_lens_account_id
  ) THEN
    RAISE EXCEPTION 'This Creative TV profile is already linked to a different Lens account.'
      USING ERRCODE = 'CLDIF';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.creator_profiles AS cp
    WHERE lower(cp.lens_account_id) = v_lens_account_id
      AND lower(cp.owner_address) IS DISTINCT FROM v_owner_address
  ) THEN
    RAISE EXCEPTION 'This Lens account is already linked to another Creative TV profile.'
      USING ERRCODE = 'CLLNS';
  END IF;

  RETURN QUERY
  INSERT INTO public.creator_profiles AS cp (owner_address, lens_account_id, lens_handle, lens_avatar_uri, updated_at)
  VALUES (v_owner_address, v_lens_account_id, p_lens_handle, p_lens_avatar_uri, now())
  ON CONFLICT (owner_address)
  DO UPDATE SET
    lens_account_id = EXCLUDED.lens_account_id,
    lens_handle = EXCLUDED.lens_handle,
    lens_avatar_uri = EXCLUDED.lens_avatar_uri,
    updated_at = EXCLUDED.updated_at
  WHERE cp.lens_account_id IS NULL
     OR lower(cp.lens_account_id) = v_lens_account_id
  RETURNING cp.owner_address, cp.lens_account_id,
            cp.lens_handle, cp.lens_avatar_uri,
            cp.updated_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'This Creative TV profile is already linked to a different Lens account.'
      USING ERRCODE = 'CLDIF';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.link_lens_profile(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.link_lens_profile(text, text, text, text) FROM anon;
REVOKE ALL ON FUNCTION public.link_lens_profile(text, text, text, text) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.link_lens_profile(text, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.link_lens_profile(text, text, text, text) TO postgres;

-- Protect Lens/Orb identity fields from direct client writes.
CREATE OR REPLACE FUNCTION public.protect_creator_profile_identities()
RETURNS TRIGGER AS $$
DECLARE
  jwt_role TEXT;
BEGIN
  jwt_role := COALESCE(
    current_setting('request.jwt.claims', true)::jsonb ->> 'role',
    ''
  );

  IF jwt_role IN ('service_role', 'postgres') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.orb_account_id IS NOT NULL
       OR NEW.lens_account_id IS NOT NULL
       OR NEW.lens_handle IS NOT NULL
       OR NEW.lens_avatar_uri IS NOT NULL THEN
      RAISE EXCEPTION 'Lens and Orb identity fields can only be set through verified server routes';
    END IF;
  ELSE
    IF OLD.orb_account_id IS DISTINCT FROM NEW.orb_account_id
       OR OLD.lens_account_id IS DISTINCT FROM NEW.lens_account_id
       OR OLD.lens_handle IS DISTINCT FROM NEW.lens_handle
       OR OLD.lens_avatar_uri IS DISTINCT FROM NEW.lens_avatar_uri THEN
      RAISE EXCEPTION 'Lens and Orb identity fields can only be updated through verified server routes';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS protect_creator_profile_identities_trigger
  ON public.creator_profiles;

CREATE TRIGGER protect_creator_profile_identities_trigger
  BEFORE INSERT OR UPDATE ON public.creator_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_creator_profile_identities();

COMMENT ON COLUMN public.creator_profiles.orb_account_id IS 'Orb sovereign account id from QR sign-in';
COMMENT ON COLUMN public.creator_profiles.lens_account_id IS 'Lens account address linked via Orb';
COMMENT ON COLUMN public.creator_profiles.lens_handle IS 'Lens username/handle for display';
COMMENT ON COLUMN public.creator_profiles.lens_avatar_uri IS 'Lens profile picture URI (ipfs/lens)';
