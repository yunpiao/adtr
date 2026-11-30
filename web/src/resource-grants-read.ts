import { ApiError } from "./api";
import {
  resourceRequest,
  validResourceID,
  type ResourceGrants,
} from "./resource-api";

// The server aggregates effective AD grants into zero or one entry. Reject
// the entire result rather than displaying a partial or malformed scope.
export async function readResourceGrants(
  signal: AbortSignal,
): Promise<ResourceGrants> {
  const value = await resourceRequest<unknown>("/grants", signal);
  if (
    !record(value) ||
    value.authorizationScopeOnly !== true ||
    !Array.isArray(value.list) ||
    value.list.length > 1
  )
    throw new ApiError("invalid_response");
  if (value.list.length === 0)
    return { authorizationScopeOnly: true, list: [] };

  const entry: unknown = value.list[0];
  if (
    !record(entry) ||
    entry.application !== "ad" ||
    !Array.isArray(entry.resources) ||
    entry.resources.length === 0 ||
    !entry.resources.every(
      (id): id is string => typeof id === "string" && validResourceID(id),
    ) ||
    new Set(entry.resources).size !== entry.resources.length
  )
    throw new ApiError("invalid_response");
  return {
    authorizationScopeOnly: true,
    list: [{ application: "ad", resources: entry.resources }],
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
