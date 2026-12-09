import { afterEach, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const id = "10000000-0000-4000-8000-000000000001";
const now = "2024-02-29T23:59:59.123456789Z";
function task() {
  const value = {
    taskUUID: id, taskName: "example", domainId: "platform", state: "retry_wait",
    payloadVersion: 1, sourceState: "RETRY", error: "", parentTaskUUID: "",
    createdAt: now, updatedAt: now, terminalAt: null as string | null,
    nextAttemptAt: "2024-03-01T01:00:00+01:00" as string | undefined,
    attempt: 1, maxAttempts: 3, progress: 50, resultVersion: 0,
    archived: false, visibilityVersion: 1, result: null, cursor: null,
  };
  return value as Omit<typeof value, "nextAttemptAt"> & { nextAttemptAt?: string };
}
afterEach(() => vi.unstubAllGlobals());
async function read(payload: unknown, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(payload, { status }));
  vi.stubGlobal("fetch", fetcher);
  try {
    return await taskAPI.detail(id, signal);
  } finally {
    expect(fetcher).toHaveBeenCalledWith(
      `/api/tasks/detail?taskUUID=${id}`, expect.objectContaining({ method: "GET", signal }),
    );
  }
}
it("preserves leap-day nanos and RFC3339 offset without rewriting", async () => {
  const value = { task: task(), events: [] };
  await expect(read(value)).resolves.toEqual(value);
});
it("preserves nullable terminalAt and omitted nextAttemptAt", async () => {
  const row = task();
  delete row.nextAttemptAt;
  const value = { task: row, events: [] };
  await expect(read(value)).resolves.toEqual(value);
});
it("preserves a non-null terminal timestamp", async () => {
  const row = task();
  delete row.nextAttemptAt;
  const value = { task: { ...row, state: "failed", sourceState: "FAILURE", terminalAt: "2000-02-29T00:00:00Z" }, events: [] };
  await expect(read(value)).resolves.toEqual(value);
});
for (const [field, malformed] of [
  ["createdAt", "2026-02-29T00:00:00Z"],
  ["updatedAt", "2026-04-31T00:00:00Z"],
  ["terminalAt", "2026-10-07T24:00:00Z"],
  ["nextAttemptAt", "2026-10-07T00:00:00"],
  ["updatedAt", "2026-10-07T00:00:00.1234567890Z"],
  ["updatedAt", "2026-10-07T00:00:00Z\n"],
  ["nextAttemptAt", "2026-10-07T00:00:00+24:00"],
] as const) {
  it(`rejects malformed ${field}: ${JSON.stringify(malformed)}`, async () => {
    const value = { task: { ...task(), [field]: malformed }, events: [] };
    await expect(read(value)).rejects.toMatchObject({ code: "invalid_response" });
  });
}
it("preserves HTTP 403 denial", async () => {
  await expect(read({ error: "forbidden" }, 403)).rejects.toMatchObject({
    code: "forbidden", status: 403,
  });
});

it.each(["queued", "running", "retry_wait", "cancel_requested"])(
  "rejects completion evidence on a nonterminal %s detail",
  async (state) => {
    const value = { task: { ...task(), state, terminalAt: now }, events: [] };
    await expect(read(value)).rejects.toMatchObject({ code: "invalid_response" });
  },
);

it("keeps a terminal legacy row whose completion time could not be backfilled", async () => {
  const row = task();
  delete row.nextAttemptAt;
  const value = { task: { ...row, state: "dead_letter", sourceState: "FAILURE", terminalAt: null }, events: [] };
  await expect(read(value)).resolves.toEqual(value);
});
