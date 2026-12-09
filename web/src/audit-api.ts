import { ApiError } from "./api";
import { accessMessages, type PageInfo, type Proof } from "./access-api";
import { validTask, type Task } from "./task-api";
import {
  exportDownloadPath,
  exportFilename,
  historyQuery,
  parseHistory,
  validExportID,
  validUTC,
  type ExportHistoryQuery,
} from "./audit-history";

export const auditColumns = [
  "userId",
  "loginUser",
  "sourceIp",
  "logTypeName",
  "event",
  "eventArgs",
  "eventResult",
  "CreateTm",
] as const;
export type AuditColumn = (typeof auditColumns)[number];
export interface AuditRow {
  ID: string;
  loginUser: string | null;
  sourceIp: string | null;
  event: string;
  eventArgs: string;
  eventResult: "NONE" | "SUCCESS" | "FAIL";
  CreateTm: string;
  logType: number;
  logTypeName: string;
  userId: number | null;
  source:
    | "auth"
    | "resource"
    | "task"
    | "audit"
    | "domain"
    | "operation_account"
    | "credential_use"
    | "operational_log";
  domainId: string | null;
  availability: Record<
    "loginUser" | "sourceIp" | "path" | "requestId" | "eventResult",
    boolean
  >;
  deleted: boolean;
  deletable: boolean;
  visibilityVersion: number;
}
export interface AuditFilter {
  startTm: string;
  endTm: string;
  keyword: string;
  filterEvent: string[];
  logTypeList: number[];
  createSort: number;
  visibility: "visible" | "hidden" | "all";
}
export const emptyFilter = (): AuditFilter => ({
  startTm: "",
  endTm: "",
  keyword: "",
  filterEvent: [],
  logTypeList: [],
  createSort: -1,
  visibility: "visible",
});
export interface AuditList {
  page: PageInfo;
  List: AuditRow[];
  exhausted: boolean;
}
export interface AuditTypes {
  events: string[];
  List: { logType: number; logTypeName: string; eventNameList: string[] }[];
}
export interface ColumnCatalogue {
  columns: { prop: AuditColumn; label: string }[];
  defaultColumns: AuditColumn[];
  maxColumns: number;
}
export interface ExportInput extends AuditFilter {
  selectColumn: AuditColumn[];
  idempotencyKey: string;
}
export interface ExportDetail {
  task: Task;
  downloadReady: boolean;
  rowCount?: number;
  snapshotAt?: string;
  downloadPath?: string;
}
export const auditOperations = [
  "GET /api/audit",
  "GET /api/audit/types",
  "GET /api/audit/columns",
  "POST /api/audit/delete",
  "POST /api/audit/restore",
  "POST /api/audit/exports",
  "GET /api/audit/exports/history",
  "GET /api/audit/exports/detail",
  "GET /api/audit/exports/download",
  "POST /api/tasks/submit",
] as const;
export type AuditOperation = (typeof auditOperations)[number];
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const integer = (
  v: unknown,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");
const nullableString = (v: unknown) => v === null || typeof v === "string";
export function validAuditRow(v: unknown): v is AuditRow {
  return (
    object(v) &&
    typeof v.ID === "string" &&
    /^(auth|resource|task|audit|domain|operation_account|credential_use|operational_log)\.[1-9][0-9]{0,18}$/.test(
      v.ID,
    ) &&
    typeof v.source === "string" &&
    v.ID.startsWith(`${v.source}.`) &&
    // The signed SQL bigint remains decimal text, not a JS number.
    BigInt(v.ID.slice(v.source.length + 1)) <= 9223372036854775807n &&
    nullableString(v.loginUser) &&
    nullableString(v.sourceIp) &&
    nullableString(v.domainId) &&
    (v.userId === null || integer(v.userId, 1)) &&
    validUTC(v.CreateTm) &&
    ["event", "eventArgs", "logTypeName"].every(
      (k) => typeof v[k] === "string",
    ) &&
    ["NONE", "SUCCESS", "FAIL"].includes(v.eventResult as string) &&
    integer(v.logType, 1, 9) &&
    typeof v.deleted === "boolean" &&
    typeof v.deletable === "boolean" &&
    integer(v.visibilityVersion) &&
    object(v.availability) &&
    // The list projection derives these flags from the same SQL columns.
    v.availability.loginUser === (v.loginUser !== null) &&
    v.availability.sourceIp === (v.sourceIp !== null) &&
    ["loginUser", "sourceIp", "path", "requestId", "eventResult"].every(
      (k) =>
        typeof (v.availability as Record<string, unknown>)[k] === "boolean",
    )
  );
}
export function auditQuery(filter: AuditFilter, pageIdx = 1, pageSize = 20) {
  const query = new URLSearchParams({
    pageIdx: String(pageIdx),
    pageSize: String(pageSize),
    createSort: String(filter.createSort),
    visibility: filter.visibility,
  });
  for (const key of ["startTm", "endTm", "keyword"] as const)
    if (filter[key]) query.set(key, filter[key]);
  for (const event of filter.filterEvent) query.append("filterEvent", event);
  for (const type of filter.logTypeList)
    query.append("logTypeList", String(type));
  return query.toString();
}
async function fetchResponse(
  path: string,
  signal: AbortSignal,
  body?: unknown,
  csrf?: string,
) {
  try {
    return await fetch(`/api/audit${path}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal,
      headers:
        body === undefined
          ? {}
          : {
              "Content-Type": "application/json",
              ...(csrf ? { "X-CSRF-Token": csrf } : {}),
            },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiError("network");
  }
}
async function json(response: Response, readOnly: boolean) {
  // GETs carry no password/TOTP proof. Preserve HTTP denial/resource status
  // when their error body is unusable, rather than turning it into a retry.
  // Valid server codes (notably 403/password_change_required) stay intact.
  // POSTs retain distinct proof errors and uncertain submission handling.
  const readFailure = readOnly
    ? (
        {
          401: "unauthenticated",
          403: "forbidden",
          404: "not_found",
        } as Record<number, string>
      )[response.status]
    : undefined;
  const data: unknown = await response.json().catch(() => {
    throw new ApiError(readFailure ?? "invalid_response", response.status);
  });
  if (!response.ok)
    throw new ApiError(
      object(data) && typeof data.error === "string"
        ? data.error
        : (readFailure ?? "internal"),
      response.status,
    );
  return data;
}
async function transport(
  path: string,
  signal: AbortSignal,
  body?: unknown,
  csrf?: string,
) {
  return json(
    await fetchResponse(path, signal, body, csrf),
    body === undefined,
  );
}
const auditFileLimit = 128 * 1024 * 1024;
function cancelAuditBody(response: Response) {
  void response.body?.cancel().catch(() => undefined);
}

async function auditFileBlob(response: Response, signal: AbortSignal, type: string): Promise<Blob> {
  const bad = () => new ApiError("invalid_response");
  const rawLength = response.headers.get("Content-Length");
  const declared = rawLength === null ? undefined : Number(rawLength);
  if ((rawLength !== null &&
    (!/^[1-9][0-9]*$/.test(rawLength) || !integer(declared, 1, auditFileLimit))) ||
    !response.body || signal.aborted) {
    cancelAuditBody(response);
    signal.throwIfAborted();
    throw bad();
  }
  // Fetch exposes decoded bytes; Content-Length describes the encoded wire
  // body when Content-Encoding is present. Always bound the decoded stream.
  const encoding = response.headers.get("Content-Encoding");
  const expected = !encoding || encoding.toLowerCase() === "identity" ? declared : undefined;
  const reader = response.body.getReader();
  const parts: BlobPart[] = [];
  let total = 0, finished = false;
  let cancelled: Promise<void> | undefined;
  const cancel = () => cancelled ??= reader.cancel().catch(() => undefined);
  const onAbort = () => { void cancel(); };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const part = await reader.read();
      signal.throwIfAborted();
      if (part.done) { finished = true; break; }
      if (part.value.byteLength > (expected ?? auditFileLimit) - total) throw bad();
      total += part.value.byteLength;
      if (part.value.byteLength) parts.push(part.value.slice());
    }
    if (!total || (expected !== undefined && total !== expected)) throw bad();
    return new Blob(parts, { type });
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof ApiError) throw error;
    throw new ApiError("network");
  } finally {
    signal.removeEventListener("abort", onAbort);
    if (!finished) void cancel();
    reader.releaseLock();
  }
}

function verifyExportActor(response: Response, userID: number) {
  if (response.ok && response.headers.get("X-ADTR-User-ID") !== String(userID)) {
    cancelAuditBody(response);
    throw new ApiError("unauthenticated", 401);
  }
}
async function exportResponse(
  path: string,
  signal: AbortSignal,
  userID: number,
) {
  if (!integer(userID, 1)) throw new ApiError("invalid_input");
  const response = await fetchResponse(path, signal);
  verifyExportActor(response, userID);
  return response;
}
const auditListQueryKeys = new Set([
  "pageIdx", "pageSize", "startTm", "endTm", "keyword", "filterEvent",
  "createSort", "logTypeList", "visibility",
]);

function auditQueryText(value: string, limit: number): boolean {
  return Array.from(value).length <= limit && !/\p{Cc}/u.test(value);
}

function auditListParams(query: string): URLSearchParams {
  // Go parses the raw query strictly, whereas URLSearchParams repairs malformed
  // percent escapes/UTF-8 and drops a leading question mark.
  if (query.startsWith("?") || query.includes(";"))
    throw new ApiError("invalid_response");
  try {
    decodeURIComponent(query);
  } catch {
    throw new ApiError("invalid_response");
  }
  const params = new URLSearchParams(query);
  for (const key of params.keys()) {
    if (!auditListQueryKeys.has(key)) throw new ApiError("invalid_response");
  }
  for (const key of ["startTm", "endTm", "keyword"] as const) {
    const values = params.getAll(key);
    if (values.length > 1 || values[0] === "")
      throw new ApiError("invalid_response");
    if (key === "keyword" && values[0] !== undefined &&
        !auditQueryText(values[0], 50))
      throw new ApiError("invalid_response");
  }
  const events = params.getAll("filterEvent");
  const types = params.getAll("logTypeList");
  if (
    events.length > 100 || new Set(events).size !== events.length ||
    events.some(value => value === "" || !auditQueryText(value, 128)) ||
    types.length > 9 || new Set(types).size !== types.length ||
    types.some(value => !/^[1-9]$/.test(value))
  )
    throw new ApiError("invalid_response");
  return params;
}

function matchesPageValue(
  params: URLSearchParams,
  key: "pageIdx" | "pageSize",
  actual: number,
  fallback: number,
) {
  const sent = params.getAll(key);
  return sent.length === 0
    ? actual === fallback
    : sent.length === 1 && sent[0] === String(actual);
}
function auditInstant(value: string): bigint {
  const offsetIndex = value.endsWith("Z") ? value.length - 1 : value.length - 6;
  const second = Date.parse(value.slice(0, 19) + value.slice(offsetIndex));
  const nanos = value.slice(20, offsetIndex).padEnd(9, "0");
  return BigInt(second) * 1_000_000n + BigInt(nanos);
}
function auditSQLBound(value: string | null): bigint | undefined {
  if (value === null) return undefined;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.exec(value);
  if (!match || match[0] !== value || !validUTC(match[1] + "Z"))
    return undefined;
  // PostgreSQL casts the normalized Go bound to timestamptz. Check the
  // exact microsecond-aligned subset; don't guess rounding or re-parse
  // noncanonical date spellings that the server may accept.
  if (/[1-9]/u.test((match[2] ?? "").slice(6))) return undefined;
  return auditInstant(value);
}
// Match the SQL sort by UTC instant, C-collated source, and numeric ID.
function auditTimeOrder(rows: AuditRow[], ascending: boolean): boolean {
  let previous: { time: string; source: AuditRow["source"]; id: bigint } | undefined;
  for (const { CreateTm, source, ID } of rows) {
    const time = CreateTm.slice(0, 19) + CreateTm.slice(20, -1).padEnd(9, "0");
    const id = BigInt(ID.slice(source.length + 1));
    if (previous !== undefined) {
      // The validated source tokens are ASCII, so JS comparison matches C.
      const order =
        time !== previous.time ? (time < previous.time ? -1 : 1) :
        source !== previous.source ? (source < previous.source ? -1 : 1) :
        id === previous.id ? 0 : id < previous.id ? -1 : 1;
      if (ascending ? order < 0 : order > 0) return false;
    }
    previous = { time, source, id };
  }
  return true;
}
export const auditAPI = {
  async history(
    query: ExportHistoryQuery,
    signal: AbortSignal,
    userID: number,
  ) {
    // Bind response checks to the filters that actually went over the wire.
    const status = query.status;
    const sent: ExportHistoryQuery = {
      pageIdx: query.pageIdx,
      pageSize: query.pageSize,
      status: Array.isArray(status) ? status.slice() : status,
      startTm: query.startTm,
      endTm: query.endTm,
      sortTm: query.sortTm,
    };
    return parseHistory(
      await json(
        await exportResponse(
          `/exports/history?${historyQuery(sent)}`,
          signal,
          userID,
        ),
        true,
      ),
      sent,
    );
  },
  async list(query: string, signal: AbortSignal): Promise<AuditList> {
    const v = await transport(`?${query}`, signal);
    const params = auditListParams(query);
    if (
      !object(v) ||
      !object(v.page) ||
      !integer(v.page.pageIdx, 1, 1_000_000) ||
      !(
        (v.page.pageSize === -1 && v.page.pageIdx === 1) ||
        integer(v.page.pageSize, 1, 100)
      ) ||
      !matchesPageValue(params, "pageIdx", v.page.pageIdx, 1) ||
      !matchesPageValue(params, "pageSize", v.page.pageSize, 20) ||
      !integer(v.page.total) ||
      !integer(v.page.totalPage) ||
      !Array.isArray(v.List) ||
      !v.List.every(validAuditRow) ||
      typeof v.exhausted !== "boolean"
    )
      throw new ApiError("invalid_response");
    // Each source projects its own primary key and visibility joins at
    // most one row. The UI uses the full source-qualified ID for selection.
    if (new Set(v.List.map((row) => row.ID)).size !== v.List.length)
      throw new ApiError("invalid_response");
    // A missing visibility join projects hidden=false and version=0.
    // Restored records can remain visible with a positive version.
    if (v.List.some((row) => row.deleted && row.visibilityVersion === 0))
      throw new ApiError("invalid_response");
    const visibilityValues = params.getAll("visibility");
    const visibility = visibilityValues[0] ?? "visible";
    if (
      visibilityValues.length > 1 ||
      (visibility !== "visible" &&
        visibility !== "hidden" &&
        visibility !== "all") ||
      (visibility !== "all" &&
        v.List.some((row) => row.deleted !== (visibility === "hidden")))
    )
      throw new ApiError("invalid_response");
    // The SQL query applies both predicates; choices within each list
    // are alternatives. An omitted list does not constrain that field.
    const events = new Set(params.getAll("filterEvent"));
    const types = new Set(params.getAll("logTypeList").map(Number));
    if (v.List.some(row =>
      (events.size > 0 && !events.has(row.event)) ||
      (types.size > 0 && !types.has(row.logType))
    ))
      throw new ApiError("invalid_response");
    const start = auditSQLBound(params.get("startTm"));
    const end = auditSQLBound(params.get("endTm"));
    if ((start !== undefined && end !== undefined && start >= end) ||
        ((start !== undefined || end !== undefined) && v.List.some(row => {
          const time = auditInstant(row.CreateTm);
          return (start !== undefined && time < start) ||
            (end !== undefined && time >= end);
        })))
      throw new ApiError("invalid_response");
    const sort = params.getAll("createSort");
    if (
      sort.length > 1 ||
      (sort.length === 1 && sort[0] !== "1" && sort[0] !== "-1") ||
      !auditTimeOrder(v.List, sort[0] === "1")
    )
      throw new ApiError("invalid_response");
    const { pageIdx, pageSize, total, totalPage } = v.page;
    // ListTx computes both navigation fields from the same matched count.
    const effectiveSize = pageSize === -1 ? 1001 : pageSize;
    const expectedPages = Math.ceil(total / effectiveSize);
    // The count and limited SELECT share a materialized result, so a
    // successful page must include every row covered by its offset and limit.
    const remaining = Math.max(0, total - (pageIdx - 1) * effectiveSize);
    if (
      (pageSize === -1 && total > 1000) ||
      v.List.length !== Math.min(effectiveSize, remaining) ||
      totalPage !== expectedPages ||
      v.exhausted !== (pageIdx >= expectedPages)
    )
      throw new ApiError("invalid_response");
    return v as unknown as AuditList;
  },
  async types(signal: AbortSignal): Promise<AuditTypes> {
    const v = await transport("/types", signal);
    if (
      !object(v) ||
      !strings(v.events) ||
      !Array.isArray(v.List) ||
      // TypesTx emits all nine choices, even without matching events.
      v.List.length !== 9 ||
      !v.List.every(
        (x) =>
          object(x) &&
          integer(x.logType, 1, 9) &&
          typeof x.logTypeName === "string" &&
          x.logTypeName.trim() !== "" &&
          strings(x.eventNameList),
      )
    )
      throw new ApiError("invalid_response");
    const types = v as unknown as AuditTypes;
    const groups = new Set<number>();
    const groupedEvents = new Set<string>();
    let pairs = 0;
    // TypesTx counts distinct (log type, event) pairs, not just event names.
    // It returns a 422 rather than a partial catalogue above 1,000 pairs.
    for (const group of types.List) {
      pairs += group.eventNameList.length;
      if (
        pairs > 1000 ||
        groups.has(group.logType) ||
        new Set(group.eventNameList).size !== group.eventNameList.length
      )
        throw new ApiError("invalid_response");
      groups.add(group.logType);
      for (const event of group.eventNameList) groupedEvents.add(event);
    }
    if (
      new Set(types.events).size !== types.events.length ||
      types.events.length !== groupedEvents.size ||
      types.events.some((event) => !groupedEvents.has(event))
    )
      throw new ApiError("invalid_response");
    return types;
  },
  async columns(signal: AbortSignal): Promise<ColumnCatalogue> {
    const v = await transport("/columns", signal);
    const defaults = object(v) ? v.defaultColumns : undefined;
    if (
      !object(v) ||
      v.maxColumns !== 8 ||
      !Array.isArray(v.columns) ||
      v.columns.length !== 8 ||
      !v.columns.every(
        (x) =>
          object(x) &&
          auditColumns.includes(x.prop as AuditColumn) &&
          typeof x.label === "string" &&
          x.label.trim() !== "",
      ) ||
      new Set(v.columns.map((x) => x.prop)).size !== 8 ||
      !strings(defaults) ||
      // The server projects each advertised prop in the same default order.
      defaults.length !== v.columns.length ||
      !v.columns.every((column, index) => column.prop === defaults[index])
    )
      throw new ApiError("invalid_response");
    return v as unknown as ColumnCatalogue;
  },
  async visibility(
    action: "delete" | "restore",
    id: string[],
    reason: string,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ) {
    const v = await transport(
      `/${action}`,
      signal,
      { id, reason, ...proof },
      csrf,
    );
    if (
      !object(v) ||
      v.result !== "success" ||
      !integer(v.changed, 1, id.length) ||
      !integer(v.visibilityRevision, 1)
    )
      throw new ApiError("invalid_response");
    return { changed: v.changed, visibilityRevision: v.visibilityRevision };
  },
  async submit(
    input: ExportInput,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ) {
    if (input.visibility !== "visible")
      throw new ApiError("invalid_export_visibility");
    const {
      startTm,
      endTm,
      keyword,
      filterEvent,
      createSort,
      logTypeList,
      selectColumn,
      idempotencyKey,
    } = input;
    const v = await transport(
      "/exports",
      signal,
      {
        startTm,
        endTm,
        keyword,
        filterEvent,
        createSort,
        logTypeList,
        selectColumn,
        idempotencyKey,
        ...proof,
      },
      csrf,
    );
    if (
      !object(v) ||
      !validTask(v.task) ||
      v.task.taskName !== "audit.export" ||
      v.taskUUID !== v.task.taskUUID ||
      typeof v.replayed !== "boolean"
    )
      throw new ApiError("invalid_response");
    return { task: v.task, replayed: v.replayed };
  },
  async detail(
    taskUUID: string,
    signal: AbortSignal,
    userID: number,
  ): Promise<ExportDetail> {
    if (!validExportID(taskUUID)) throw new ApiError("invalid_input");
    const v = await json(
      await exportResponse(
        `/exports/detail?${new URLSearchParams({ taskUUID })}`,
        signal,
        userID,
      ),
      true,
    );
    if (
      !object(v) ||
      !validTask(v.task) ||
      v.task.taskUUID !== taskUUID ||
      v.task.taskName !== "audit.export" ||
      typeof v.downloadReady !== "boolean" ||
      v.downloadReady !== (v.task.state === "succeeded") ||
      (v.downloadReady
        ? !integer(v.rowCount, 0, 100000) ||
          !validUTC(v.snapshotAt) ||
          // The action derives its route from the requested task, never this
          // hint. If supplied, the hint must agree with that same task.
          (Object.hasOwn(v, "downloadPath") &&
            v.downloadPath !== exportDownloadPath(taskUUID))
        : ["rowCount", "snapshotAt", "downloadPath"].some((key) =>
            Object.hasOwn(v, key)))
    )
      throw new ApiError("invalid_response");
    return v as unknown as ExportDetail;
  },
  async download(
    taskUUID: string,
    signal: AbortSignal,
    userID: number,
  ): Promise<Blob> {
    if (!validExportID(taskUUID)) throw new ApiError("invalid_input");
    const response = await exportResponse(
      `/exports/download?${new URLSearchParams({ taskUUID })}`,
      signal,
      userID,
    );
    if (!response.ok) {
      await json(response, true);
      throw new ApiError("invalid_response");
    }
    const type = response.headers.get("Content-Type");
    if (
      type?.split(";")[0] !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
      response.headers.get("Content-Disposition") !== `attachment; filename="${exportFilename(taskUUID)}"`
    ) {
      cancelAuditBody(response);
      throw new ApiError("invalid_response");
    }
    return auditFileBlob(response, signal, type);
  },
};
export function auditError(error: unknown) {
  const specific: Record<string, string> = {
    network:
      "连接中断，操作结果尚未确认。请重新读取服务器状态；导出重试必须保留原幂等键并使用新的验证码。",
    invalid_response:
      "服务器结果无法确认，请刷新核对。导出不要换用新幂等键重复提交。",
    invalid_export_visibility:
      "当前仅支持导出未隐藏记录，请将可见性切换为未隐藏记录并应用筛选。",
    authorization_revoked:
      "当前导出授权已失效，请重新登录并核对权限，再创建新的导出。",
    invalid_columns:
      "请选择 1 至 8 个已登记的导出列；不能留空、重复或使用未知列。",
    export_too_large: "导出超过 100,000 条上限，请缩小筛选范围后重新创建导出。",
    result_too_large: "结果超过允许上限，请缩小筛选范围或使用分页。",
    metadata_too_large:
      "当前授权范围内的审计类型与事件组合超过 1,000 对，服务器未返回候选项。请联系管理员核对。",
    protected_audit_event: "隐藏和恢复的控制审计记录受到保护，不能隐藏。",
    visibility_unchanged: "记录可见性已经改变，请刷新列表核对；没有重复执行。",
    export_snapshot_changed:
      "导出快照已因隐藏或恢复操作失效，不能下载。请返回列表重新创建导出。",
    export_not_ready: "导出文件尚未就绪，请等待服务器完成任务。",
    idempotency_conflict:
      "此幂等键已用于其他导出条件，请核对原提交，不要自动重试。",
    forbidden: "当前账户没有此审计操作权限，或权限已被撤销。",
    artifact_invalid: "导出文件校验失败，未下载文件。请重新创建导出。",
    unsupported_model_type: "目前仅支持 Audit 审计导出，其他模型尚未提供。",
    unsupported_app_type: "当前导出历史尚不支持应用类型筛选。",
  };
  return error instanceof ApiError
    ? (specific[error.code] ??
        accessMessages[error.code] ??
        `审计操作失败（${error.code}），请刷新核对。`)
    : "审计请求失败，请刷新服务器状态。";
}
