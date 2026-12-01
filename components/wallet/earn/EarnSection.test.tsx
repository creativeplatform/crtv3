// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";

vi.mock("@privy-io/react-auth", () => ({
  usePrivy: vi.fn(),
}));

vi.mock("@/components/ui/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import { usePrivy } from "@privy-io/react-auth";
import { EarnSection } from "./EarnSection";

const positionPayload = {
  position: {
    assetsInVault: "0",
    assetsInVaultFormatted: "0",
    totalDeposited: "0",
    totalWithdrawn: "0",
    earnedYield: "0",
    earnedYieldFormatted: "0",
    sharesInVault: "0",
    assetSymbol: "USDC",
    assetDecimals: 6,
  },
  embeddedWallet: {
    walletId: "wallet-1",
    address: "0x1111111111111111111111111111111111111111",
    usdcBalance: "1000000",
  },
};

const vaultPayload = {
  vault: {
    id: "vault-1",
    name: "Test Vault",
    provider: "morpho",
    userApyPercent: "5.0",
    tvlUsd: 1_000_000,
    availableLiquidityUsd: 500_000,
    totalRewardsAprPercent: "0",
    adminWalletId: null,
    adminWalletAddress: null,
    assetSymbol: "USDC",
    assetDecimals: 6,
  },
};

type PositionPayload = {
  position: typeof positionPayload.position;
  embeddedWallet: { walletId: string; address: string; usdcBalance: string | null };
  balanceError?: string;
};

function mockFetchResponses(vaultStatus: number, loadPosition: () => PositionPayload = () => positionPayload) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: Parameters<typeof fetch>[0]) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/earn/vault")) {
        if (vaultStatus === 503) {
          return new Response(JSON.stringify({ error: "Earn is not configured" }), {
            status: 503,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(JSON.stringify(vaultPayload), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/earn/position")) {
        return new Response(JSON.stringify(loadPosition()), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }),
  );
}

async function renderEarnSection() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  await act(async () => {
    root.render(<EarnSection isVisible />);
  });
  await act(async () => {
    await Promise.resolve();
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("EarnSection vault availability", () => {
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.mocked(usePrivy).mockReturnValue({
      authenticated: true,
      getAccessToken: vi.fn().mockResolvedValue("test-token"),
    } as ReturnType<typeof usePrivy>);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("shows unavailable state without Deposit or Withdraw when vault returns 503", async () => {
    mockFetchResponses(503);
    const { container, unmount } = await renderEarnSection();

    await act(async () => {
      await Promise.resolve();
    });

    const text = container.textContent ?? "";
    const buttonLabels = Array.from(container.querySelectorAll("button")).map(
      (el) => el.textContent?.trim() ?? "",
    );
    expect(text).toMatch(/Earn unavailable right now/i);
    expect(container.querySelector('[data-testid="earn-unavailable"]')).not.toBeNull();
    expect(buttonLabels.some((label) => label.includes("Deposit"))).toBe(false);
    expect(buttonLabels.some((label) => label.includes("Withdraw"))).toBe(false);

    unmount();
  });

  it("shows Deposit and Withdraw when vault returns 200", async () => {
    mockFetchResponses(200);
    const { container, unmount } = await renderEarnSection();

    await act(async () => {
      await Promise.resolve();
    });

    const buttonLabels = Array.from(container.querySelectorAll("button")).map(
      (el) => el.textContent?.trim() ?? "",
    );
    expect(buttonLabels.some((label) => label.includes("Deposit"))).toBe(true);
    expect(buttonLabels.some((label) => label.includes("Withdraw"))).toBe(true);
    expect(container.querySelector('[data-testid="earn-unavailable"]')).toBeNull();

    unmount();
  });

  it("keeps the vault position and withdrawals available while retrying the wallet balance", async () => {
    const position = { ...positionPayload.position, assetsInVault: "1000000", assetsInVaultFormatted: "1" };
    const message = "Unable to load your USDC balance. Please try again shortly.";
    const readPosition = vi.fn<() => PositionPayload>(() => ({ ...positionPayload, position })).mockReturnValueOnce({
      position,
      embeddedWallet: { ...positionPayload.embeddedWallet, usdcBalance: null },
      balanceError: message,
    });
    mockFetchResponses(200, readPosition);
    const { container, unmount } = await renderEarnSection();
    const button = (label: string) => Array.from(container.querySelectorAll("button"))
      .find((element) => element.textContent?.trim() === label);

    expect(container.textContent).toContain("In vault1 USDC");
    expect(container.textContent).toContain("Available to deposit: — USDC");
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(message);
    expect(button("Deposit")?.disabled).toBe(true);
    expect(button("Withdraw")?.disabled).toBe(false);

    await act(async () => button("Retry")?.click());
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(container.textContent).toContain("Available to deposit: 1 USDC");
    expect(button("Deposit")?.disabled).toBe(false);
    unmount();
  });
});
