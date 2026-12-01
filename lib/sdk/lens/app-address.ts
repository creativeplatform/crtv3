import { evmAddress } from '@lens-protocol/types';
import { isAddress } from 'viem';

export function getLensSessionAppAddress() {
  const address = process.env.NEXT_PUBLIC_LENS_APP_ADDRESS?.trim().toLowerCase();
  return address && isAddress(address) ? evmAddress(address) : null;
}
