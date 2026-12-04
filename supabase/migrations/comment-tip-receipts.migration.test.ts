import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const payer = "0x" + "1".repeat(40);
const recipient = "0x" + "2".repeat(40);
const hash = "0x" + "a".repeat(64);

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table public.video_comments (id integer primary key);
    insert into public.video_comments values (1), (2);
  `);
  await db.exec(readFileSync(new URL("./20261204212518_comment_tip_receipts.sql", import.meta.url), "utf8"));
}, 30_000);

afterAll(() => db.close());

it("allows one completed tip per wallet and comment while serializing pending tips to one author", async () => {
  const reserve = (commentId: number, owner: string) => db.query(
    `insert into public.comment_tip_receipts (owner_id, payer, recipient, comment_id, video_asset_id, cents)
     values ($1, $2, $3, $4, 1, 1)`,
    [owner, payer, recipient, commentId],
  );

  const attempts = await Promise.allSettled([reserve(1, "owner"), reserve(1, "owner")]);
  expect(attempts.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
  await expect(reserve(2, "owner")).rejects.toThrow(/pending_recipient_idx/);

  await db.query("update public.comment_tip_receipts set tx_hash = $1 where payer = $2 and comment_id = 1", [hash, payer]);
  await expect(reserve(1, "different-owner")).rejects.toThrow(/comment_tip_receipts_pkey/);
  await reserve(2, "owner");
  await expect(db.query(
    "update public.comment_tip_receipts set tx_hash = $1 where payer = $2 and comment_id = 2", [hash, payer],
  )).rejects.toThrow(/verified_transfer_idx/);
});

it("keeps payment history and reservations inaccessible to browser database roles", async () => {
  await db.exec("set role authenticated");
  try {
    await expect(db.query("select * from public.comment_tip_receipts")).rejects.toThrow(/permission denied/);
  } finally {
    await db.exec("reset role");
  }
  await db.exec("set role service_role");
  try {
    await expect(db.query("select count(*) from public.comment_tip_receipts")).resolves.toMatchObject({ rows: [{ count: expect.any(Number) }] });
  } finally {
    await db.exec("reset role");
  }
});
