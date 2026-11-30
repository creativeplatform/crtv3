import { USDC_TOKEN_DECIMALS } from "@/lib/contracts/USDCToken";
import { getPrivyClient } from "@/lib/sdk/privy/client";
import { EARN_CLAIM_CHAIN } from "@/lib/sdk/privy/config";

export const EARN_BALANCE_UNAVAILABLE = "Unable to load your USDC balance. Please try again shortly.";

/** Read native Base USDC from the same authenticated Privy wallet used for Earn. */
export async function getEarnUsdcBalance(walletId: string): Promise<bigint> {
  try {
    const { balances } = await getPrivyClient().wallets().balance.get(
      walletId,
      { asset: "usdc", chain: EARN_CLAIM_CHAIN },
      { timeout: 10_000, maxRetries: 0 },
    );
    const balance = balances.find(({ asset, chain }) => asset === "usdc" && chain === EARN_CLAIM_CHAIN);
    if (
      balance?.raw_value_decimals === USDC_TOKEN_DECIMALS &&
      typeof balance.raw_value === "string" && /^\d+$/.test(balance.raw_value)
    ) {
      return BigInt(balance.raw_value);
    }
  } catch {
    // Keep provider response details and wallet identifiers out of the client error.
  }

  throw new Error(EARN_BALANCE_UNAVAILABLE);
}
