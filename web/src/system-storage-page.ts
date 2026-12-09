import type { StorageView } from "./system-api";

export function storagePageRecovery(
  view: Pick<StorageView, "storage" | "page" | "pageSize" | "total">,
): number | null {
  if (view.storage.length > 0 || view.page <= 1) return null;
  const last = Math.max(1, Math.ceil(view.total / view.pageSize));
  return view.page > last ? last : null;
}
