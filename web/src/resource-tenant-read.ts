import { ApiError } from "./api";
import { resourceRequest, type TenantConfig } from "./resource-api";

function boundedText(value: unknown, max: number): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > max * 2)
    return false;
  return !/[\ud800-\udfff]/u.test(value) && Array.from(value).length <= max;
}

export async function readResourceTenant(
  signal: AbortSignal,
): Promise<TenantConfig | null> {
  let value: unknown;
  try {
    value = await resourceRequest<unknown>("/tenant", signal);
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.status === 409 &&
      error.code === "tenant_not_configured"
    )
      return null;
    throw error;
  }
  // Only a confirmed 409 means unconfigured. A malformed success must not
  // prefill the editor or reach the date formatter.
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new ApiError("invalid_response");
  const { maxAdCount, expireTime, uid, name } = value as Record<string, unknown>;
  if (
    typeof maxAdCount !== "number" ||
    !Number.isSafeInteger(maxAdCount) ||
    maxAdCount < 0 ||
    maxAdCount > 100000 ||
    typeof expireTime !== "number" ||
    !Number.isSafeInteger(expireTime) ||
    expireTime < 0 ||
    expireTime > 253402300799 ||
    !boundedText(uid, 256) ||
    !boundedText(name, 32)
  )
    throw new ApiError("invalid_response");
  return { maxAdCount, expireTime, uid, name };
}
