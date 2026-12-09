import { ApiError } from "./api";
import { accessMessages, type PageInfo, type Proof } from "./access-api";

export const taskStates = [
  "queued",
  "running",
  "retry_wait",
  "cancel_requested",
  "succeeded",
  "failed",
  "partial_failed",
  "dead_letter",
  "cancelled",
] as const;
export type TaskState = (typeof taskStates)[number];
export const stateLabels: Record<TaskState, string> = {
  queued: "等待执行",
  running: "执行中",
  retry_wait: "等待业务重试",
  cancel_requested: "已请求取消，待确认",
  succeeded: "已成功",
  failed: "已失败",
  partial_failed: "部分失败",
  dead_letter: "死信，自动重试已停止",
  cancelled: "已取消",
};
export const isDomainConnectionTask = (name: unknown) =>
  name === "domain.connection_test" ||
  name === "domain.account_connection_test";
export const isDirectoryTask = (name: unknown) =>
  name === "domain.directory_read" ||
  name === "domain.directory_read.v2" ||
  name === "domain.directory_read.v3" ||
  name === "domain.directory_read.v4";
export const isAssetExportTask = (name: unknown) =>
  name === "user_assets.v3.export" ||
  name === "group_assets.v3.export" ||
  name === "computer_assets.v3.export";
// Mirror the exact dedicated-route boundary; neighboring/future kind names do
// not inherit these controls or imply a new payload/recovery contract.
export const requiresDedicatedTaskControls = (name: unknown) =>
  name === "system.logs_bundle" ||
  isDirectoryTask(name) ||
  isAssetExportTask(name);
export const requiresDedicatedTaskRecovery = (name: unknown) =>
  name === "audit.export" ||
  isDomainConnectionTask(name) ||
  requiresDedicatedTaskControls(name);
export const terminal = (state: TaskState) =>
  [
    "succeeded",
    "failed",
    "partial_failed",
    "dead_letter",
    "cancelled",
  ].includes(state);
export interface Task {
  taskUUID: string;
  taskName: string;
  domainId: string;
  payloadVersion: number;
  state: TaskState;
  sourceState: string;
  error: string;
  createdAt: string;
  updatedAt: string;
  attempt: number;
  maxAttempts: number;
  progress: number;
  resultVersion: number;
  result: unknown;
  cursor: unknown;
  parentTaskUUID: string;
  nextAttemptAt?: string;
  terminalAt: string | null;
  archived: boolean;
  visibilityVersion: number;
}
export interface TaskEvent {
  id: number;
  action: string;
  state: TaskState;
  attempt: number;
  resultVersion: number;
  createdAt: string;
}
export interface TaskDetail {
  task: Task;
  events: TaskEvent[];
}
export interface TaskList {
  page: PageInfo;
  tasks: Task[];
  exhausted: boolean;
}
export interface TaskKind {
  taskName: string;
  payloadVersion: number;
  scope: string;
  maxAttempts: number;
  timeoutSeconds: number;
}
export interface Submission {
  task: Task;
  replayed: boolean;
}
export interface SubmitInput {
  taskName: string;
  domainId: string;
  payloadVersion: number;
  payload: Record<string, never>;
  idempotencyKey: string;
}
export const taskOperations = [
  "GET /api/tasks",
  "GET /api/tasks/kinds",
  "GET /api/tasks/detail",
  "POST /api/tasks/submit",
  "POST /api/tasks/cancel",
  "POST /api/tasks/recover",
  "GET /api/tasks/schedules",
  "GET /api/tasks/schedules/detail",
  "POST /api/tasks/schedules/create",
  "POST /api/tasks/schedules/enable",
  "POST /api/tasks/schedules/pause",
  "GET /api/tasks/archive-candidates",
  "POST /api/tasks/archive",
  "POST /api/tasks/restore",
] as const;
export type TaskOperation = (typeof taskOperations)[number];

// Only the frozen, safe production kind has an input editor. A future registry
// entry is not permission to invent its payload schema or expose an AD executor.
export const supportedKind = (kind: TaskKind) =>
  kind.taskName === "infrastructure.health" &&
  kind.payloadVersion === 1 &&
  kind.scope === "platform";
export function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function integer(
  value: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}
export function validTask(value: unknown): value is Task {
  if (!object(value)) return false;
  return (
    [
      "taskUUID",
      "taskName",
      "domainId",
      "sourceState",
      "error",
      "createdAt",
      "updatedAt",
      "parentTaskUUID",
    ].every((key) => typeof value[key] === "string") &&
    !!value.taskUUID &&
    taskStates.includes(value.state as TaskState) &&
    integer(value.payloadVersion, 1) &&
    integer(value.attempt, 0) &&
    integer(value.maxAttempts, 1) &&
    integer(value.progress, 0, 100) &&
    integer(value.resultVersion, 0) &&
    typeof value.archived === "boolean" &&
    integer(value.visibilityVersion, 0) &&
    (value.terminalAt === null || typeof value.terminalAt === "string") &&
    "result" in value &&
    "cursor" in value &&
    (value.nextAttemptAt === undefined ||
      typeof value.nextAttemptAt === "string")
  );
}
// scanTask derives this legacy status from the same row's state.
const taskReadSource = {
  queued: "PENDING",
  running: "STARTED",
  retry_wait: "RETRY",
  cancel_requested: "STARTED",
  succeeded: "SUCCESS",
  failed: "FAILURE",
  partial_failed: "FAILURE",
  dead_letter: "FAILURE",
  cancelled: "REVOKED",
} satisfies Record<TaskState, string>;

// Read records and events project Go time.Time values. Date.parse alone normalizes
// nonexistent dates and 24:00; keep the original RFC3339Nano text intact.
function validTaskReadTimestamp(value: string): boolean {
  const match = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match || match[0] !== value) return false;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText), month = Number(monthText);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return Number(dayText) <= days[month - 1];
}
// List and detail project a single stored task row. Its retry limit is
// fixed at submission and the recorded attempt cannot exceed that limit.
function validTaskReadAttempt(task: Task): boolean {
  return task.maxAttempts <= 5 && task.attempt <= task.maxAttempts;
}
function validTaskReadTimes(task: Task): boolean {
  return (
    validTaskReadTimestamp(task.createdAt) &&
    validTaskReadTimestamp(task.updatedAt) &&
    // Older terminal rows may lack backfillable evidence. A nonterminal
    // state never has a terminal timestamp in the same task row.
    (task.terminalAt === null ||
      (terminal(task.state) && validTaskReadTimestamp(task.terminalAt))) &&
    (task.nextAttemptAt === undefined ||
      validTaskReadTimestamp(task.nextAttemptAt))
  );
}
// ListTx orders by created_at DESC. Only check that primary sort key:
// equal instants may be ordered by the database's task ID collation.
function taskListCreatedOrder(tasks: Task[]): boolean {
  let previous: bigint | undefined;
  for (const { createdAt } of tasks) {
    // validTaskReadTimes already checked every timestamp. Parse the whole
    // second with its offset and add the fraction without rounding to ms.
    const zoneStart = createdAt.endsWith("Z") ? createdAt.length - 1 : createdAt.length - 6;
    const second = Date.parse(createdAt.slice(0, 19) + createdAt.slice(zoneStart));
    const ns = BigInt(createdAt.slice(20, zoneStart).padEnd(9, "0"));
    const instant = BigInt(second) * 1_000_000n + ns;
    if (previous !== undefined && instant > previous) return false;
    previous = instant;
  }
  return true;
}
function assertTask(value: unknown): asserts value is Task {
  if (!validTask(value)) throw new ApiError("invalid_response");
}
export async function taskTransport(
  path: string,
  signal: AbortSignal,
  body?: unknown,
  csrf?: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/tasks${path}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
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
  // A proxy can deny reads without returning the API's JSON envelope.
  // Only GETs get this fallback; ambiguous write responses stay unchanged.
  const denial =
    body !== undefined
      ? undefined
      : response.status === 401
        ? "unauthenticated"
        : response.status === 403
          ? "forbidden"
          : response.status === 404
            ? "not_found"
            : undefined;
  const data: unknown = await response.json().catch((error: unknown) => {
    if (denial && signal.aborted) throw error;
    throw new ApiError(denial ?? "invalid_response", response.status);
  });
  if (!response.ok)
    throw new ApiError(
      object(data) && typeof data.error === "string" && (!denial || data.error.trim())
        ? data.error
        : (denial ?? "internal"),
      response.status,
    );
  return data;
}
function taskListPageValue(
  params: URLSearchParams,
  key: "pageIdx" | "pageSize",
  fallback: number,
  max: number,
): number | null {
  const values = params.getAll(key);
  if (values.length === 0) return fallback;
  const value = Number(values[0]);
  return values.length === 1 &&
    integer(value, 1, max) &&
    String(value) === values[0]
    ? value
    : null;
}
// The backend returns all events for this task in ID order or rejects an
// oversized result. Do not sort or truncate a malformed history locally.
function validTaskTimeline(value: unknown, maxAttempts: number): value is TaskEvent[] {
  if (!Array.isArray(value) || value.length > 1000) return false;
  let lastID = 0;
  for (const event of value) {
    if (
      !object(event) ||
      !integer(event.id, lastID + 1) ||
      typeof event.action !== "string" ||
      typeof event.createdAt !== "string" ||
      !validTaskReadTimestamp(event.createdAt) ||
      !taskStates.includes(event.state as TaskState) ||
      !integer(event.attempt, 0, maxAttempts) ||
      !integer(event.resultVersion, 0)
    )
      return false;
    lastID = event.id;
  }
  return true;
}
// Both GET handlers only accept these explicit visibility values.
function validTaskVisibilityQuery(value: string): boolean {
  return value === "active" || value === "archived" || value === "all";
}
export const taskAPI = {
  async list(query: string, signal: AbortSignal): Promise<TaskList> {
    const data = await taskTransport(`?${query}`, signal);
    // Bind successful pages to the pagination and row filters sent to the server.
    // Leave malformed requests and other HTTP errors to the existing transport.
    // URLSearchParams is forgiving; Go rejects bad escapes, unescaped
    // semicolons and unsupported keys instead of accepting a wildcard query.
    if (query.startsWith("?") || query.includes(";"))
      throw new ApiError("invalid_response");
    try {
      // A literal encoded U+FFFD is valid; malformed UTF-8 is not.
      decodeURIComponent(query);
    } catch {
      throw new ApiError("invalid_response");
    }
    const params = new URLSearchParams(query);
    const listKeys = ["pageIdx", "pageSize", "taskName", "domainId", "state", "visibility"];
    for (const key of params.keys()) {
      if (!listKeys.includes(key)) throw new ApiError("invalid_response");
    }
    const pageIdx = taskListPageValue(params, "pageIdx", 1, 1_000_000);
    const pageSize = taskListPageValue(params, "pageSize", 20, 100);
    // Go accepts at most one nonempty value per explicit filter. A 2xx reply
    // must not silently bind an ambiguous query to its first value.
    for (const key of ["taskName", "domainId", "state", "visibility"]) {
      const values = params.getAll(key);
      if (values.length > 1 || values[0] === "")
        throw new ApiError("invalid_response");
    }
    const taskName = params.get("taskName");
    // The list handler bounds the decoded name in UTF-8 bytes, not code units.
    if (taskName !== null && new TextEncoder().encode(taskName).length > 64)
      throw new ApiError("invalid_response");
    const domainId = params.get("domainId");
    // Go's resource IDs allow only 1–128 ASCII identifier characters.
    if (domainId !== null && (domainId.length > 128 || /[^A-Za-z0-9_.-]/u.test(domainId)))
      throw new ApiError("invalid_response");
    const state = params.get("state");
    // Even an empty successful page must use a supported state filter.
    if (state !== null && !taskStates.includes(state as TaskState))
      throw new ApiError("invalid_response");
    const visibility = params.get("visibility");
    // List visibility is projected by a later SQL statement. A concurrent
    // archive/restore can change that flag after the list rows were selected.
    if (visibility !== null && !validTaskVisibilityQuery(visibility))
      throw new ApiError("invalid_response");
    if (
      !object(data) ||
      !object(data.page) ||
      !Array.isArray(data.tasks) ||
      pageSize === null ||
      data.tasks.length > pageSize ||
      !data.tasks.every(
        (task) =>
          validTask(task) &&
          validTaskReadTimes(task) &&
          task.sourceState === taskReadSource[task.state] &&
          validTaskReadAttempt(task) &&
          (!taskName || task.taskName === taskName) &&
          (!domainId || task.domainId === domainId) &&
          (!state || task.state === state),
      ) ||
      typeof data.exhausted !== "boolean" ||
      pageIdx === null ||
      data.page.pageIdx !== pageIdx ||
      data.page.pageSize !== pageSize ||
      !integer(data.page.total, 0) ||
      !integer(data.page.totalPage, 0)
    )
      throw new ApiError("invalid_response");
    const list = data as unknown as TaskList;
    // COUNT and SELECT can see different rows, but Go derives totalPage from
    // that count and exhausted from the same count plus the returned row count.
    const { total, totalPage } = list.page;
    if (
      totalPage !== Math.ceil(total / pageSize) ||
      list.exhausted !== ((pageIdx - 1) * pageSize + list.tasks.length >= total) ||
      new Set(list.tasks.map((task) => task.taskUUID)).size !== list.tasks.length ||
      !taskListCreatedOrder(list.tasks)
    )
      throw new ApiError("invalid_response");
    return list;
  },
  async kinds(signal: AbortSignal): Promise<TaskKind[]> {
    const data = await taskTransport("/kinds", signal);
    if (!object(data) || !Array.isArray(data.kinds))
      throw new ApiError("invalid_response");
    const names = new Set<string>();
    for (const kind of data.kinds) {
      if (
        !object(kind) ||
        typeof kind.taskName !== "string" ||
        !/^[a-z][a-z0-9_.]{0,63}$/u.test(kind.taskName) ||
        names.has(kind.taskName) ||
        (kind.scope !== "platform" && kind.scope !== "domain") ||
        !integer(kind.payloadVersion, 1) ||
        !integer(kind.maxAttempts, 1, 5) ||
        // The registry exposes whole seconds, rounding sub-second timeouts down.
        !integer(kind.timeoutSeconds, 0, 3600)
      )
        throw new ApiError("invalid_response");
      names.add(kind.taskName);
    }
    return data.kinds as TaskKind[];
  },
  async detail(
    id: string,
    signal: AbortSignal,
    visibility = "active",
  ): Promise<TaskDetail> {
    const data = await taskTransport(
      `/detail?${new URLSearchParams({ taskUUID: id, ...(visibility !== "active" ? { visibility } : {}) })}`,
      signal,
    );
    if (!validTaskVisibilityQuery(visibility) || !object(data))
      throw new ApiError("invalid_response");
    assertTask(data.task);
    if (
      data.task.taskUUID !== id ||
      !validTaskReadTimes(data.task) ||
      data.task.sourceState !== taskReadSource[data.task.state] ||
      !validTaskReadAttempt(data.task) ||
      // The separate timeline query may see a newer attempt than the task
      // row. Only bind it to maxAttempts, which is immutable in storage.
      !validTaskTimeline(data.events, data.task.maxAttempts) ||
      (visibility === "active" && data.task.archived) ||
      (visibility === "archived" && !data.task.archived)
    )
      throw new ApiError("invalid_response");
    return data as unknown as TaskDetail;
  },
  async submit(
    input: SubmitInput,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ): Promise<Submission> {
    const sent = { ...input, ...proof };
    const data = await taskTransport("/submit", signal, sent, csrf);
    if (!object(data) || typeof data.replayed !== "boolean")
      throw new ApiError("invalid_response");
    assertTask(data.task);
    // The server reads both new and replayed rows by the submitted kind,
    // domain and idempotency key, and requires the requested payload version.
    if (
      data.task.taskName !== sent.taskName ||
      data.task.domainId !== sent.domainId ||
      data.task.payloadVersion !== sent.payloadVersion ||
      data.task.parentTaskUUID !== ""
    )
      throw new ApiError("invalid_response");
    return data as unknown as Submission;
  },
  async cancel(
    id: string,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ): Promise<Task> {
    const data = await taskTransport(
      "/cancel",
      signal,
      { taskUUID: id, ...proof },
      csrf,
    );
    if (!object(data)) throw new ApiError("invalid_response");
    assertTask(data.task);
    if (data.task.taskUUID !== id) throw new ApiError("invalid_response");
    return data.task;
  },
  async recover(
    id: string,
    key: string,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ): Promise<Submission> {
    const data = await taskTransport(
      "/recover",
      signal,
      { taskUUID: id, idempotencyKey: key, ...proof },
      csrf,
    );
    if (!object(data) || typeof data.replayed !== "boolean")
      throw new ApiError("invalid_response");
    assertTask(data.task);
    if (data.task.parentTaskUUID !== id || data.task.taskUUID === id)
      throw new ApiError("invalid_response");
    return data as unknown as Submission;
  },
};
export function taskError(error: unknown): string {
  const specific: Record<string, string> = {
    network:
      "连接中断，操作结果尚未确认。请核对重新读取的服务器状态；重试提交必须使用同一个幂等键及新的验证码。",
    invalid_response:
      "服务器结果无法确认。请刷新任务状态；不要换用新的幂等键重复提交。",
    idempotency_conflict:
      "幂等键已用于不同的任务内容。请核对原任务，不要自动重试。",
    invalid_state: "任务状态已经改变，当前操作不可用。请核对最新服务器状态。",
    task_terminal: "任务已进入终态，不能再取消。请核对服务器返回的实际结果。",
    task_not_recoverable:
      "此任务不能恢复；只有服务器允许的失败或死信任务可创建新的恢复任务。",
    unknown_task_kind: "服务器未登记此任务种类，不能提交。",
    task_archived: "任务已归档，请先恢复可见性，再创建恢复任务。",
    visibility_conflict: "任务可见性已改变，请重新预览并核对版本。",
    task_not_archivable: "仅可归档已结束的平台健康任务；请重新预览。",
    invalid_before: "截止时间必须是有效 UTC 时间，且不能晚于服务器当前时间。",
    control_version_conflict: "计划控制版本已改变，请重新读取后核对。",
    authorization_epoch_changed:
      "计划授权已失效，不能重新启用；请创建新的计划。",
    invalid_start_at: "首次时间须为 UTC 整秒，且至少比服务器当前时间晚 60 秒。",
    unsupported_schedule_kind: "仅支持已登记的平台健康检查周期计划。",
    domain_route_required:
      "域连接检测须通过域连接页面明确提交，不支持通用恢复。",
    audit_route_required:
      "审计导出须通过操作审计页面创建，请在那里重新提交导出条件。",
    operational_log_route_required:
      "运行日志诊断包须通过「运行日志与诊断包」页面提交或取消，并重新核验当前权限。",
    directory_route_required:
      "目录任务须通过对应版本的专用接口操作。字典 3 可在「字典 3 目录采集」页面处理；字典 4 的「组成员」页面仅查看已保存结果，采集和取消仍需专用 API。请先核对任务版本。",
    user_asset_export_route_required:
      "用户资产导出须通过「用户资产」页面的专用导出面板核验权限和操作。该页面不会按此任务 ID 自动恢复；请保留原导出操作记录。",
    group_asset_export_route_required:
      "组资产导出须通过「组资产」页面的专用导出面板核验权限和操作。该页面不会按此任务 ID 自动恢复；请保留原导出操作记录。",
    computer_asset_export_route_required:
      "计算机资产导出须通过「计算机资产」页面的专用导出面板核验权限和操作。该页面不会按此任务 ID 自动恢复；请保留原导出操作记录。",
  };
  return error instanceof ApiError
    ? (specific[error.code] ??
        accessMessages[error.code] ??
        `任务操作失败（${error.code}），请刷新后核对。`)
    : "任务请求失败，请刷新服务器状态。";
}
