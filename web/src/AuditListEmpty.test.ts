import { expect, it } from "vitest";
import { auditListEmptyState } from "./audit-list-empty";

it("offers first-page recovery on later pages when no records remain", () => {
  expect(auditListEmptyState(0, { pageIdx: 2, total: 0, totalPage: 0 })).toEqual({
    message: "最新查询没有符合筛选条件的审计记录，可返回第一页。",
    returnPage: 1,
    action: "返回第一页",
  });
});
it("does not offer redundant recovery from an empty first page", () => {
  expect(auditListEmptyState(0, { pageIdx: 1, total: 0, totalPage: 0 })).toEqual({
    message: "没有符合筛选条件的审计记录。",
  });
});
it("returns to the last counted page if some matching records remain", () => {
  expect(auditListEmptyState(0, { pageIdx: 4, total: 22, totalPage: 3 })).toEqual({
    message: "当前页超出最新查询结果范围，仍有符合筛选条件的记录。",
    returnPage: 3,
    action: "返回最后一页",
  });
});
it("suppresses the empty notice when there are actual rows", () => {
  expect(auditListEmptyState(2, { pageIdx: 2, total: 12, totalPage: 2 })).toBe(null);
});
