import { describe, expect, it } from "vitest";
import {
  MEMBERSHIP_CHECKOUT_ENABLED,
  MEMBERSHIP_CHECKOUT_PAUSED_MESSAGE,
  isMembershipCheckoutEnabled,
} from "./membership-checkout";

describe("membership-checkout", () => {
  it("ships with checkout paused by default", () => {
    expect(MEMBERSHIP_CHECKOUT_ENABLED).toBe(false);
    expect(isMembershipCheckoutEnabled()).toBe(false);
  });

  it("exposes a short paused message", () => {
    expect(MEMBERSHIP_CHECKOUT_PAUSED_MESSAGE).toMatch(/temporarily paused/i);
  });
});