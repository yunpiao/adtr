interface AuditPagePosition {
  pageIdx: number;
  total: number;
  totalPage: number;
}

export function auditListEmptyState(rowCount: number, page: AuditPagePosition) {
  if (rowCount > 0) return null;
  if (page.pageIdx > 1 && page.total === 0) {
    return {
      message: "最新查询没有符合筛选条件的审计记录，可返回第一页。",
      returnPage: 1,
      action: "返回第一页",
    };
  }
  if (page.total > 0 && page.totalPage > 0 && page.pageIdx > page.totalPage) {
    return {
      message: "当前页超出最新查询结果范围，仍有符合筛选条件的记录。",
      returnPage: page.totalPage,
      action: "返回最后一页",
    };
  }
  return { message: "没有符合筛选条件的审计记录。" };
}
