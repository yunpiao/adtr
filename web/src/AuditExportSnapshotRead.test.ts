import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";

const taskUUID = "00000000-0000-4000-8000-000000000011";
const signal = new AbortController().signal;
const task = {
  taskUUID,
  taskName: "audit.export",
  domainId: "platform",
  payloadVersion: 1,
  state: "succeeded",
  sourceState: "SUCCESS",
  error: "",
  createdAt: "2024-02-29T00:00:00Z",
  updatedAt: "2024-02-29T00:00:01Z",
  attempt: 1,
  maxAttempts: 5,
  progress: 100,
  resultVersion: 0,
  result: null,
  cursor: null,
  parentTaskUUID: "",
  terminalAt: null,
  archived: false,
  visibilityVersion: 0,
};
const valid = "2024-02-29T00:00:00.000000001Z";
const detail = { task, downloadReady: true, rowCount: 0, snapshotAt: valid };
const actor = { headers: { "X-ADTR-User-ID": "1" } };
const path = `/api/audit/exports/download?taskUUID=${taskUUID}`;
const notReady = {
  task: { ...task, state: "running", sourceState: "RUNNING" },
  downloadReady: false,
};

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["ready snapshot", detail, true],
  ["ready canonical path", { ...detail, downloadPath: path }, true],
  ["ready wrong task path", { ...detail, downloadPath: path.replace(/11$/, "12") }, false],
  ["ready unrelated path", { ...detail, downloadPath: "https://example.invalid/book.xlsx" }, false],
  ["ready extra query", { ...detail, downloadPath: path + "&unused=1" }, false],
  ["not ready with a row count", { ...notReady, rowCount: 0 }, false],
  ["not ready with a timestamp", { ...notReady, snapshotAt: valid }, false],
  ["not ready with a download path", { ...notReady, downloadPath: path }, false],
  ["not ready with successful task", { task, downloadReady: false }, false],
  ["running task without artifact metadata", notReady, true],
  ["older accepted timestamp precision", { ...detail, snapshotAt: "2024-02-29T00:00:00Z" }, true],
  ["pending metadata omitted", {
    task: { ...task, state: "queued", sourceState: "PENDING", progress: 0 },
    downloadReady: false,
  }, true],
  ["ready missing snapshot", { ...detail, snapshotAt: undefined }, false],
  ["ready empty snapshot", { ...detail, snapshotAt: "" }, false],
  ["ready non-leap day", { ...detail, snapshotAt: "1900-02-29T00:00:00Z" }, false],
  ["ready rolled midnight", { ...detail, snapshotAt: "2024-02-29T24:00:00Z" }, false],
  ["ready missing timezone", { ...detail, snapshotAt: "2024-02-29T00:00:00" }, false],
  ["ready precision overflow", { ...detail, snapshotAt: "2024-02-29T00:00:00.0000000001Z" }, false],
  ["not-ready malformed optional snapshot", { ...detail, downloadReady: false, snapshotAt: "invalid" }, false],
] as const)("audited export detail validates %s", async (_name, body, ok) => {
  const fetcher = vi.fn(async () => Response.json(body, actor));
  vi.stubGlobal("fetch", fetcher);
  const result = auditAPI.detail(taskUUID, signal, 1);
  if (ok) await expect(result).resolves.toEqual(body);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    `/api/audit/exports/detail?taskUUID=${taskUUID}`,
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("retains visibility-change HTTP error before validating the snapshot", async () => {
  vi.stubGlobal("fetch", vi.fn(async () =>
    Response.json({ error: "export_snapshot_changed" }, { status: 409 }),
  ));
  await expect(auditAPI.detail(taskUUID, signal, 1)).rejects.toMatchObject({
    code: "export_snapshot_changed",
    status: 409,
  });
});
