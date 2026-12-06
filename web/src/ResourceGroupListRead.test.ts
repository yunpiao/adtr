import { afterEach, describe, expect, it, vi } from "vitest";
import { readResourceGroupList } from "./resource-api";

const group = {
  id: "synthetic-group",
  name: "Test group",
  mark: "",
  applyRoleCount: 0,
  createTime: "2026-12-01T00:00:00Z",
  datas: [{ appName: "ad", resources: ["synthetic-domain"] }],
};
const envelope = {
  page: { pageIdx: 2, pageSize: 20, total: 21, totalPage: 2 },
  metas: [group],
  exhausted: true,
};
const query = "pageIdx=2&pageSize=20&name=Test%25_&sort=false";

afterEach(() => vi.unstubAllGlobals());

describe("resource group list reads", () => {
  it.each<[string, unknown]>([
    ["wrong page", { ...envelope, page: { ...envelope.page, pageIdx: 1 } }],
    ["duplicate IDs", { ...envelope, metas: [group, group] }],
    ["unusable data", { ...envelope, metas: null }],
  ])("rejects %s before rendering", async (_, payload) => {
    vi.stubGlobal("fetch", async () => Response.json(payload));
    await expect(
      readResourceGroupList(query, new AbortController().signal),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("preserves the exact query, valid payload and abort signal", async () => {
    const fetcher = vi.fn(async () => Response.json(envelope));
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;

    await expect(readResourceGroupList(query, signal)).resolves.toEqual(
      envelope,
    );
    expect(fetcher).toHaveBeenCalledWith(
      "/api/resources/groups?" + query,
      expect.objectContaining({ method: "GET", signal }),
    );
  });
});

describe("resource group page metadata", () => {
  it.each([
    ["numbered read shrinks after count", "pageIdx=2", 2, 20, 21, 2, 0, false, true],
    ["numbered read grows after count", "", 1, 20, 0, 0, 1, true, true],
    ["numbered read past the count", "pageIdx=1000000&pageSize=100", 1000000, 100, 2, 1, 0, true, true],
    ["ascending literal filter is forwarded", "name=A%25_&sort=true", 1, 20, 2, 1, 1, false, true],
    ["Go-compatible signed/zero-padded values", "pageIdx=%2B0002&pageSize=020", 2, 20, 21, 2, 1, true, true],
    ["all read is bounded and can shrink", "pageSize=-1", 1, -1, 1000, 1, 1, false, true],
    ["all read with empty count", "pageSize=-1", 1, -1, 0, 0, 0, true, true],
    ["lying totalPage", "", 1, 20, 1, 2, 1, true, false],
    ["lying exhausted despite short page", "pageIdx=2", 2, 20, 21, 2, 0, true, false],
    ["above the row limit", "pageSize=1", 1, 1, 2, 2, 2, true, false],
    ["all read count above the limit", "pageSize=-1", 1, -1, 1001, 2, 1, false, false],
    ["all read with page 2", "pageIdx=2&pageSize=-1", 2, -1, 2, 1, 0, true, false],
    ["duplicated paging key", "pageIdx=1&page%49dx=2", 1, 20, 1, 1, 1, true, false],
    ["empty pageIdx", "pageIdx=", 0, 20, 1, 1, 1, true, false],
    ["fractional notation", "pageSize=20.0", 1, 20, 1, 1, 1, true, false],
    ["scientific notation", "pageSize=2e1", 1, 20, 1, 1, 1, true, false],
    ["blank prefix", "pageIdx=+1", 1, 20, 1, 1, 1, true, false],
    ["page outside accepted bounds", "pageIdx=1000001", 1000001, 20, 0, 0, 0, true, false],
    ["size outside accepted bounds", "pageSize=101", 1, 101, 1, 1, 1, true, false],
  ] as const)("%s", async (_label, query, pageIdx, pageSize, total, totalPage, count, exhausted, accepted) => {
    const value = {
      page: { pageIdx, pageSize, total, totalPage },
      exhausted,
      metas: Array.from({ length: count }, (_, i) => ({ ...group, id: `synthetic-${i}` })),
    };
    const signal = new AbortController().signal;
    const fetcher = vi.fn(async () => Response.json(value));
    vi.stubGlobal("fetch", fetcher);
    const read = readResourceGroupList(query, signal);
    if (accepted) await expect(read).resolves.toEqual(value);
    else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      "/api/resources/groups?" + query,
      expect.objectContaining({ method: "GET", signal }),
    );
  });

  it("preserves server rejection before checking paging metadata", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "result_too_large" }, { status: 422 }));
    await expect(readResourceGroupList("pageSize=-1", new AbortController().signal))
      .rejects.toMatchObject({ code: "result_too_large", status: 422 });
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
  const value = { ...envelope, metas: [{ ...group, datas }] };
  vi.stubGlobal("fetch", async () => Response.json(value));
  const result = readResourceGroupList(query, new AbortController().signal);
  if (accepted) await expect(result).resolves.toEqual(value);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});
