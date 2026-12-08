import { ApiError } from "./api";
import { validUTC } from "./audit-history";
import { object, integer } from "./task-api";
import {
  messageQueryBody,
  messageSubTypes,
  messageTimeKey,
  type MessageQuery,
  type MessageSubType,
} from "./message-query";

export const messageOperations = [
  "POST /api/messages/query",
  "GET /api/messages/page",
  "GET /api/messages/locate",
  "POST /api/messages/read",
  "GET /api/messages/read-operation",
  "POST /api/messages/bulk-read",
  "GET /api/messages/bulk-read-operation",
  "POST /api/messages/bulk-read-cancel",
] as const;
export interface MessageEntry {
  messageId: string;
  taskUUID: string;
  type: "task_result";
  subType: MessageSubType;
  title: string;
  description: string;
  scopeKind: "platform";
  domainId: "";
  occurredAt: string;
  ingestedAt: string;
  read: boolean;
  firstReadAt: string | null;
}
export interface MessageSnapshot {
  resultId: string;
  confirmedAt: string;
  expiresAt: string;
  items: MessageEntry[];
  total: number;
  counts: { all: number; unread: number; read: number };
  offset: number;
  limit: number;
}
export interface MessageLocation {
  resultId: string;
  found: boolean;
  index: number;
  page: number;
}
export const messageID = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const fail = (): never => {
  throw new ApiError("invalid_response");
};
export function validMessageEntry(v: unknown): v is MessageEntry {
  return (
    object(v) &&
    exact(v, [
      "messageId",
      "taskUUID",
      "type",
      "subType",
      "title",
      "description",
      "scopeKind",
      "domainId",
      "occurredAt",
      "ingestedAt",
      "read",
      "firstReadAt",
    ]) &&
    messageID(v.messageId) &&
    messageID(v.taskUUID) &&
    v.type === "task_result" &&
    messageSubTypes.includes(v.subType as MessageSubType) &&
    typeof v.title === "string" &&
    typeof v.description === "string" &&
    v.scopeKind === "platform" &&
    v.domainId === "" &&
    validUTC(v.occurredAt) &&
    validUTC(v.ingestedAt) &&
    typeof v.read === "boolean" &&
    (v.read ? validUTC(v.firstReadAt) : v.firstReadAt === null)
  );
}
export function validMessageSnapshot(v: unknown): v is MessageSnapshot {
  return (
    object(v) &&
    exact(v, [
      "resultId",
      "confirmedAt",
      "expiresAt",
      "items",
      "total",
      "counts",
      "offset",
      "limit",
    ]) &&
    messageID(v.resultId) &&
    validUTC(v.confirmedAt) &&
    validUTC(v.expiresAt) &&
    messageTimeKey(v.expiresAt) > messageTimeKey(v.confirmedAt) &&
    integer(v.total, 0, 1000) &&
    integer(v.offset, 0, Number.MAX_SAFE_INTEGER) &&
    integer(v.limit, 1, 200) &&
    object(v.counts) &&
    exact(v.counts, ["all", "unread", "read"]) &&
    integer(v.counts.all, 0, 1000) &&
    integer(v.counts.unread, 0, 1000) &&
    integer(v.counts.read, 0, 1000) &&
    v.counts.all === v.counts.unread + v.counts.read &&
    v.total <= v.counts.all &&
    Array.isArray(v.items) &&
    v.items.every(validMessageEntry) &&
    v.items.length === Math.max(0, Math.min(v.limit, v.total - v.offset)) &&
    v.items.filter((row) => row.read).length <= v.counts.read &&
    v.items.filter((row) => !row.read).length <= v.counts.unread &&
    new Set(v.items.map((row) => row.messageId)).size === v.items.length
  );
}
export async function messageRequest(
  path: string,
  signal: AbortSignal,
  body?: unknown,
  csrfToken?: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/messages${path}`, {
      method: body === undefined ? "GET" : "POST",
      signal,
      credentials: "same-origin",
      cache: "no-store",
      headers:
        body === undefined
          ? {}
          : {
              "Content-Type": "application/json",
              "X-CSRF-Token": csrfToken ?? "",
            },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiError("network");
  }
  // A gateway may return HTML or omit the JSON error on denied reads.
  // Keep those reads out of the retryable response-error path; POST uncertainty
  // and real server error codes keep their existing handling.
  const readDenial =
    body === undefined
      ? response.status === 401
        ? "unauthenticated"
        : response.status === 403
          ? "forbidden"
          : undefined
      : undefined;
  const value = await response.json().catch(() => {
    if (readDenial && signal.aborted) throw new DOMException("Aborted", "AbortError");
    throw new ApiError(readDenial ?? "invalid_response", response.status);
  });
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  if (!response.ok)
    throw new ApiError(
      object(value) &&
        typeof value.error === "string" &&
        (!readDenial ||
          /^[a-z][a-z0-9_]{0,63}$/u.exec(value.error)?.[0] === value.error)
        ? value.error
        : (readDenial ?? "internal"),
      response.status,
    );
  return value;
}
function messagePrecedes(a: MessageEntry, b: MessageEntry, sort: MessageQuery["sort"]) {
  const before = messageTimeKey(a.occurredAt);
  const after = messageTimeKey(b.occurredAt);
  return before === after
    ? a.messageId < b.messageId
    : sort === "asc" ? before < after : before > after;
}

function disjointPageOrder(
  previousOffset: number,
  previous: MessageEntry[],
  next: MessageSnapshot,
  sort: MessageQuery["sort"],
): boolean {
  if (previous.length === 0 || next.items.length === 0) return true;
  // Each row has a fixed position in the same sorted result. Overlapping
  // pages already share unchanged rows; disjoint pages must agree at the
  // facing edges even when positions between them were never loaded.
  if (previousOffset + previous.length <= next.offset)
    return messagePrecedes(previous[previous.length - 1], next.items[0], sort);
  if (next.offset + next.items.length <= previousOffset)
    return messagePrecedes(next.items[next.items.length - 1], previous[0], sort);
  return true;
}

function withinKnownMessageCounts(
  previousOffset: number,
  previousRows: MessageEntry[],
  next: MessageSnapshot,
): boolean {
  let read = 0, unread = 0;
  const add = (row: MessageEntry) => {
    if (row.read) read++;
    else unread++;
  };
  for (const row of previousRows) add(row);
  const delta = next.offset - previousOffset;
  for (const [index, row] of next.items.entries()) {
    const relative = delta + index;
    if (relative < 0 || relative >= previousRows.length) add(row);
  }
  // Counts cover the immutable base, including rows outside either page.
  return read <= next.counts.read && unread <= next.counts.unread;
}

// Apply the server's confirmation-relative default in UTC, preserving the
// exact fractional instant at both edges (Date.parse itself rounds to ms).
function messageInstant(value: string): bigint {
  const key = messageTimeKey(value);
  return BigInt(Date.parse(key.slice(0, 19) + "Z")) * 1_000_000n +
    BigInt(key.slice(19));
}
const defaultWindowNanoseconds = 168n * 60n * 60n * 1_000_000_000n;

export function matchesMessageQuery(
  value: MessageSnapshot,
  query: MessageQuery,
) {
  const body = messageQueryBody(query);
  const end = messageInstant(body.end ?? value.confirmedAt);
  const start = body.start
    ? messageInstant(body.start)
    : end - defaultWindowNanoseconds;
  return (
    value.total === value.counts[query.readFilter] &&
    value.items.every((row, index) => {
      if (
        (query.readFilter !== "all" &&
          row.read !== (query.readFilter === "read")) ||
        (query.subType && row.subType !== query.subType) ||
        !row.title.includes(query.keyword)
      )
        return false;
      const time = messageInstant(row.occurredAt);
      if (time < start || time >= end) return false;
      const previous = value.items[index - 1];
      return !previous || messagePrecedes(previous, row, query.sort);
    })
  );
}
export interface MessageReadInput {
  resultId: string;
  messageId: string;
  operationId: string;
}
export interface MessageReadReceipt extends MessageReadInput {
  firstReadAt: string;
  committedAt: string;
  progress: {
    target: 1;
    processed: 1;
    newlyRead: number;
    alreadyRead: number;
    failed: 0;
    remaining: 0;
  };
}
export function validMessageReadInput(v: unknown): v is MessageReadInput {
  return (
    object(v) &&
    exact(v, ["resultId", "messageId", "operationId"]) &&
    messageID(v.resultId) &&
    messageID(v.messageId) &&
    messageID(v.operationId)
  );
}
export function validMessageReadReceipt(
  v: unknown,
  input: MessageReadInput,
): v is MessageReadReceipt {
  return (
    object(v) &&
    exact(v, [
      "resultId",
      "messageId",
      "operationId",
      "firstReadAt",
      "committedAt",
      "progress",
    ]) &&
    v.resultId === input.resultId &&
    v.messageId === input.messageId &&
    v.operationId === input.operationId &&
    validUTC(v.firstReadAt) &&
    validUTC(v.committedAt) &&
    object(v.progress) &&
    exact(v.progress, [
      "target",
      "processed",
      "newlyRead",
      "alreadyRead",
      "failed",
      "remaining",
    ]) &&
    v.progress.target === 1 &&
    v.progress.processed === 1 &&
    v.progress.failed === 0 &&
    v.progress.remaining === 0 &&
    integer(v.progress.newlyRead, 0, 1) &&
    integer(v.progress.alreadyRead, 0, 1) &&
    v.progress.newlyRead + v.progress.alreadyRead === 1 &&
    // A new read stores the same server instant as the operation receipt.
    // An existing first-read timestamp comes from a separate operation.
    (v.progress.newlyRead === 0 ||
      messageTimeKey(v.firstReadAt) === messageTimeKey(v.committedAt))
  );
}
export const messageAPI = {
  async markRead(input: MessageReadInput, csrf: string, signal: AbortSignal) {
    const sent = { ...input };
    if (!validMessageReadInput(sent)) throw new ApiError("invalid_input");
    const value = await messageRequest("/read", signal, sent, csrf);
    if (!validMessageReadReceipt(value, sent)) return fail();
    return value;
  },
  async readOperation(input: MessageReadInput, signal: AbortSignal) {
    const sent = { ...input };
    if (!validMessageReadInput(sent)) throw new ApiError("invalid_input");
    const value = await messageRequest(
      `/read-operation?${new URLSearchParams({ operationId: sent.operationId })}`,
      signal,
    );
    if (!validMessageReadReceipt(value, sent)) return fail();
    return value;
  },
  async query(query: MessageQuery, csrf: string, signal: AbortSignal) {
    const sent = { ...query };
    const body = messageQueryBody(sent),
      value = await messageRequest("/query", signal, body, csrf);
    if (
      !validMessageSnapshot(value) ||
      value.offset !== 0 ||
      value.limit !== sent.limit ||
      !matchesMessageQuery(value, sent)
    )
      return fail();
    return value;
  },
  async page(
    snapshot: MessageSnapshot,
    offset: number,
    signal: AbortSignal,
    query?: MessageQuery,
  ) {
    if (
      !messageID(snapshot.resultId) ||
      !integer(offset, 0, Number.MAX_SAFE_INTEGER)
    )
      throw new ApiError("invalid_input");
    // Bind both the URL and the post-await checks to this confirmed result.
    const { resultId, limit, total, confirmedAt, expiresAt } = snapshot;
    const counts = { ...snapshot.counts };
    const previousOffset = snapshot.offset;
    const previousRows = snapshot.items.map((row) => ({ ...row }));
    const previousPositions = new Map(
      previousRows.map((row, index) => [row.messageId, index] as const),
    );
    const sentQuery = query === undefined ? undefined : { ...query };
    const params = new URLSearchParams({
      resultId,
      offset: String(offset),
      limit: String(limit),
    });
    const value = await messageRequest(`/page?${params}`, signal);
    if (
      !validMessageSnapshot(value) ||
      value.resultId !== resultId ||
      value.offset !== offset ||
      value.limit !== limit ||
      value.total !== total ||
      value.confirmedAt !== confirmedAt ||
      value.expiresAt !== expiresAt ||
      value.counts.all !== counts.all ||
      value.counts.unread !== counts.unread ||
      value.counts.read !== counts.read ||
      !withinKnownMessageCounts(previousOffset, previousRows, value) ||
      (sentQuery !== undefined &&
        (!matchesMessageQuery(value, sentQuery) ||
          !disjointPageOrder(previousOffset, previousRows, value, sentQuery.sort))) ||
      value.items.some((row, index) => {
        // A confirmed result never moves an ID or changes a known position,
        // even when the new page starts at a different offset.
        const previousIndex = offset - previousOffset + index;
        const knownIndex = previousPositions.get(row.messageId);
        const previousRow = previousRows[previousIndex];
        return (
          (knownIndex !== undefined && knownIndex !== previousIndex) ||
          (previousRow !== undefined &&
            Object.entries(row).some(
              ([key, item]) => item !== previousRow[key as keyof MessageEntry],
            ))
        );
      })
    )
      return fail();
    return value;
  },
  async locate(
    snapshot: MessageSnapshot,
    id: string,
    signal: AbortSignal,
  ): Promise<MessageLocation> {
    if (!messageID(snapshot.resultId) || !messageID(id))
      throw new ApiError("invalid_message_id");
    const { resultId, limit, total, offset, items } = snapshot;
    // Page and Locate use the same frozen result membership and order.
    const rowCount = items.length;
    const rowIndex = items.findIndex((row) => row.messageId === id);
    const params = new URLSearchParams({
      resultId,
      messageId: id,
      limit: String(limit),
    });
    const value = await messageRequest(`/locate?${params}`, signal);
    if (
      !object(value) ||
      !exact(value, ["resultId", "found", "index", "page"]) ||
      value.resultId !== resultId ||
      typeof value.found !== "boolean" ||
      (value.found
        ? !integer(value.index, 0, total - 1) ||
          value.page !==
            Math.floor((value.index as number) / limit) + 1 ||
          (rowIndex >= 0
            ? value.index !== offset + rowIndex
            : value.index >= offset && value.index - offset < rowCount)
        : value.index !== -1 || value.page !== 0 || rowIndex >= 0)
    )
      return fail();
    return value as unknown as MessageLocation;
  },
};
