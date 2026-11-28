import { ApiError } from "./api";
import { readDirectoryV2JSON } from "./directory-v2-json";

function authoritativeReadCode(status: number) {
  switch (status) {
    case 401: return "unauthenticated";
    case 403: return "forbidden";
    case 404: return "not_found";
    default: return undefined;
  }
}

// Applies only to asset GETs. HTTP authority and missing-resource status must
// survive malformed error bodies, while well-formed server codes stay useful.
export async function readAssetV3JSON(response: Response, signal: AbortSignal) {
  const fallback = authoritativeReadCode(response.status);
  let value: unknown;
  try {
    value = await readDirectoryV2JSON(response, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (fallback) throw new ApiError(fallback, response.status);
    throw error;
  }
  signal.throwIfAborted();
  if (!response.ok) {
    const record = value as Record<string, unknown> | null;
    const code = record && typeof record === "object" && !Array.isArray(record) &&
      Object.keys(record).length === 1 && Object.hasOwn(record, "error") &&
      typeof record.error === "string" ? record.error : (fallback ?? "internal");
    throw new ApiError(code, response.status);
  }
  return value;
}

export function retryAssetV3Read(error: unknown) {
  return error instanceof ApiError && !authoritativeReadCode(error.status) &&
    (error.status >= 500 || ["network", "invalid_response"].includes(error.code));
}
