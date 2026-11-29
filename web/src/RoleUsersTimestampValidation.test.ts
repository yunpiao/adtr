import { expect, it } from "vitest";
import type { AccessUser } from "./access-api";
import { parseRoleUsers } from "./role-users-read";

const user: AccessUser = {
  ID: 2,
  username: "sample",
  role: "viewer",
  roleID: "viewer",
  roleName: "Viewer",
  priv: 3,
  passStrength: "high",
  mobile: "",
  email: "",
  remark: "",
  createTm: "2024-02-29T23:59:59.123456789Z",
  pwdUpdateTm: "2026-01-01T00:00:00Z",
  hasMfa: false,
  avatar: "",
  address: "",
  realName: "",
  department: "",
  post: "",
  disabled: false,
};

const query = { roleID: "viewer", pageIdx: 1, pageSize: 20, search: "" };
const page = (row: AccessUser) => ({
  page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 },
  List: [row],
  exhausted: true,
});

it("keeps real UTC instants and their original precision", () => {
  const response = page(user);
  expect(parseRoleUsers(response, query)).toBe(response);
});
it("rejects a non-leap calendar date instead of normalizing it", () => {
  expect(() =>
    parseRoleUsers(page({ ...user, createTm: "2026-02-29T12:00:00Z" }), query),
  ).toThrow("invalid_response");
});
it("rejects April 31 in the password timestamp", () => {
  expect(() =>
    parseRoleUsers(page({ ...user, pwdUpdateTm: "2026-04-31T00:00:00Z" }), query),
  ).toThrow("invalid_response");
});
it("rejects hour 24 instead of normalizing to the next day", () => {
  expect(() =>
    parseRoleUsers(page({ ...user, createTm: "2026-12-31T24:00:00Z" }), query),
  ).toThrow("invalid_response");
});
it("still rejects a non-UTC offset", () => {
  expect(() =>
    parseRoleUsers(
      page({ ...user, pwdUpdateTm: "2026-01-01T07:00:00+07:00" }),
      query,
    ),
  ).toThrow("invalid_response");
});
