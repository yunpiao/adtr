import { afterEach, expect, it, vi } from "vitest";
import { readAssociatedResourceRoles } from "./resource-api";

const viewer = { id: "viewer", name: "只读角色", mark: "" };
const admin = { id: "platform_admin", name: "平台管理员", mark: "" };
const custom = { id: "x".repeat(24), name: "定制角色", mark: "测试" };
const envelope = (idx: number, size: number, total: number, details: unknown[], exhausted: boolean) => ({
  page: { pageIdx: idx, pageSize: size, total, totalPage: Math.ceil(total / (size === -1 ? 1000 : size)) },
  details,
  exhausted,
});

afterEach(() => vi.unstubAllGlobals());

function respond(value: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(value, { status }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

const request = (idx: number, size: number, signal = new AbortController().signal) =>
  readAssociatedResourceRoles("group-a", idx, size, signal);

for (const [name, value, idx, size] of [
  ["complete AD association set", envelope(1, -1, 3, [admin, viewer, custom], true), 1, -1],
  ["genuine empty association set", envelope(1, -1, 0, [], true), 1, -1],
  ["first numbered page", envelope(1, 2, 3, [admin, viewer], false), 1, 2],
  ["last numbered page", envelope(2, 2, 3, [custom], true), 2, 2],
  ["valid out-of-range page", envelope(3, 2, 3, [], true), 3, 2],
  ["short numbered page after a removal", envelope(1, 2, 3, [admin], false), 1, 2],
  ["empty numbered page after a removal", envelope(2, 2, 3, [], false), 2, 2],
  ["grown numbered page after an addition", envelope(2, 2, 2, [viewer, custom], true), 2, 2],
] as const) {
  it(`preserves the ${name} and its exact request`, async () => {
    const f = respond(value);
    const { signal } = new AbortController();
    await expect(request(idx, size, signal)).resolves.toEqual(value);
    expect(f).toHaveBeenCalledWith(
      `/api/resources/groups/roles?id=group-a&pageIdx=${idx}&pageSize=${size}`,
      expect.objectContaining({ method: "GET", signal }),
    );
  });
}
for (const [name, value, idx, size] of [
  ["wrong page size in all mode", envelope(1, 20, 1, [viewer], true), 1, -1],
  ["wrong page", envelope(2, 2, 3, [custom], true), 1, 2],
  ["over-limit numbered rows", envelope(1, 2, 3, [admin, viewer, custom], true), 1, 2],
  ["false exhaustion after removal", envelope(2, 2, 3, [], true), 2, 2],
  ["all response with more rows than counted", envelope(1, -1, 0, [viewer], true), 1, -1],
  ["incomplete all response", envelope(1, -1, 2, [viewer], true), 1, -1],
  ["false exhaustion", envelope(1, -1, 1, [viewer], false), 1, -1],
  ["duplicate role", envelope(1, -1, 2, [viewer, viewer], true), 1, -1],
  ["invalid role ID", envelope(1, -1, 1, [{ ...viewer, id: "nope" }], true), 1, -1],
  ["malformed display value", envelope(1, 20, 1, [{ ...viewer, name: {} }], true), 1, 20],
  ["oversized successful all result", envelope(1, -1, 1001, Array.from({ length: 1001 }, (_, i) => ({ ...viewer, id: String(i).padStart(24, "0") })), true), 1, -1],
  ["null member", envelope(1, -1, 1, [null], true), 1, -1],
] as const) {
  it(`discards the entire result for ${name}`, async () => {
    respond(value);
    await expect(request(idx, size)).rejects.toMatchObject({ code: "invalid_response" });
  });
}

it("passes through the server's actual result limit error", async () => {
  respond({ error: "result_too_large" }, 422);
  await expect(request(1, -1)).rejects.toMatchObject({ code: "result_too_large", status: 422 });
});
