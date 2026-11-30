import { beforeEach, describe, expect, it, vi } from "vitest";
import { EARN_BALANCE_UNAVAILABLE, getEarnUsdcBalance } from "./balance.server";

const getWalletBalance = vi.fn();

vi.mock("@/lib/sdk/privy/client", () => ({
  getPrivyClient: () => ({ wallets: () => ({ balance: { get: getWalletBalance } }) }),
}));

const baseUsdc = { asset: "usdc", chain: "base", raw_value: "2500000", raw_value_decimals: 6 };

describe("Earn server USDC balance", () => {
  beforeEach(() => {
    getWalletBalance.mockReset();
  });

  it("reads native Base USDC using the Privy wallet ID", async () => {
    getWalletBalance.mockResolvedValue({
      balances: [
        { ...baseUsdc, asset: "usdc.e", raw_value: "10" },
        { ...baseUsdc, chain: "ethereum", raw_value: "100" },
        baseUsdc,
      ],
    });

    expect(await getEarnUsdcBalance("wallet-1")).toBe(2_500_000n);
    expect(getWalletBalance).toHaveBeenCalledWith(
      "wallet-1", { asset: "usdc", chain: "base" }, { timeout: 10_000, maxRetries: 0 },
    );
  });

  it("returns zero only when Privy reports a zero balance", async () => {
    getWalletBalance.mockResolvedValue({ balances: [{ ...baseUsdc, raw_value: "0" }] });
    expect(await getEarnUsdcBalance("wallet-1")).toBe(0n);
  });

  it.each([
    { balances: [] },
    { balances: [{ ...baseUsdc, raw_value_decimals: 18 }] },
    { balances: [{ ...baseUsdc, raw_value: "" }] },
    { balances: [{ ...baseUsdc, raw_value: "-1" }] },
  ])("reports an unavailable balance for missing or invalid data (%j)", async (payload) => {
    getWalletBalance.mockResolvedValue(payload);
    await expect(getEarnUsdcBalance("wallet-1")).rejects.toThrow(EARN_BALANCE_UNAVAILABLE);
  });

  it("reports a provider failure without exposing response details", async () => {
    getWalletBalance.mockRejectedValue(new Error("Provider response contains wallet metadata"));
    await expect(getEarnUsdcBalance("wallet-1")).rejects.toThrow(new Error(EARN_BALANCE_UNAVAILABLE));
  });
});
