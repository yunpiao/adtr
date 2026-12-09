interface TaskPage {
  pageIdx: number;
  pageSize: number;
  total: number;
  totalPage: number;
}

export function taskListEmptyPage(rowCount: number, page: TaskPage) {
  if (rowCount !== 0) return null;
  // The rows and the count can reflect separate database observations.
  if (page.pageIdx > 1 && page.total === 0) {
    return {
      message: "当前页没有任务，本次计数为 0。可返回第一页重新读取。",
      returnPage: 1,
      buttonLabel: "返回第一页任务",
    };
  }
  if (
    page.total > 0 &&
    page.totalPage === Math.ceil(page.total / page.pageSize) &&
    page.pageIdx > page.totalPage
  ) {
    return {
      message: "当前页没有任务，已超出本次计数的页数。可返回最后一页重新读取。",
      returnPage: page.totalPage,
      buttonLabel: "返回最后一页任务",
    };
  }
  return {
    message: page.total > 0
      ? "当前页没有任务。可刷新任务列表重新读取。"
      : "没有符合条件的任务。",
  };
}
