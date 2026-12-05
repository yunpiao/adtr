import { afterEach, expect, it, vi } from "vitest";
import { emptyBundleQuery, emptyLogQuery, logAPI, type BundleDetail } from "./operational-log-api";
const time = "2026-10-07T00:00:00.000001Z", end = "2026-10-07T01:00:00.000001Z";
const page = (total: number) => ({ pageIdx: 1, pageSize: 20, total, totalPage: total ? 1 : 0 });
const result = {
  page: page(0), List: [], exhausted: true,
  selection: { startTm: time, endTm: end, systemType: ["api"] },
  coverage: { mode: "best_effort", gapsPossible: true, journalCreatedAt: time, firstRecordedAt: null },
};
const bundle: BundleDetail = {
  task: {
    taskUUID: "00000000-0000-4000-8000-000000000001", taskName: "system.logs_bundle",
    domainId: "platform", payloadVersion: 1, state: "queued", sourceState: "PENDING",
    error: "", createdAt: time, updatedAt: time, attempt: 0, maxAttempts: 1, progress: 0,
    resultVersion: 0, result: {}, cursor: {}, parentTaskUUID: "", terminalAt: null,
    archived: false, visibilityVersion: 0,
  },
  downloadReady: false, artifactStatus: "not_ready",
};
const history = { page: page(1), list: [bundle], exhausted: true };
function hold() {
  let settle!: (r: Response) => void;
  const promise = new Promise<Response>(r => { settle = r; });
  const f = vi.fn(() => promise);
  vi.stubGlobal("fetch", f);
  return { f, reply: (v: unknown, identity = "1") => settle(Response.json(v, {
    headers: { "X-ADTR-User-ID": identity },
  })) };
}
afterEach(() => vi.unstubAllGlobals());
it.each([true, false])("validates list against sent filters (%s)", async (valid) => {
  const q = { ...emptyLogQuery(), startTm: time, endTm: end };
  q.systemType.splice(1);
  const w = hold(), signal = new AbortController().signal;
  const p = logAPI.list(q, signal, 1);
  q.systemType[0] = "worker";
  if (valid) { q.startTm = "changed"; q.pageIdx = 2; }
  w.reply(valid ? result : { ...result, selection: { ...result.selection, systemType: ["worker"] } });
  if (valid) await expect(p).resolves.toEqual(result);
  else await expect(p).rejects.toMatchObject({ code: "invalid_response" });
  const params = new URLSearchParams({ pageIdx: "1", pageSize: "20", startTm: time, endTm: end, systemType: "api" });
  expect(w.f).toHaveBeenCalledWith(`/api/system/logs?${params}`, expect.objectContaining({ method: "GET", signal }));
});
it.each([true, false])("validates history against sent filters (%s)", async (valid) => {
  const q = emptyBundleQuery();
  const status = valid ? "queued" : "succeeded";
  q.status.push(status);
  const w = hold(), signal = new AbortController().signal;
  const p = logAPI.history(q, signal, 1);
  q.status[0] = valid ? "succeeded" : "queued";
  if (valid) q.pageIdx = 2;
  w.reply(history);
  if (valid) await expect(p).resolves.toEqual(history);
  else await expect(p).rejects.toMatchObject({ code: "invalid_response" });
  expect(w.f).toHaveBeenCalledWith(`/api/system/logs/bundles/history?pageIdx=1&pageSize=20&status=${status}`, expect.objectContaining({ method: "GET", signal }));
});
it("preserves identity and denial checks before resolving filters", async () => {
  const w = hold(), signal = new AbortController().signal;
  const p = logAPI.history(emptyBundleQuery(), signal, 1);
  w.reply(history, "2");
  await expect(p).rejects.toMatchObject({ code: "unauthenticated", status: 401 });
  vi.stubGlobal("fetch", vi.fn(async () => new Response("forbidden", { status: 403 })));
  await expect(logAPI.list(emptyLogQuery(), signal, 1)).rejects.toMatchObject({ code: "forbidden", status: 403 });
});
