import { afterEach, expect, it, vi } from "vitest";
import { readResourceGroupDetail, readResourceGroupList } from "./resource-api";

const id = "h2DY47E-cnrVvYb1vr3K9ocQ";
const row = { id, createTime: "2026-12-01T00:00:00Z", name: "组", mark: "", applyRoleCount: 0, datas: [] };
const page = { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 };

afterEach(() => vi.unstubAllGlobals());

async function read(mode: "list" | "detail", name: string, mark: string, status = 200) {
  const meta = { ...row, name, mark };
  const body = status === 200 ? (mode === "list" ? { metas: [meta], page, exhausted: true } : { meta }) : { error: "forbidden" };
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  const signal = new AbortController().signal;
  vi.stubGlobal("fetch", fetcher);
  try {
    const value = await (mode === "list" ? readResourceGroupList("", signal) : readResourceGroupDetail(id, signal));
    expect(value).toEqual(body);
  } finally {
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(mode === "list" ? "/api/resources/groups?" : "/api/resources/groups/detail?id=" + id, expect.objectContaining({ method: "GET", signal }));
  }
}

for (const mode of ["list", "detail"] as const) {
  it.each([
    ["empty name", "", ""],
    ["name over universal length limit", "x".repeat(257), ""],
    ["mark over character limit", "组", "🛠".repeat(501)],
    ["NUL in name", "组\0", ""],
    ["NUL in mark", "组", "tag\0"],
    ["lone surrogate in name", "\uD800", ""],
    ["lone surrogate in mark", "组", "\uDC00"],
  ])(mode + " rejects %s", async (_label, name, mark) => {
    await expect(read(mode, name, mark)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it.each([
    ["empty mark", "组", ""],
    ["exact ASCII name limit and astral mark limit", "x".repeat(256), "🛠".repeat(500)],
    ["no normalization or trimming of read text", "  e\u0301 ", "a\nb"],
  ])(mode + " preserves %s", async (_label, name, mark) => {
    await read(mode, name, mark);
  });

  it(mode + " preserves HTTP 403", async () => {
    await expect(read(mode, "", "\0", 403)).rejects.toMatchObject({ code: "forbidden", status: 403 });
  });
}
