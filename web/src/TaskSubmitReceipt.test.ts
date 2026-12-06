import { afterEach, describe, expect, it, vi } from "vitest";
import { taskAPI, type SubmitInput } from "./task-api";

const input: SubmitInput = {
  taskName: "infrastructure.health", domainId: "platform",
  payloadVersion: 1, payload: {}, idempotencyKey: "health-fixture",
};
const proof = { actorPassword: "synthetic", totpCode: "000000" };
const csrf = "synthetic";
const task = (pin: SubmitInput) => ({
  taskUUID: "health-result", taskName: pin.taskName, domainId: pin.domainId,
  payloadVersion: pin.payloadVersion, state: "queued", sourceState: "",
  error: "", createdAt: "2026-12-06T00:00:00Z", updatedAt: "2026-12-06T00:00:00Z",
  attempt: 0, maxAttempts: 5, progress: 0, resultVersion: 0, result: {},
  cursor: {}, parentTaskUUID: "", terminalAt: null, archived: false,
  visibilityVersion: 0,
});
afterEach(() => vi.unstubAllGlobals());
function pending() {
  let reply!: (r: Response) => void;
  let fail!: (err: unknown) => void;
  const response = new Promise<Response>((resolve, reject) => { reply = resolve; fail = reject; });
  return { reply, fail, response };
}
function request(body: unknown, status = 200) {
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = taskAPI.submit({ ...input }, proof, csrf, signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/tasks/submit",
    expect.objectContaining({ method: "POST", signal, body: JSON.stringify({ ...input, ...proof }) }));
  return result;
}
describe("ordinary task submission binds the health receipt to the request", () => {
  it("retains new and idempotently replayed receipts", async () => {
    const fresh = { task: task(input), replayed: false };
    const replay = { task: { ...task(input), state: "succeeded" }, replayed: true };
    await expect(request(fresh)).resolves.toEqual(fresh);
    await expect(request(replay)).resolves.toEqual(replay);
  });

  it.each([
    { taskName: "infrastructure.other" },
    { domainId: "other-platform" },
    { payloadVersion: 2 },
    { parentTaskUUID: "old-health-task" },
  ])("rejects a different receipt identity", async changed => {
    for (const replayed of [false, true])
      await expect(request({ task: { ...task(input), ...changed }, replayed }))
        .rejects.toMatchObject({ code: "invalid_response" });
  });

  it("preserves the actual submitted scalars if a caller reuses an input object", async () => {
    const first = pending(), second = pending();
    const f = vi.fn().mockImplementation(() => second.response).mockResolvedValueOnce(first.response);
    vi.stubGlobal("fetch", f);
    const signal = new AbortController().signal;
    const reused = { ...input };
    const one = taskAPI.submit(reused, proof, csrf, signal);
    Object.assign(reused, { idempotencyKey: "health-fixture-2" });
    const two = taskAPI.submit(reused, proof, csrf, signal);
    Object.assign(reused, { taskName: "unrelated", domainId: "reused", payloadVersion: 3 });
    const firstReceipt = { task: task(input), replayed: false };
    const secondReceipt = { task: { ...task(input), taskUUID: "second-health-result" }, replayed: false };
    second.reply(Response.json(secondReceipt));
    first.reply(Response.json(firstReceipt));
    await expect(Promise.all([one, two])).resolves.toEqual([firstReceipt, secondReceipt]);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("retains HTTP denial and idempotency conflict", async () => {
    await expect(request({ error: "forbidden" }, 403))
      .rejects.toMatchObject({ code: "forbidden", status: 403 });
    await expect(request({ error: "idempotency_conflict" }, 409))
      .rejects.toMatchObject({ code: "idempotency_conflict", status: 409 });
  });

  it("does not retry after abort", async () => {
    const wire = pending(), abort = new AbortController();
    const f = vi.fn(() => wire.response);
    vi.stubGlobal("fetch", f);
    const result = taskAPI.submit({ ...input }, proof, csrf, abort.signal);
    const reason = new DOMException("synthetic abort", "AbortError");
    abort.abort(reason);
    wire.fail(reason);
    await expect(result).rejects.toBe(reason);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
