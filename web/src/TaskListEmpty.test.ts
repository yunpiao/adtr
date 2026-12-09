import { expect, it } from "vitest";
import { taskListEmptyPage } from "./task-list-empty";

const page = (pageIdx: number, total: number) => ({
  pageIdx, total, pageSize: 10, totalPage: Math.ceil(total / 10),
});

it("offers first-page recovery only when an empty later page counts zero", () => {
  expect(taskListEmptyPage(0, page(3, 0))).toEqual({
    message: "当前页没有任务，本次计数为 0。可返回第一页重新读取。",
    returnPage: 1,
    buttonLabel: "返回第一页任务",
  });
  expect(taskListEmptyPage(0, page(1, 0))).toEqual({
    message: "没有符合条件的任务。",
  });
});

it("preserves last-counted-page recovery for positive totals", () => {
  expect(taskListEmptyPage(0, page(4, 12))).toEqual({
    message: "当前页没有任务，已超出本次计数的页数。可返回最后一页重新读取。",
    returnPage: 2,
    buttonLabel: "返回最后一页任务",
  });
});

it("offers a refresh rather than claiming no matches when count and rows differ", () => {
  for (const pageIdx of [1, 2]) {
    expect(taskListEmptyPage(0, page(pageIdx, 12))).toEqual({
      message: "当前页没有任务。可刷新任务列表重新读取。",
    });
  }
});

it("never hides rows because the independent count is zero or smaller", () => {
  for (const total of [0, 1, 11]) {
    expect(taskListEmptyPage(1, page(2, total))).toBe(null);
  }
});
