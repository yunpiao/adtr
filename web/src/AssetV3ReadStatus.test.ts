import { afterEach, expect, it, vi } from "vitest";
import { computerAssetsV3API, retryComputerAssetsV3Read } from "./computer-assets-v3-api";
import { groupAssetsV3API, retryGroupAssetsV3Read } from "./group-assets-v3-api";
import { userAssetsV3API, retryUserAssetsV3Read } from "./user-assets-v3-api";

const q = {
  domainId: "synthetic",
  expectedRevision: "1", expectedCredentialRevision: "1",
  observationId: "obs", search: "", pageIdx: 1, pageSize: 10,
};
const objectGUID = "00000000-0000-0000-0000-000000000001";
const reads = [
  [(s: AbortSignal) => userAssetsV3API.list(q, 19, s), retryUserAssetsV3Read],
  [(s: AbortSignal) => userAssetsV3API.detail({ ...q, objectGUID }, 19, s), retryUserAssetsV3Read],
  [(s: AbortSignal) => groupAssetsV3API.list(q, 19, s), retryGroupAssetsV3Read],
  [(s: AbortSignal) => computerAssetsV3API.list(q, 19, s), retryComputerAssetsV3Read],
] as const;
afterEach(() => vi.unstubAllGlobals());

it.each([
  [401, "unauthenticated"], [403, "forbidden"], [404, "not_found"],
] as const)("does not retry HTTP %s when an asset GET has a malformed body", async (status, code) => {
  for (const [read, retry] of reads) {
    for (const body of [null, "<html>proxy error", "{}"]) {
      const fetcher = vi.fn().mockResolvedValue(new Response(body, { status }));
      vi.stubGlobal("fetch", fetcher);
      const failure: unknown = await read(new AbortController().signal).catch((e: unknown) => e);
      expect(failure).toMatchObject({ code, status });
      expect(retry(failure)).toBe(false);
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
  }
});

it("preserves structured reasons but uses status for automatic retry", async () => {
  for (const [read, retry] of reads) {
    for (const [status, code, shouldRetry] of [
      [403, "password_change_required", false],
      [403, "network", false],
      [503, "unavailable", true],
    ] as const) {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
        Response.json({ error: code }, { status }),
      ));
      const failure: unknown = await read(new AbortController().signal).catch((e: unknown) => e);
      expect(failure).toMatchObject({ code, status });
      expect(retry(failure)).toBe(shouldRetry);
    }
  }
});
