import { afterEach, expect, it, vi } from "vitest";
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


const custom = { ...viewer, id: "abcdefghijklmnopqrstuvwx", name: "Support", userNum: 0 };

it.each([
  ["built-in viewer marked editable", { ...viewer, allowEdit: true }, false],
  ["built-in admin marked editable", { ...viewer, id: "platform_admin", allowEdit: true }, false],
  ["built-in admin marked deletable", { ...viewer, id: "platform_admin", userNum: 0, allowDelete: true }, false],
  ["assigned custom role marked deletable", { ...custom, userNum: 1, allowEdit: true, allowDelete: true }, false],
  ["delete without edit", { ...custom, allowDelete: true }, false],
  ["zero users and editable requires delete hint", { ...custom, allowEdit: true }, false],
  ["zero users not editable or deletable", custom, true],
  ["assigned custom role edit only", { ...custom, userNum: 3, allowEdit: true }, true],
  ["unassigned editable custom role", { ...custom, allowEdit: true, allowDelete: true }, true],
  ["assigned builtin is immutable", viewer, true],
] as const)("%s", async (_label, role, accepted) => {
  const value = payload([role]);
  if (accepted) await expect(read(value)).resolves.toEqual(value);
  else await expect(read(value)).rejects.toMatchObject({ code: "invalid_response" });
});
