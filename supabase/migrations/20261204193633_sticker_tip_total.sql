-- Sum the complete recorded ledger for one video or live stream.
-- This is a ledger total, not an onchain settlement check.
create or replace function public.get_sticker_tip_total_usdc(p_video_id text)
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select round(coalesce(sum(t.usdc_amount), 0), 6)::text
  from public.sticker_tips as t
  where t.video_id = p_video_id;
$$;

revoke execute on function public.get_sticker_tip_total_usdc(text)
  from public, anon, authenticated;
grant execute on function public.get_sticker_tip_total_usdc(text)
  to service_role;
