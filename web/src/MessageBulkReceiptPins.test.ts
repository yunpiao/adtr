import { afterEach, expect, it, vi } from "vitest";
import { bulkAPI, type BulkInput, type BulkOperation } from "./message-bulk-api";

const at = "2026-12-05T18:00:00.000000001Z";
const fresh = () => ({
  resultId: "result-a", operationId: "operation-a",
  selection: "selected" as const, messageIds: ["message-1", "message-2"],
});
const rerender = () => ({
  resultId: "result-b", operationId: "operation-b",
  selection: "selected" as const, messageIds: ["message-3"],
});
const receipt = (input: BulkInput, target: number): BulkOperation => ({
  receipt: { resultId: input.resultId, operationId: input.operationId,
    selection: input.selection, target, acceptedAt: at },
  state: "queued", updatedAt: at,
  progress: { target, processed: 0, newlyRead: 0, alreadyRead: 0, failed: 0, remaining: target },
});
const csrf = "synthetic-csrf";

afterEach(() => vi.unstubAllGlobals());

for (const mode of ["start", "lookup", "cancel"] as const) {
  const route = mode === "start" ? "/bulk-read" : mode === "cancel"
    ? "/bulk-read-cancel" : "/bulk-read-operation?operationId=operation-a";
  it(`${mode} binds the receipt to the sent scalar keys and selected count`, async () => {
    const input = fresh();
    const sent = fresh();
    const signal = new AbortController().signal;
    let answer!: (value: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { answer = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    const pending = bulkAPI.run(input, 2, mode, csrf, signal);
    // Exercise both in-place array edits and replacement of the scalar fields.
    input.messageIds.splice(0, input.messageIds.length, "changed");
    Object.assign(input, rerender());
    const expected = receipt(sent, 2);
    answer(Response.json(expected));
    await expect(pending).resolves.toEqual(expected);
    const post = mode !== "lookup";
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith("/api/messages" + route, expect.objectContaining({
      method: post ? "POST" : "GET", signal,
      headers: post ? { "Content-Type": "application/json", "X-CSRF-Token": csrf } : {},
      ...(post ? { body: JSON.stringify(mode === "start" ? sent : { operationId: sent.operationId }) } : {}),
    }));
  });

  it(`${mode} rejects a receipt for only the mutated input`, async () => {
    const input = fresh();
    const signal = new AbortController().signal;
    let answer!: (value: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>(resolve => { answer = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    const pending = bulkAPI.run(input, 2, mode, csrf, signal);
    input.resultId = "result-b";
    input.operationId = "operation-b";
    answer(Response.json(receipt(input, 2)));
    await expect(pending).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
}

it("retains validation, request budget and no request on early failure", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await expect(bulkAPI.run({ ...fresh(), unknown: true } as BulkInput, 2, "start", csrf, signal))
    .rejects.toMatchObject({ code: "invalid_input" });
  const messageIds = Array.from({ length: 300 }, (_, i) => "x".repeat(124) + i.toString().padStart(4, "0"));
  await expect(bulkAPI.run({ ...fresh(), messageIds }, 300, "start", csrf, signal))
    .rejects.toMatchObject({ code: "bulk_request_too_large" });
  expect(fetcher).not.toHaveBeenCalled();
});

it("preserves lookup denial and mutation conflict without retry", async () => {
  const signal = new AbortController().signal;
  const fetcher = vi.fn()
    .mockResolvedValueOnce(new Response("<html>denied</html>", { status: 403 }))
    .mockResolvedValueOnce(Response.json({ error: "operation_conflict" }, { status: 409 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(bulkAPI.run(fresh(), 2, "lookup", csrf, signal))
    .rejects.toMatchObject({ code: "forbidden", status: 403 });
  await expect(bulkAPI.run(fresh(), 2, "start", csrf, signal))
    .rejects.toMatchObject({ code: "operation_conflict", status: 409 });
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("copies selected IDs by index, as JSON does, without invoking an iterator", async () => {
  const input = fresh();
  const sent = fresh();
  const iterate = vi.fn(function* () { yield "unexpected"; yield "also-unexpected"; });
  Object.defineProperty(input.messageIds, Symbol.iterator, { value: iterate });
  const fetcher = vi.fn(async () => Response.json(receipt(sent, 2)));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  await expect(bulkAPI.run(input, 2, "start", csrf, signal)).resolves.toEqual(receipt(sent, 2));
  // Validation's existing Set uses the iterator once; the snapshot must not
  // iterate again or use those yielded values as the JSON request body.
  expect(iterate).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/messages/bulk-read", expect.objectContaining({
    method: "POST", signal, body: JSON.stringify(sent),
  }));
});
