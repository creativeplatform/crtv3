import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { POST } from "./route";

const { authorize, getAllMemberships } = vi.hoisted(() => ({
  authorize: vi.fn(),
  getAllMemberships: vi.fn(),
}));

vi.mock("@/lib/middleware/platformApiAccess", () => ({
  requirePlatformApiAccess: authorize,
}));
vi.mock("@/lib/sdk/unlock/services", () => ({
  unlockService: { getAllMemberships },
}));

it("reports paused before authorizing a lookup or calling the legacy contracts", async () => {
  const request = new NextRequest("https://tv.creativeplatform.xyz/api/membership", {
    method: "POST",
    body: JSON.stringify({ address: "0x1111111111111111111111111111111111111111" }),
  });

  const response = await POST(request);

  expect(response.ok).toBe(true);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    status: "paused",
    code: "MEMBERSHIP_LOOKUP_PAUSED",
  });
  expect(authorize).not.toHaveBeenCalled();
  expect(getAllMemberships).not.toHaveBeenCalled();
});
