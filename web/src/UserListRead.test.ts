import { afterEach, expect, it, vi } from "vitest";
import { readAccessUserList, type AccessUser } from "./access-api";

const user: AccessUser = {
  ID: 1,
  username: "synthetic",
  passStrength: "high",
  role: "viewer",
  priv: 3,
  mobile: "",
  email: "",
  remark: "",
  createTm: "0001-01-01T00:00:00Z",
  hasMfa: false,
  avatar: "",
  pwdUpdateTm: "0001-01-01T00:00:00Z",
  address: "",
  realName: "",
  department: "",
  post: "",
  roleID: "viewer",
  roleName: "viewer",
  disabled: false,
};
const view = (List: unknown[], pageIdx = 2, total = List.length) => ({
  List,
  page: { pageIdx, pageSize: 2, total, totalPage: Math.ceil(total / 2) },
  exhausted: true,
});
const query = "pageIdx=2&pageSize=2&search=%E7%94%A8%E6%88%B7%25";
afterEach(() => vi.unstubAllGlobals());

it("preserves the exact query, signal and valid count drift", async () => {
  const payload = view([user], 2, 0);
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetcher);
  await expect(readAccessUserList(query, signal)).resolves.toEqual(payload);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/access/users?" + query,
    expect.objectContaining({ method: "GET", signal }),
  );
});

it.each([
  view([user], 1),
  view([user, { ...user, username: "another" }]),
  view([user, { ...user, ID: 2 }]),
  view([{ ...user, hasMfa: "false" }]),
  view([{ ...user, email: {} }]),
  view([user, { ...user, ID: 2, username: "two" }, { ...user, ID: 3, username: "three" }]),
])("rejects a wrong page or ambiguous target rows", async (payload) => {
  vi.stubGlobal("fetch", async () => Response.json(payload));
  await expect(
    readAccessUserList(query, new AbortController().signal),
  ).rejects.toMatchObject({ code: "invalid_response" });
});
