import { afterEach, expect, it, vi } from "vitest";
import { operationAccountAPI } from "./operation-account-api";

const signal = new AbortController().signal;
const value = {
  page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 },
  List: [],
  exhausted: true,
};
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["unknown key", "x=1"],
  ["missing key", "=1"],
  ["literal semicolon", "filterKeyword=a;b"],
  ["bad escape", "filterKeyword=%ZZ"],
  ["bad UTF-8", "filterKeyword=%FF"],
  ["unsafe leading question mark", "?filterKeyword=ab"],
  ["raw query cap", "&".repeat(32769)],
  ["duplicate keyword", "filterKeyword=a&filter%4Beyword=a"],
  ["NUL keyword", "filterKeyword=%00"],
  ["keyword rune budget", "filterKeyword=" + "a".repeat(51)],
  ["unsupported status", "filterStatus=active"],
  ["plaintext", "isPlaintext=1"],
  ["noncanonical plaintext", "isPlaintext=00"],
  ["duplicate plaintext", "isPlaintext=0&isPlaintext=0"],
  ["empty domain", "filterDomain="],
  ["domain no dot", "filterDomain=localhost"],
  ["domain trailing newline", "filterDomain=a.example%0A"],
  ["not a domain", "filterDomain=192.0.2.1"],
  ["domain list cap", Array.from({ length: 101 }, (_, i) => "filterDomain=a" + i + ".example").join("&")],
])("rejects unexpected 2xx for %s", async (_label, query) => {
  const fetcher = vi.fn(() => Promise.resolve(Response.json(value)));
  vi.stubGlobal("fetch", fetcher);
  await expect(operationAccountAPI.list(query, signal)).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith("/api/operation-accounts?" + query, expect.objectContaining({ method: "GET", signal }));
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each([
  "",
  "&&",
  "isPlaintext=0",
  "filterKeyword",
  "filterKeyword=%EF%BF%BD%3B+",
  "filterKeyword=" + encodeURIComponent("😀".repeat(50)),
  "filterDomain=01.2.3.4&filterDomain=1000.2.3.4",
  Array.from({ length: 101 }, (_, i) => "filterDomain=" + (i % 2 ? "A.Example." : "a.example")).join("&"),
])("accepts existing list queries: %s", async (query) => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json(value))));
  await expect(operationAccountAPI.list(query, signal)).resolves.toEqual(value);
});

it.each([
  [400, "invalid_input", "filterKeyword=%ZZ"],
  [422, "unsupported_status_filter", "filterStatus=active"],
  [422, "plaintext_unavailable", "isPlaintext=1"],
  [403, "forbidden", "isPlaintext=1"],
] as const)("retains server status %s / %s", async (status, code, query) => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(Response.json({ error: code }, { status }))));
  await expect(operationAccountAPI.list(query, signal)).rejects.toMatchObject({ code, status });
});
