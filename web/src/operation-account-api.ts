import { ApiError } from "./api";
import { accessMessages, type PageInfo, type Proof } from "./access-api";
import { integer, object } from "./task-api";
import { validDNS, validDomainID, validRevision } from "./domain-api";

export const operationAccountOperations = [
  "GET /api/operation-accounts",
  "GET /api/operation-accounts/domains",
  "GET /api/operation-accounts/detail",
  "GET /api/operation-accounts/mutation",
  "POST /api/operation-accounts/create",
  "POST /api/operation-accounts/update",
  "POST /api/operation-accounts/delete",
] as const;
export type OperationAccountOperation =
  (typeof operationAccountOperations)[number];
export type MutationKind = "create" | "update" | "delete";
export interface OperationAccount {
  accountId: string;
  domainId: string;
  domain: string;
  label: string;
  revision: string;
  credentialRevision: string;
  credentialConfigured: true;
  createdAt: string;
  updatedAt: string;
  storageState: "saved";
  verificationState: "unverified";
}
export interface AccountDomain {
  domainId: string;
  domain: string;
  revision: string;
}
export interface AccountList {
  page: PageInfo;
  List: OperationAccount[];
  exhausted: boolean;
}
export interface AccountDomainList {
  page: PageInfo;
  domains: AccountDomain[];
  exhausted: boolean;
}
export interface OperationReceipt {
  result: "SUCCESS";
  operation: MutationKind;
  accountId: string;
  domainId: string;
  revision: string;
  credentialRevision: string;
  replayed: boolean;
  verificationState: "unverified";
  deleted: boolean;
  currentRevision: string;
  currentCredentialRevision: string;
}
export interface CreateAccountInput {
  domainId: string;
  expectedDomainRevision: string;
  username: string;
  password: string;
  idempotencyKey: string;
  label?: string;
}
export interface UpdateAccountInput {
  accountId: string;
  expectedRevision: string;
  idempotencyKey: string;
  label?: string;
  username?: string;
  password?: string;
}
export interface DeleteAccountInput {
  accountId: string;
  expectedRevision: string;
  confirmAccountId: string;
  idempotencyKey: string;
}
const exact = (value: Record<string, unknown>, keys: string[]) =>
  Object.keys(value).length === keys.length &&
  Object.keys(value).every((key) => keys.includes(key));
const canonicalDNS = (value: unknown): value is string =>
  typeof value === "string" &&
  validDNS(value) &&
  value === value.toLowerCase().replace(/\.$/u, "");
// Go projects these fields in UTC. Validate the calendar and compare the
// full fractional seconds without rewriting the returned timestamps.
function utcOrder(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const pattern =
    /^(\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)(?:\.(\d{1,9}))?Z$/u;
  const match = pattern.exec(value);
  if (!match || match[0] !== value) return null;
  const wall = match[1];
  const second = new Date(`${wall}Z`);
  if (
    !Number.isFinite(second.getTime()) ||
    second.toISOString().slice(0, 19) !== wall
  )
    return null;
  return wall + (match[2] ?? "").padEnd(9, "0");
}
export const validAccountID = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
export const validAccountLabel = (value: unknown): value is string =>
  typeof value === "string" &&
  value === value.trim() &&
  Array.from(value).length <= 50 &&
  new TextEncoder().encode(value).length <= 200 &&
  !/[\p{Cc}\ud800-\udfff]/u.test(value);
export function validOperationAccount(
  value: unknown,
): value is OperationAccount {
  if (!object(value)) return false;
  const created = utcOrder(value.createdAt),
    updated = utcOrder(value.updatedAt);
  return (
    exact(value, [
      "accountId",
      "domainId",
      "domain",
      "label",
      "revision",
      "credentialRevision",
      "credentialConfigured",
      "createdAt",
      "updatedAt",
      "storageState",
      "verificationState",
    ]) &&
    validAccountID(value.accountId) &&
    validDomainID(value.domainId) &&
    canonicalDNS(value.domain) &&
    validAccountLabel(value.label) &&
    validRevision(value.revision) &&
    validRevision(value.credentialRevision) &&
    BigInt(value.credentialRevision) <= BigInt(value.revision) &&
    value.credentialConfigured === true &&
    created !== null &&
    updated !== null &&
    updated >= created &&
    value.storageState === "saved" &&
    value.verificationState === "unverified"
  );
}
export function validOperationReceipt(
  value: unknown,
): value is OperationReceipt {
  return (
    object(value) &&
    exact(value, [
      "result",
      "operation",
      "accountId",
      "domainId",
      "revision",
      "credentialRevision",
      "replayed",
      "verificationState",
      "deleted",
      "currentRevision",
      "currentCredentialRevision",
    ]) &&
    value.result === "SUCCESS" &&
    ["create", "update", "delete"].includes(String(value.operation)) &&
    validAccountID(value.accountId) &&
    validDomainID(value.domainId) &&
    validRevision(value.revision) &&
    validRevision(value.credentialRevision) &&
    validRevision(value.currentRevision) &&
    validRevision(value.currentCredentialRevision) &&
    BigInt(value.credentialRevision) <= BigInt(value.revision) &&
    BigInt(value.currentRevision) >= BigInt(value.revision) &&
    BigInt(value.currentCredentialRevision) >=
      BigInt(value.credentialRevision) &&
    BigInt(value.currentCredentialRevision) <= BigInt(value.currentRevision) &&
    typeof value.replayed === "boolean" &&
    typeof value.deleted === "boolean" &&
    (value.operation !== "delete" || value.deleted) &&
    value.verificationState === "unverified"
  );
}
function validPage(
  value: unknown,
  length: number,
  exhausted: unknown,
  query: string,
): value is PageInfo {
  if (
    !object(value) ||
    !exact(value, ["pageIdx", "pageSize", "total", "totalPage"]) ||
    !integer(value.pageIdx, 1, 1000000) ||
    !(integer(value.pageSize, 1, 100) || value.pageSize === -1) ||
    !integer(value.total, 0) ||
    !integer(value.totalPage, 0) ||
    typeof exhausted !== "boolean"
  )
    return false;
  const params = new URLSearchParams(query),
    indices = params.getAll("pageIdx"),
    sizes = params.getAll("pageSize");
  if (
    indices.length > 1 ||
    sizes.length > 1 ||
    String(value.pageIdx) !== (indices[0] ?? "1") ||
    String(value.pageSize) !== (sizes[0] ?? "20")
  )
    return false;
  const size = value.pageSize === -1 ? 1000 : value.pageSize;
  if (value.pageSize === -1 && (value.pageIdx !== 1 || value.total > 1000))
    return false;
  // COUNT and the page SELECT can see different committed rows. Check the
  // limit and the server's exhaustion formula, not an exact row count.
  const offset = (value.pageIdx - 1) * size;
  return (
    value.totalPage === Math.ceil(value.total / size) &&
    length <= size &&
    exhausted === (offset + length >= value.total)
  );
}
async function transport(
  path: string,
  signal: AbortSignal,
  body?: unknown,
  csrf?: string,
  actor?: number,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/operation-accounts${path}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      cache: "no-store",
      signal,
      headers:
        body === undefined
          ? {}
          : { "Content-Type": "application/json", "X-CSRF-Token": csrf ?? "" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiError("network");
  }
  if (
    response.ok &&
    actor !== undefined &&
    response.headers.get("X-ADTR-User-ID") !== String(actor)
  )
    throw new ApiError("domain_source_identity_changed", 401);
  // A proxy-generated denial may not have the API's JSON error envelope.
  // Keep ordinary GET handling distinct from ambiguous POST outcomes.
  const deniedRead =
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
    if (deniedRead && signal.aborted) throw error;
    throw new ApiError(deniedRead ?? "invalid_response", response.status);
  });
  if (!response.ok)
    throw new ApiError(
      object(data) &&
      typeof data.error === "string" &&
      (!deniedRead || data.error.trim() !== "")
        ? data.error
        : deniedRead ?? "internal",
      response.status,
    );
  return data;
}
const invalid = (): never => {
  throw new ApiError("invalid_response");
};
async function mutate(
  kind: MutationKind,
  input: CreateAccountInput | UpdateAccountInput | DeleteAccountInput,
  proof: Proof,
  csrf: string,
  signal: AbortSignal,
): Promise<OperationReceipt> {
  const body = { ...input, ...proof };
  // Validate against the request snapshot, not the caller's mutable form.
  const accountId = "accountId" in body ? body.accountId : undefined;
  const domainId = "domainId" in body ? body.domainId : undefined;
  const expectedRevision =
    "expectedRevision" in body ? body.expectedRevision : undefined;
  const data = await transport(`/${kind}`, signal, body, csrf);
  if (
    !validOperationReceipt(data) ||
    data.operation !== kind ||
    (kind === "create"
      ? !validDomainID(domainId) || data.domainId !== domainId
      : !validAccountID(accountId) ||
        data.accountId !== accountId ||
        !validRevision(expectedRevision) ||
        BigInt(data.revision) !== BigInt(expectedRevision) + 1n)
  )
    return invalid();
  return data;
}
function inAccountCreationOrder(rows: OperationAccount[]): boolean {
  let previous: string | null = null;
  for (const row of rows) {
    // ListTx sorts by created_at first. Keep database collation for ID ties.
    const created = utcOrder(row.createdAt);
    if (created === null || (previous !== null && created > previous))
      return false;
    previous = created;
  }
  return true;
}
// Within one page the live-parent join cannot give the same identifier
// two names, or the same canonical name two identifiers. A parent may
// legitimately appear in several rows with distinct account identifiers.
function consistentAccountParents(rows: OperationAccount[]): boolean {
  const namesByID = new Map<string, string>();
  const idsByName = new Map<string, string>();
  for (const { domainId, domain } of rows) {
    const name = namesByID.get(domainId), id = idsByName.get(domain);
    if ((name !== undefined && name !== domain) || (id !== undefined && id !== domainId))
      return false;
    namesByID.set(domainId, domain);
    idsByName.set(domain, domainId);
  }
  return true;
}
// Parse only after the transport succeeds. HTTP denials and explicit
// unsupported-filter errors still take precedence.
function accountReadQuery(query: string): URLSearchParams | null {
  if (
    query.startsWith("?") ||
    query.includes(";") ||
    new TextEncoder().encode(query).length > 32768
  )
    return null;
  try {
    decodeURIComponent(query);
  } catch {
    return null;
  }
  return new URLSearchParams(query);
}
// Check before URLSearchParams can replace an isolated surrogate with U+FFFD.
export function validOperationAccountKeyword(value: string): boolean {
  return (
    !/[\u0000\uD800-\uDFFF]/u.test(value) &&
    Array.from(value).length <= 50 &&
    new TextEncoder().encode(value).length <= 200
  );
}
function accountReadKeyword(params: URLSearchParams): string | null {
  const keywords = params.getAll("filterKeyword");
  const keyword = keywords[0] ?? "";
  return keywords.length <= 1 && validOperationAccountKeyword(keyword)
    ? keyword
    : null;
}
function acceptedParentDomainKeyword(query: string): string | null {
  const params = accountReadQuery(query);
  if (!params) return null;
  for (const key of params.keys()) {
    if (key !== "pageIdx" && key !== "pageSize" && key !== "filterKeyword")
      return null;
  }
  return accountReadKeyword(params);
}
function acceptedAccountDomains(query: string): Set<string> | null {
  const params = accountReadQuery(query);
  if (!params || accountReadKeyword(params) === null) return null;
  for (const key of params.keys()) {
    // Go returns 422 for any status filter; the only successful plaintext
    // flag is the legacy, explicitly disabled value 0.
    if (!["pageIdx", "pageSize", "filterDomain", "filterKeyword", "isPlaintext"].includes(key))
      return null;
  }
  const plaintext = params.getAll("isPlaintext");
  if (plaintext.length > 1 || (plaintext.length === 1 && plaintext[0] !== "0"))
    return null;
  const domains = new Set<string>();
  for (const value of params.getAll("filterDomain")) {
    if (/[^A-Za-z0-9.-]/u.test(value)) return null;
    const domain = value.toLowerCase().replace(/\.$/u, "");
    const labels = domain.split(".");
    if (
      domain.length > 253 ||
      labels.length < 2 ||
      labels.some(label =>
        !label || label.length > 63 || label.startsWith("-") || label.endsWith("-")
      ) ||
      // netip rejects only actual IPv4 addresses here. Numeric DNS labels
      // with leading zeroes or out-of-range octets are not IPv4 literals.
      (labels.length === 4 && labels.every(label =>
        /^(?:0|[1-9][0-9]{0,2})$/u.test(label) && Number(label) <= 255
      ))
    )
      return null;
    domains.add(domain);
    if (domains.size > 100) return null;
  }
  return domains;
}
export const operationAccountAPI = {
  async list(
    query: string,
    signal: AbortSignal,
    actor?: number,
  ): Promise<AccountList> {
    const data = await transport(
      `?${query}`,
      signal,
      undefined,
      undefined,
      actor,
    );
    // Validate the successful query shape and its canonical-domain filter.
    // Keyword matching still uses the database's own collation and count drift
    // between the independent COUNT and page statements remains valid.
    const requestedDomains = acceptedAccountDomains(query);
    if (
      requestedDomains === null ||
      !object(data) ||
      !exact(data, ["page", "List", "exhausted"]) ||
      !Array.isArray(data.List) ||
      !data.List.every(validOperationAccount) ||
      !inAccountCreationOrder(data.List) ||
      !consistentAccountParents(data.List) ||
      (requestedDomains.size > 0 &&
        !data.List.every((row) => requestedDomains.has(row.domain))) ||
      new Set(data.List.map((v) => v.accountId)).size !== data.List.length ||
      !validPage(data.page, data.List.length, data.exhausted, query)
    )
      return invalid();
    return data as unknown as AccountList;
  },
  async domains(
    query: string,
    signal: AbortSignal,
  ): Promise<AccountDomainList> {
    const data = await transport(`/domains?${query}`, signal);
    const keyword = acceptedParentDomainKeyword(query);
    if (
      keyword === null ||
      !object(data) ||
      !exact(data, ["page", "domains", "exhausted"]) ||
      !Array.isArray(data.domains) ||
      !data.domains.every(
        (v) =>
          object(v) &&
          exact(v, ["domainId", "domain", "revision"]) &&
          validDomainID(v.domainId) &&
          canonicalDNS(v.domain) &&
          validRevision(v.revision),
      ) ||
      new Set(data.domains.map((v) => v.domainId)).size !==
        data.domains.length ||
      new Set(data.domains.map((v) => v.domain)).size !== data.domains.length ||
      // Stored DNS names are lowercase ASCII. Check literal containment
      // for ASCII keywords with no uppercase letters, so JS does not have
      // to guess PostgreSQL's locale-specific lower() mapping.
      (!/[^\x20-\x7E]|[A-Z]/u.test(keyword) &&
        !data.domains.every((row) => row.domain.includes(keyword))) ||
      !validPage(data.page, data.domains.length, data.exhausted, query)
    )
      return invalid();
    return data as unknown as AccountDomainList;
  },
  async detail(
    accountId: string,
    signal: AbortSignal,
    actor?: number,
  ): Promise<OperationAccount> {
    const data = await transport(
      `/detail?${new URLSearchParams({ accountId })}`,
      signal,
      undefined,
      undefined,
      actor,
    );
    if (
      !object(data) ||
      !exact(data, ["account"]) ||
      !validOperationAccount(data.account) ||
      data.account.accountId !== accountId
    )
      return invalid();
    return data.account;
  },
  async receipt(key: string, signal: AbortSignal): Promise<OperationReceipt> {
    const data = await transport(
      `/mutation?${new URLSearchParams({ idempotencyKey: key })}`,
      signal,
    );
    if (
      !object(data) ||
      !exact(data, ["receipt"]) ||
      !validOperationReceipt(data.receipt) ||
      !data.receipt.replayed
    )
      return invalid();
    return data.receipt;
  },
  create: (
    input: CreateAccountInput,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ) => mutate("create", input, proof, csrf, signal),
  update: (
    input: UpdateAccountInput,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ) => mutate("update", input, proof, csrf, signal),
  delete: (
    input: DeleteAccountInput,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ) => mutate("delete", input, proof, csrf, signal),
};
export const uncertainOperationError = (error: unknown) =>
  !(error instanceof ApiError) ||
  error.status >= 500 ||
  ["network", "invalid_response"].includes(error.code);
export function operationAccountError(error: unknown): string {
  const messages: Record<string, string> = {
    ...accessMessages,
    network: "连接中断，操作结果尚未确认。请查询原操作回执。",
    invalid_response: "服务器结果无法安全确认，请查询原操作回执或重新读取。",
    not_found: "记录不存在或当前无权访问；不能据此确认删除或提交失败。",
    revision_conflict: "记录或所属域已改变，请重新读取并核对最新版本后再提交。",
    idempotency_conflict: "此操作编号已对应其他内容，请核对原操作回执。",
    no_change: "未检测到修改，请调整标签或明确替换凭据后提交。",
    operation_account_in_use:
      "此账户仍被连接引用或有尚未确认停止的使用，暂不能删除或替换。终态任务也可能尚未释放使用，请调查未解决的使用记录。",
    account_in_use:
      "此账户仍被连接引用或有尚未确认停止的使用，暂不能删除或替换。终态任务也可能尚未释放使用，请调查未解决的使用记录。",
    domain_key_unavailable: "部署未配置可用的凭据密钥，请联系部署管理员。",
    credential_key_unavailable: "部署凭据密钥暂不可用，请联系部署管理员。",
    tenant_not_configured: "租户尚未配置，暂不能管理操作账户。",
    account_confirmation_mismatch: "输入的完整账户 ID 与当前登记不一致。",
    tenant_domain_limit_exceeded:
      "租户当前域容量策略不满足要求，暂不能管理操作账户。",
    revision_exhausted: "登记版本已达到上限，请联系部署管理员。",
    credential_unavailable: "保存的凭据暂不可用，请联系部署管理员。",
    schema_incompatible: "服务数据库版本尚未就绪，请稍后重新读取。",
    tenant_expired: "租户已过期，暂不能管理操作账户。",
    domain_capacity_exceeded: "租户域容量策略不满足要求，暂不能管理操作账户。",
    plaintext_unavailable: "当前不支持明文查看或导出凭据。",
    unsupported_status_filter: "当前未定义状态筛选，请移除该条件。",
    result_too_large: "结果超过一次读取上限，请缩小筛选范围或使用分页。",
  };
  return error instanceof ApiError
    ? (messages[error.code] ?? "操作账户请求失败，请重新读取服务器状态后核对。")
    : "操作结果尚未确认，请查询原操作回执。";
}
