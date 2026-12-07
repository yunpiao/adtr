import { afterEach, expect, it, vi } from "vitest";
import { readAssociatedResourceRoles } from "./resource-api";

const group = "h2DY47E-cnrVvYb1vr3K9ocQ";
const custom = "m8DY47E-cnrVvYb1vr3K9ocQ";
afterEach(() => vi.unstubAllGlobals());

async function read(name: unknown, mark: unknown, status = 200) {
  const body = { page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 }, details: [{ id: custom, name, mark }], exhausted: true };
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  const signal = new AbortController().signal;
  vi.stubGlobal("fetch", fetcher);
  try {
    expect(await readAssociatedResourceRoles(group, 1, 20, signal)).toEqual(body);
  } finally {
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/resources/groups/roles?id=" + group + "&pageIdx=1&pageSize=20", expect.objectContaining({ method: "GET", signal }));
  }
}
it.each([
  ["empty name", "", ""],
  ["name over limit", "🧩".repeat(51), ""],
  ["mark over limit", "角色", "🧩".repeat(151)],
  ["NUL name", "角\0色", ""],
  ["NUL mark", "角色", "a\0b"],
  ["isolated top surrogate", "角\uD800", ""],
  ["isolated bottom surrogate", "角色", "\uDC00"],
])("rejects %s", async (_label, name, mark) => {
  await expect(read(name, mark)).rejects.toMatchObject({ code: "invalid_response" });
});
it.each([
  ["empty mark", "角色", ""],
  ["length boundaries in Unicode scalars", "🧩".repeat(50), "🧩".repeat(150)],
  ["no rewrite of combining, whitespace or line breaks", "  e\u0301 ", "a\nb"],
])("preserves %s", async (_label, name, mark) => {
  await read(name, mark);
});
it("preserves 403 over unusable success fields", async () => {
  await expect(read("", "\0", 403)).rejects.toMatchObject({ code: "forbidden", status: 403 });
});
