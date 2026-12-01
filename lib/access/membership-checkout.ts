/**
 * Reversible kill-switch for Unlock Creator / Professional / Brand pass checkout.
 * Set to `true` only after compromised Base locks are safe for new purchases.
 */
export const MEMBERSHIP_CHECKOUT_ENABLED = false;

export const MEMBERSHIP_CHECKOUT_PAUSED_MESSAGE =
  "Membership checkout is temporarily paused.";

export function isMembershipCheckoutEnabled(): boolean {
  return MEMBERSHIP_CHECKOUT_ENABLED;
}