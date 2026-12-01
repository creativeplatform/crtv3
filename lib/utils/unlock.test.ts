import { describe, expect, it } from "vitest";
import { LOCK_ADDRESSES } from "@/lib/sdk/unlock/services";
import {
  generateCheckoutUrlWithReferrer,
  getDefaultPaywallConfig,
  getUnlockPaywallCheckoutUrl,
} from "./unlock";

const REFERRER = "0x1111111111111111111111111111111111111111" as const;

describe("unlock checkout helpers when membership checkout is paused", () => {
  it("does not return hosted Unlock checkout URLs", () => {
    expect(getUnlockPaywallCheckoutUrl()).toBe("");
    expect(getUnlockPaywallCheckoutUrl(REFERRER)).toBe("");
    expect(generateCheckoutUrlWithReferrer(REFERRER)).toBe("");
    expect(generateCheckoutUrlWithReferrer(REFERRER, "https://example.com")).toBe("");
  });

  it("keeps default paywall lock config for read-only callers", () => {
    const config = getDefaultPaywallConfig();
    expect(Object.keys(config.locks)).toEqual(
      expect.arrayContaining([
        LOCK_ADDRESSES.BASE_CREATIVE_PASS,
        LOCK_ADDRESSES.BASE_CREATIVE_PASS_2,
        LOCK_ADDRESSES.BASE_CREATIVE_PASS_3,
      ]),
    );
  });
});