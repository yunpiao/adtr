import { afterEach, expect, it, vi } from "vitest";
import { readAccessRoleList, readAccessUserList } from "./access-api";

const user = {
  ID: 1, username: "synthetic", disabled: false, hasMfa: false, priv: 1,
  passStrength: "", role: "", mobile: "", email: "", remark: "", createTm: "",
  avatar: "", pwdUpdateTm: "", address: "", realName: "", department: "",
  post: "", roleID: "", roleName: "",
};
const role = {
  id: "synthetic", name: "synthetic", remark: "", created: "", userNum: 0,
  allowEdit: false, allowDelete: false,
};
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

type Case = [number, number, number, number, boolean, boolean, boolean];
const cases: Case[] = [
  // page, size, count, totalPage, exhausted, has row, valid
  [1, 20, 0, 1, true, false, false],
  [1, 20, 21, 2, true, true, false],
  [2, 20, 21, 2, false, true, false],
  [2, 20, 21, 1, true, true, false],
  [5, 20, 21, 2, false, false, false],
  [1, -1, 1001, 2, false, true, false],
  [1, -1, 1, 0, true, true, false],
  [1, 20, 0, 0, true, false, true],
  [1, 20, 0, 0, true, true, true],
  [2, 20, 21, 2, false, false, true],
  [2, 20, 21, 2, true, true, true],
  [5, 20, 21, 2, true, false, true],
  [1, -1, 1000, 1, false, true, true],
  [1, -1, 0, 0, true, false, true],
];

it.each(cases)("checks exact page metadata (%i,%i,%i,%i,%s,%s,%s)", async (
  pageIdx, pageSize, total, totalPage, exhausted, hasRow, valid,
) => {
  const roles = { page: { pageIdx, pageSize, total, totalPage }, exhausted, list: hasRow ? [role] : [] };
  const users = { page: roles.page, exhausted, List: hasRow ? [user] : [] };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(url.startsWith("/api/access/roles?") ? roles : users)));
  const query = `pageIdx=${pageIdx}&pageSize=${pageSize}&search=one%20two`;
  if (valid) {
    await expect(readAccessRoleList(query, signal())).resolves.toEqual(roles);
    await expect(readAccessUserList(query, signal())).resolves.toEqual(users);
  } else {
    await expect(readAccessRoleList(query, signal())).rejects.toMatchObject({ code: "invalid_response" });
    await expect(readAccessUserList(query, signal())).rejects.toMatchObject({ code: "invalid_response" });
  }
});

it("preserves denial before page validation", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("denied", { status: 403 })));
  await expect(readAccessRoleList("", signal())).rejects.toMatchObject({ code: "forbidden", status: 403 });
  await expect(readAccessUserList("", signal())).rejects.toMatchObject({ code: "forbidden", status: 403 });
});
