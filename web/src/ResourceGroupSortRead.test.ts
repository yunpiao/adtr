import { afterEach, expect, it, vi } from "vitest";
import { readResourceGroupList } from "./resource-api";

const row = (id: string, createTime: string) => ({
  id, createTime, name: "Test", mark: "", applyRoleCount: 0, datas: [],
});
const old = row("id-z", "2026-12-01T00:00:00.010000001Z");
const recent = row("id-a", "2026-12-01T00:00:00.010000002Z");
const tieA = row("id-a", "2026-12-01T00:00:00.01Z");
const tieB = row("id-z", "2026-12-01T00:00:00.010000000Z");
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["default descending", "", [recent, old], true],
  ["explicit descending", "sort=false", [recent, old], true],
  ["explicit ascending", "sort=true", [old, recent], true],
  ["encoded ascending, equal instants", "s%6Frt=tr%75e", [tieB, tieA], true],
  ["default descending, equal instants", "", [tieA, tieB], true],
  ["wrong default direction", "", [old, recent], false],
  ["wrong explicit descending direction", "sort=false", [old, recent], false],
  ["wrong explicit ascending direction", "sort=true", [recent, old], false],
  ["duplicate sort", "sort=true&s%6Frt=false", [recent], false],
  ["invalid sort", "sort=TRUE", [recent], false],
  ["empty sort", "sort=", [], false],
] as const)("%s", async (_label, query, metas, accepted) => {
  // The count can be older than the SELECT: it must not control row ordering.
  const payload = { metas, page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 }, exhausted: true };
  const fetcher = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = readResourceGroupList(query, signal);
  if (accepted) await expect(result).resolves.toEqual(payload);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith("/api/resources/groups?" + query, expect.objectContaining({ method: "GET", signal }));
});

it("preserves an HTTP error before inspecting sort", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ error: "invalid_input" }, { status: 400 }));
  await expect(readResourceGroupList("sort=bogus", new AbortController().signal))
    .rejects.toMatchObject({ code: "invalid_input", status: 400 });
});
