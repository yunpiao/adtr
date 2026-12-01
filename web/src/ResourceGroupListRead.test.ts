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
