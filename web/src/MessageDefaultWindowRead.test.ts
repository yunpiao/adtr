import { afterEach, expect, it, vi } from "vitest";
import { messageAPI } from "./message-api";
import { defaultMessageQuery } from "./message-query";
import { sampleSnapshot } from "./message-test-fixtures";

const confirmedAt = "2026-03-10T00:00:00.000000005Z";
const expiresAt = "2026-03-10T00:10:00.000000005Z";
const explicit = { start: "2026-01-01T00:00:00Z", end: "2026-02-01T00:00:00Z" };
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["includes the exact lower instant", "2026-03-03T00:00:00.000000005Z", {}, true],
  ["excludes one nanosecond before the lower instant", "2026-03-03T00:00:00.000000004Z", {}, false],
  ["includes one nanosecond before confirmation", "2026-03-10T00:00:00.000000004Z", {}, true],
  ["excludes the confirmation instant", "2026-03-10T00:00:00.000000005Z", {}, false],
  ["excludes a later instant", "2026-03-10T00:00:00.000000006Z", {}, false],
  ["does not apply the default to an explicit window", "2026-01-15T00:00:00Z", explicit, true],
  ["retains the explicit exclusive upper bound", explicit.end, explicit, false],
] as const)("%s", async (_label, occurredAt, inputs, accepted) => {
  const query = { ...defaultMessageQuery(), ...inputs };
  const base = sampleSnapshot();
  const result = { ...base, confirmedAt, expiresAt, items: [{ ...base.items[0], occurredAt }] };
  const fetcher = vi.fn(async () => Response.json(result));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  for (const [read, method, url] of [
    [() => messageAPI.query(query, "fixture-csrf", signal), "POST", "/api/messages/query"],
    [() => messageAPI.page(result, 0, signal, query), "GET", "/api/messages/page?resultId=result-1&offset=0&limit=20"],
  ] as const) {
    if (accepted) await expect(read()).resolves.toEqual(result);
    else await expect(read()).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledWith(url, expect.objectContaining({ method, signal }));
  }
});
