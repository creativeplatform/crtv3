import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

function linkOrbRequest(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/creator-profiles/link-orb', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('link-orb POST (legacy)', () => {
  it('returns 410 Gone with guidance to use link-lens', async () => {
    const response = await POST(
      linkOrbRequest({
        accessToken: 'legacy-token',
        owner_address: '0xcccccccccccccccccccccccccccccccccccccccc',
      }),
    );
    const json = await response.json();

    expect(response.status).toBe(410);
    expect(json.success).toBe(false);
    expect(json.error).toContain('link-lens');
  });
});
