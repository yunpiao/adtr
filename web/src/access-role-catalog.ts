import { ApiError } from "./api";
import { accessRequest, type Role, type RoleList } from "./access-api";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validRole(value: unknown): value is Role {
  return (
    record(value) &&
    typeof value.id === "string" &&
    value.id.length > 0 &&
    typeof value.name === "string" &&
    value.name.length > 0 &&
    typeof value.userNum === "number" &&
    Number.isSafeInteger(value.userNum) &&
    value.userNum >= 0 &&
    typeof value.remark === "string" &&
    typeof value.created === "string" &&
    typeof value.allowDelete === "boolean" &&
    typeof value.allowEdit === "boolean" &&
    // These are display hints from one row projection, not authorization.
    ((value.id !== "platform_admin" && value.id !== "viewer") || !value.allowEdit) &&
    value.allowDelete === (value.allowEdit && value.userNum === 0) &&
    record(value.dataSrc) &&
    Object.keys(value.dataSrc).length === 0
  );
}

export async function readAccessRoleCatalog(signal: AbortSignal): Promise<RoleList> {
  const value = await accessRequest<unknown>("/roles?pageIdx=1&pageSize=-1", signal);
  if (!record(value) || !record(value.page) || !Array.isArray(value.list))
    throw new ApiError("invalid_response");
  const { page, list, exhausted } = value;
  if (
    page.pageIdx !== 1 ||
    page.pageSize !== -1 ||
    page.total !== list.length ||
    list.length > 1000 ||
    page.totalPage !== (list.length === 0 ? 0 : 1) ||
    exhausted !== true ||
    !list.every(validRole) ||
    new Set(list.map((row) => row.id)).size !== list.length
  )
    throw new ApiError("invalid_response");
  return { page: { pageIdx: 1, pageSize: -1, total: list.length, totalPage: list.length ? 1 : 0 }, list, exhausted };
}
