import { afterEach, describe, expect, it, vi } from "vitest";
import { readAccessRoleCatalog } from "./access-role-catalog";

const viewer = {
  id: "viewer",
  name: "Viewer",
  userNum: 2,
  remark: "",
  allowEdit: false,
  allowDelete: false,
  created: "1970-01-01T00:00:00Z",
  dataSrc: {},
};
const payload = (list = [viewer]) => ({
  page: { pageIdx: 1, pageSize: -1, total: list.length, totalPage: list.length ? 1 : 0 },
  list,
  exhausted: true,
});
afterEach(() => vi.unstubAllGlobals());

function read(value: unknown, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(value, { status }));
  vi.stubGlobal("fetch", fetcher);
  const result = readAccessRoleCatalog(signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/access/roles?pageIdx=1&pageSize=-1",
    expect.objectContaining({ method: "GET", signal }),
  );
  return result;
}

describe("all-role picker catalogue", () => {
  it("keeps complete, server-ordered roles and accepts empty catalogue shape", async () => {
    const list = [viewer, { ...viewer, id: "platform_admin", name: "Administrator" }];
    await expect(read(payload(list))).resolves.toEqual(payload(list));
    await expect(read(payload([]))).resolves.toEqual(payload([]));
  });

  it("rejects a numbered page masquerading as the full catalogue", async () => {
    await expect(read({ ...payload(), page: { ...payload().page, pageSize: 20 } }))
      .rejects.toMatchObject({ code: "invalid_response" });
  });

  it("rejects partial and wrongly counted or positioned responses", async () => {
    for (const value of [
      { ...payload(), exhausted: false },
      { ...payload(), page: { ...payload().page, total: 2 } },
      { ...payload(), page: { ...payload().page, pageIdx: 2 } },
      { ...payload(), page: { ...payload().page, totalPage: 2 } },
    ]) await expect(read(value)).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("rejects an oversized catalogue instead of displaying a subset", async () => {
    const list = Array.from({ length: 1001 }, (_, i) => ({ ...viewer, id: "role-" + i }));
    await expect(read(payload(list))).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("rejects malformed rows and duplicate identifiers", async () => {
    for (const value of [payload([viewer, viewer]), payload([{ ...viewer, name: "" }]), null]) {
      await expect(read(value)).rejects.toMatchObject({ code: "invalid_response" });
    }
  });

  it("preserves 422 size limit and access denial", async () => {
    await expect(read({ error: "result_too_large" }, 422))
      .rejects.toMatchObject({ code: "result_too_large", status: 422 });
    await expect(read({ error: "forbidden" }, 403))
      .rejects.toMatchObject({ code: "forbidden", status: 403 });
  });
});
