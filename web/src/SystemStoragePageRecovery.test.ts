import { expect, it } from "vitest";
import { storagePageRecovery } from "./system-storage-page";
import type { StorageItem } from "./system-api";

it.each([
  { page: 4, pageSize: 10, total: 21, expected: 3 },
  { page: 4, pageSize: 20, total: 20, expected: 1 },
  { page: 2, pageSize: 10, total: 0, expected: 1 },
  { page: 1, pageSize: 10, total: 0, expected: null },
  { page: 3, pageSize: 10, total: 21, expected: null },
])("recovers from an empty storage page %#", ({ expected, ...page }) => {
  expect(storagePageRecovery({ ...page, storage: [] })).toBe(expected);
});

it("never offers recovery instead of rendering actual targets", () => {
  expect(storagePageRecovery({
    page: 2, pageSize: 10, total: 11, storage: [{ id: "disk" } as StorageItem],
  })).toBe(null);
});
