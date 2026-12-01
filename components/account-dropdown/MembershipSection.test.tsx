// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MembershipSection } from "./MembershipSection";

vi.mock("../../lib/context/MembershipContext", () => ({
  useMembershipContext: () => ({
    isVerified: false,
    hasMembership: false,
    isLoading: false,
    error: null,
    membershipDetails: [],
    walletAddress: "0x1111111111111111111111111111111111111111",
  }),
}));

vi.mock("@/lib/wallet/react", () => ({
  useUser: () => ({ address: "0x1111111111111111111111111111111111111111" }),
  useSmartAccountClient: () => ({ address: "0x1111111111111111111111111111111111111111" }),
}));

vi.mock("@/lib/hooks/accountkit/useModularAccount", () => ({
  default: () => ({ account: null }),
}));

vi.mock("@/components/auth/LoginWithEthereumButton", () => ({
  LoginWithEthereumButton: () => <div data-testid="login-button" />,
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, React });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("MembershipSection purchase CTA when checkout is paused", () => {
  it("does not render Buy Membership", async () => {
    await act(async () => {
      root.render(<MembershipSection />);
    });

    expect(container.querySelector('[data-testid="buy-membership-paused"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/Buy Membership/i);
  });
});