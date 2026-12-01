// @vitest-environment jsdom

import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MembershipCheckoutPausedNotice } from "./MembershipCheckoutPausedNotice";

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

describe("MembershipCheckoutPausedNotice", () => {
  it("renders the paused message while checkout is disabled", async () => {
    await act(async () => {
      root.render(<MembershipCheckoutPausedNotice />);
    });

    expect(container.querySelector('[data-testid="membership-checkout-paused"]')).not.toBeNull();
    expect(container.textContent).toMatch(/temporarily paused/i);
  });
});

describe("MembershipHome purchase userOp guard", () => {
  it("requires checkout enabled before submitMembershipPurchaseUserOperation path", () => {
    const src = readFileSync(
      resolve(process.cwd(), "components/memberships/MembershipHome.tsx"),
      "utf-8",
    );
    expect(src).toMatch(/if \(!checkoutEnabled \|\| !selectedTier \|\| !address\) return;/);
    expect(src).toMatch(/if \(!checkoutEnabled\) \{\s*return;\s*\}/);
    expect(src).toMatch(
      /checkoutEnabled && isPurchaseModalOpen && selectedTier/,
    );
  });
});