// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { USDC_TOKEN_ADDRESSES } from "@/lib/contracts/USDCToken";
import { UsdcShortfall } from "@/components/wallet/funding/UsdcShortfall";
import SendTransaction from "./SendTransaction";

const wallet = vi.hoisted(() => ({
  address: "0x1111111111111111111111111111111111111111",
  chain: 8453,
  client: { sendUserOperation: vi.fn() },
  eth: vi.fn(),
  usdc: 3_000_000n,
}));

vi.mock("@/lib/wallet/react", () => ({
  useChain: () => ({ chain: { id: wallet.chain } }),
  useSmartAccountClient: () => wallet,
}));
vi.mock("@/lib/viem", () => ({
  getEthBalance: wallet.eth,
  getErc20Balance: async ({ token }: { token: string }) =>
    token === USDC_TOKEN_ADDRESSES.base ? wallet.usdc : 0n,
}));
vi.mock("@/lib/utils/logger", () => ({ logger: { debug: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/select", () => ({
  Select: ({ onValueChange }: { onValueChange: (value: string) => void }) => (
    <select onChange={event => onValueChange(event.target.value)}>
      <option>ETH</option><option>USDC</option><option>DAI</option>
    </select>
  ),
  SelectTrigger: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
  SelectValue: () => null,
}));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  wallet.address = "0x1111111111111111111111111111111111111111";
  wallet.chain = 8453;
  wallet.usdc = 3_000_000n;
  wallet.eth.mockReset().mockResolvedValue(0n);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function change(selector: string, value: string) {
  const field = container.querySelector(selector)!;
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!;
  act(() => {
    setter.call(field, value);
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}

describe("Base USDC shortfall", () => {
  it.each(["", "0", "2.999999", "3", "1e2", "3.0000001", "-1"])(
    "omits options for covered or invalid amounts (%s)", amount => {
      act(() => root.render(<UsdcShortfall amount={amount} balance="3" />));
      expect(container.innerHTML).toBe("");
    }
  );

  it("uses fixed market URLs and keeps the filled form intact on refresh", async () => {
    await act(async () => root.render(<SendTransaction />));
    const recipient = "0x2222222222222222222222222222222222222222";
    change("#recipient", recipient);
    change("#amount", "3.000001");
    expect(container.querySelector("details")).toBeNull();
    change("select", "USDC");
    expect(container.textContent).toContain("0.000001 more USDC on Base");
    expect(container.querySelector("details")!.open).toBe(false);
    const links = Array.from(container.querySelectorAll("a"));
    expect(links.map(a => a.href)).toEqual([
      "https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace",
      "https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket",
      "https://www.bitpont.com/bridge/evm-56/usdc/base/usdc/#bridgeTicket",
      "https://www.bitpont.com/bridge/evm-56/usdt/base/usdc/#bridgeTicket",
      "https://www.bitpont.com/bridge/evm-56/bnb/base/usdc/#bridgeTicket",
      "https://www.bitpont.com/bridge/arbitrum/usdc/base/usdc/#bridgeTicket",
      "https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket",
      "https://www.bitpont.com/bridge/polygon/usdc/base/usdc/#bridgeTicket",
      "https://www.bitpont.com/bridge/optimism/usdc/base/usdc/#bridgeTicket",
      "https://www.bitpont.com/bridge/avalanche/usdc/base/usdc/#bridgeTicket",
    ]);
    for (const link of links) expect(link.rel).toBe("noopener noreferrer");

    wallet.usdc = 3_000_001n;
    const refresh = Array.from(container.querySelectorAll("button")).find(b => b.textContent === "Refresh balance")!;
    await act(async () => refresh.click());
    expect(container.querySelector("details")).toBeNull();
    expect(container.querySelector<HTMLInputElement>("#amount")!.value).toBe("3.000001");
    expect(container.querySelector<HTMLInputElement>("#recipient")!.value).toBe(recipient);
    expect(wallet.client.sendUserOperation).not.toHaveBeenCalled();
  });

  it("never treats a failed balance request as zero", async () => {
    wallet.eth.mockRejectedValueOnce(new Error("offline"));
    await act(async () => root.render(<SendTransaction />));
    change("select", "USDC");
    change("#amount", "4");
    expect(container.textContent).toContain("Balance unavailable");
    expect(container.querySelector("details")).toBeNull();
  });

  it("ignores an older balance that finishes after the account changes", async () => {
    let finish!: (value: bigint) => void;
    wallet.eth.mockReturnValueOnce(new Promise<bigint>(resolve => { finish = resolve; }));
    await act(async () => root.render(<SendTransaction />));
    change("select", "USDC");
    change("#amount", "4");
    expect(container.textContent).toContain("Checking balance");
    expect(container.querySelector("details")).toBeNull();
    wallet.address = "0x3333333333333333333333333333333333333333";
    await act(async () => root.render(<SendTransaction />));
    expect(container.textContent).toContain("1 more USDC on Base");
    wallet.usdc = 20_000_000n;
    await act(async () => finish(0n));
    expect(container.textContent).toContain("1 more USDC on Base");
    expect(wallet.client.sendUserOperation).not.toHaveBeenCalled();
  });

  it("does not offer Base funding on another chain or for DAI", async () => {
    wallet.chain = 10;
    await act(async () => root.render(<SendTransaction />));
    change("select", "USDC");
    change("#amount", "10");
    expect(container.querySelector("details")).toBeNull();
    wallet.chain = 8453;
    change("select", "DAI");
    expect(container.querySelector("details")).toBeNull();
  });
});
