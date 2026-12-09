import type { AccountDomainList, AccountList } from "./operation-account-api";

export function operationAccountEmptyMessage(
  result: AccountList,
  applied: { filterKeyword: string; filterDomain: string },
): string | null {
  if (result.List.length > 0) return null;
  if (result.page.pageIdx > 1)
    return "当前页没有操作账户，可返回上一页或刷新列表。";
  // A concurrent delete may leave the page empty after COUNT found rows.
  if (result.page.total > 0)
    return "本页暂未返回操作账户，请刷新后重试。";
  if (applied.filterKeyword !== "" || applied.filterDomain !== "")
    return "没有符合当前筛选条件的操作账户。";
  return "没有获授权的操作账户。";
}

export function operationDomainEmptyMessage(
  result: AccountDomainList,
  appliedKeyword: string,
): string | null {
  if (result.domains.length > 0) return null;
  if (result.page.pageIdx > 1)
    return "当前页没有可选域，可返回上一页或刷新可选域。";
  if (result.page.total > 0)
    return "本页暂未返回可选域，请刷新后重试。";
  if (appliedKeyword !== "")
    return "没有符合当前搜索条件的可选域。";
  return "没有可选的已授权域。请先完成域连接登记和显式资源分配。";
}
