create table public.comment_tip_receipts (
  owner_id text not null,
  payer text not null check (payer ~ '^0x[0-9a-f]{40}$'),
  comment_id integer not null references public.video_comments(id) on delete cascade,
  video_asset_id integer not null,
  recipient text not null check (recipient ~ '^0x[0-9a-f]{40}$' and recipient <> payer),
  cents smallint not null check (cents between 1 and 5),
  reservation_id uuid not null default gen_random_uuid(),
  operation_id text check (length(operation_id) between 1 and 256),
  tx_hash text check (tx_hash ~ '^0x[0-9a-f]{64}$'),
  primary key (payer, comment_id)
);

create index comment_tip_receipts_comment_idx on public.comment_tip_receipts (comment_id);
create index comment_tip_receipts_owner_video_idx on public.comment_tip_receipts (owner_id, payer, video_asset_id);
create unique index comment_tip_receipts_pending_recipient_idx
  on public.comment_tip_receipts (payer, recipient) where tx_hash is null;
create unique index comment_tip_receipts_verified_transfer_idx
  on public.comment_tip_receipts (payer, recipient, tx_hash) where tx_hash is not null;

alter table public.comment_tip_receipts enable row level security;
revoke all on public.comment_tip_receipts from public, anon, authenticated;
grant select, insert, update, delete on public.comment_tip_receipts to service_role;
