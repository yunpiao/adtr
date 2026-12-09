import { expect, it } from "vitest";
import { operationDomainEmptyMessage } from "./operation-account-list";
import type { AccountDomainList } from "./operation-account-api";

function result(pageIdx: number, total: number): AccountDomainList {
  return {
    page: { pageIdx, pageSize: 20, total, totalPage: Math.ceil(total / 20) },
    domains: [],
    exhausted: (pageIdx - 1) * 20 >= total,
  };
}

it.each([
  ["no visible domains", 1, 0, "", "没有可选的已授权域。请先完成域连接登记和显式资源分配。"],
  ["no search match", 1, 0, "no-match", "没有符合当前搜索条件的可选域。"],
  ["literal whitespace search", 1, 0, " ", "没有符合当前搜索条件的可选域。"],
  ["count drift", 1, 1, "search", "本页暂未返回可选域，请刷新后重试。"],
  ["empty later page", 2, 0, "", "当前页没有可选域，可返回上一页或刷新可选域。"],
  ["out-of-range filtered page", 3, 21, "search", "当前页没有可选域，可返回上一页或刷新可选域。"],
] as const)("%s", (_label, pageIdx, total, keyword, message) => {
  expect(operationDomainEmptyMessage(result(pageIdx, total), keyword)).toBe(message);
});

it("does not hide a selectable domain when the count differs", () => {
  const data = result(1, 0);
  data.domains = [{ domainId: "sales-domain", domain: "sales.invalid", revision: "1" }];
  expect(operationDomainEmptyMessage(data, "sales")).toBe(null);
});
