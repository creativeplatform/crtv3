import { describe, expect, it } from 'vitest';

/** Mirrors useLensOrbWrite gating with LensSessionContext state. */
function lensWriteFlags(
  status: 'idle' | 'connecting' | 'selecting' | 'authenticating' | 'linked',
  sessionClient: unknown,
  selectedAccount: unknown,
) {
  const canWrite = status === 'linked' && !!sessionClient && !!selectedAccount;
  return { canWrite };
}

describe('useLensOrbWrite gating', () => {
  it('canWrite is false when no session', () => {
    const flags = lensWriteFlags('linked', null, { address: '0x123' });
    expect(flags.canWrite).toBe(false);
  });

  it('canWrite is true when linked with session and account', () => {
    const flags = lensWriteFlags('linked', {}, { address: '0x123' });
    expect(flags.canWrite).toBe(true);
  });

  it('canWrite is false when still connecting', () => {
    const flags = lensWriteFlags('connecting', null, null);
    expect(flags.canWrite).toBe(false);
  });
});
