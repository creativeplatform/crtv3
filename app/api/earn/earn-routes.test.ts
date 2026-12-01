import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EARN_BALANCE_UNAVAILABLE } from "@/lib/earn/balance.server";
import { GET } from "./position/route";
import { POST } from "./deposit/route";

const embeddedWallet = { walletId: "authenticated-wallet", address: "0x1111111111111111111111111111111111111111" };
const position = { assetsInVault: "1000000" };
const getBalance = vi.fn();
const getPosition = vi.fn();
const deposit = vi.fn();

vi.mock("@/lib/middleware/platformApiAccess", () => ({
  requirePlatformApiAccess: async () => ({ allowed: true }),
}));
vi.mock("@/lib/auth/privy-server-auth", () => ({
  requirePrivyAuth: async () => ({ embeddedWallet, accessToken: "test-token" }),
}));
vi.mock("@/lib/sdk/privy/config", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/sdk/privy/config")>(),
  isEarnConfigured: () => true,
}));
vi.mock("@/lib/sdk/privy/earn", () => ({
  fetchVaultPosition: (...args: unknown[]) => getPosition(...args),
  depositToVault: (...args: unknown[]) => deposit(...args),
}));
vi.mock("@/lib/sdk/privy/client", () => ({
  getPrivyClient: () => ({ wallets: () => ({ balance: { get: getBalance } }) }),
}));

describe("Earn wallet balance handling", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getPosition.mockResolvedValue(position);
  });

  it("returns the vault position even when the available wallet balance cannot be read", async () => {
    getBalance.mockRejectedValue(new Error("Private provider details"));
    const response = await GET(new NextRequest("http://localhost/api/earn/position"));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({
      position,
      embeddedWallet: { ...embeddedWallet, usdcBalance: null },
      balanceError: EARN_BALANCE_UNAVAILABLE,
    });
    expect(getPosition).toHaveBeenCalledWith(embeddedWallet.walletId);
    expect(getBalance.mock.calls[0][0]).toBe(embeddedWallet.walletId);
  });

  it("requires a confirmed wallet balance before submitting a deposit", async () => {
    getBalance.mockRejectedValue(new Error("Private provider details"));
    const response = await POST(new NextRequest("http://localhost/api/earn/deposit", {
      method: "POST",
      body: JSON.stringify({ amount: "1", walletId: "untrusted-wallet" }),
    }));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: EARN_BALANCE_UNAVAILABLE });
    expect(getBalance.mock.calls[0][0]).toBe(embeddedWallet.walletId);
    expect(deposit).not.toHaveBeenCalled();
  });
});
