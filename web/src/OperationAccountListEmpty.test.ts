import { expect, it } from "vitest";
import { operationAccountEmptyMessage } from "./operation-account-list";
import type { AccountList } from "./operation-account-api";

function result(pageIdx: number, total: number): AccountList {
  return {
    page: { pageIdx, pageSize: 20, total, totalPage: Math.ceil(total / 20) },
    List: [],
    exhausted: (pageIdx - 1) * 20 >= total,
  };
}

it.each([
  ["unfiltered empty", 1, 0, "", "", "没有获授权的操作账户。"],
  ["keyword without a match", 1, 0, "%_", "", "没有符合当前筛选条件的操作账户。"],
  ["domain without a match", 1, 0, "", "sales.invalid", "没有符合当前筛选条件的操作账户。"],
  ["space is a literal filter", 1, 0, " ", "", "没有符合当前筛选条件的操作账户。"],
  ["shrinking result on later page", 2, 2, "x", "", "当前页没有操作账户，可返回上一页或刷新列表。"],
  ["later page lost every match", 2, 0, "", "", "当前页没有操作账户，可返回上一页或刷新列表。"],
  ["count before a concurrent delete", 1, 2, "", "", "本页暂未返回操作账户，请刷新后重试。"],
] as const)("%s", (_label, pageIdx, total, filterKeyword, filterDomain, expected) => {
  expect(operationAccountEmptyMessage(result(pageIdx, total), { filterKeyword, filterDomain })).toBe(expected);
});

it("does not replace an actual page of results", () => {
  const payload = result(1, 1);
  payload.List = [{
    accountId: "local-registration", domainId: "domain-id", domain: "sales.invalid",
    label: "", revision: "1", credentialRevision: "1", credentialConfigured: true,
    createdAt: "2026-10-01T00:00:00Z", updatedAt: "2026-10-01T00:00:00Z",
    storageState: "saved", verificationState: "unverified",
  }];
  expect(operationAccountEmptyMessage(payload, { filterKeyword: "", filterDomain: "" })).toBe(null);
});
