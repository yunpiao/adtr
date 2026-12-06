import { afterEach, describe, expect, it, vi } from "vitest";
import { readResourceGroupDetail } from "./resource-api";

const meta = {
  id: "Group_A",
  name: "SyntheticGroup",
  mark: "",
  datas: [],
  applyRoleCount: 0,
  createTime: "2026-10-01T00:00:00Z",
};

afterEach(() => vi.unstubAllGlobals());

function read(id: string, payload: unknown, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(payload, { status }));
  vi.stubGlobal("fetch", fetcher);
  const result = readResourceGroupDetail(id, signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    `/api/resources/groups/detail?id=${encodeURIComponent(id)}`,
    expect.objectContaining({ method: "GET", signal }),
  );
  return result;
}

describe("resource group detail identity", () => {
  it("returns the same requested group without transforming metadata", async () => {
    await expect(read(meta.id, { meta })).resolves.toEqual({ meta });
  });

  it("rejects a successful result for another group", async () => {
    await expect(read(meta.id, { meta: { ...meta, id: "Group_B" } }))
      .rejects.toMatchObject({ code: "invalid_response" });
  });

  it("does not case-fold group IDs", async () => {
    await expect(read(meta.id, { meta: { ...meta, id: "group_a" } }))
      .rejects.toMatchObject({ code: "invalid_response" });
  });

  it("rejects a successful result with no group identifier", async () => {
    await expect(read(meta.id, { meta: null }))
      .rejects.toMatchObject({ code: "invalid_response" });
  });

  it("keeps an actual AD membership list", async () => {
    const populated = {
      ...meta,
      datas: [{ appName: "ad", resources: ["domain-a", "domain-b"] }],
    };
    await expect(read(meta.id, { meta: populated })).resolves.toEqual({
      meta: populated,
    });
  });

  it("rejects an unusable detail even when its ID matches", async () => {
    for (const invalid of [
      { id: meta.id },
      { ...meta, datas: null },
      { ...meta, datas: [null] },
      { ...meta, datas: [{ appName: "ad", resources: [17] }] },
      { ...meta, applyRoleCount: -1 },
    ]) {
      await expect(read(meta.id, { meta: invalid })).rejects.toMatchObject({
        code: "invalid_response",
      });
    }
  });

  it("preserves forbidden and not-found responses", async () => {
    await expect(read(meta.id, { error: "forbidden" }, 403))
      .rejects.toMatchObject({ code: "forbidden", status: 403 });
    await expect(read(meta.id, { error: "not_found" }, 404))
      .rejects.toMatchObject({ code: "not_found", status: 404 });
  });
});

it.each([
  ["zero buckets", [], true],
  ["one member bucket", [{ appName: "ad", resources: ["Case.A", "case.a"] }], true],
  ["an empty bucket instead of no bucket", [{ appName: "ad", resources: [] }], false],
  ["more than one AD bucket", [
    { appName: "ad", resources: ["a"] },
    { appName: "ad", resources: ["b"] },
  ], false],
  ["duplicate domain IDs in the bucket", [{ appName: "ad", resources: ["same", "same"] }], false],
] as const)("validates returned membership projection: %s", async (_name, datas, accepted) => {
  const value = { ...meta, datas };
  const result = read(meta.id, { meta: value });
  if (accepted) await expect(result).resolves.toEqual({ meta: value });
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});
