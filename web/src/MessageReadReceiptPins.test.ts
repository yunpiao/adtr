import { afterEach, expect, it, vi } from "vitest";
import { messageAPI, type MessageReadInput } from "./message-api";

const one = { resultId: "result-a", messageId: "message-a", operationId: "operation-a" };
const two = { resultId: "result-b", messageId: "message-b", operationId: "operation-b" };
const receipt = (input: MessageReadInput) => ({
  ...input,
  firstReadAt: "2026-12-05T09:41:00.123456789Z",
  committedAt: "2026-12-05T09:42:01.012345678Z",
  progress: { target: 1, processed: 1, newlyRead: 1, alreadyRead: 0, failed: 0, remaining: 0 },
});

afterEach(() => vi.unstubAllGlobals());

for (const kind of ["post", "receipt"] as const) {
  const request = (input: MessageReadInput, signal: AbortSignal) =>
    kind === "post" ? messageAPI.markRead(input, "synthetic-csrf", signal) : messageAPI.readOperation(input, signal);

  it.each([true, false])(`${kind}: binds the receipt to the sent request (matches=%s)`, async (matches) => {
    const input = { ...one };
    const signal = new AbortController().signal;
    let reply!: (r: Response) => void;
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => { reply = resolve; }));
    vi.stubGlobal("fetch", fetcher);
    const read = request(input, signal);
    Object.assign(input, two);
    const value = receipt(matches ? one : two);
    reply(Response.json(value));
    if (matches) await expect(read).resolves.toEqual(value);
    else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(
      kind === "post" ? "/api/messages/read" : "/api/messages/read-operation?operationId=operation-a",
      expect.objectContaining(kind === "post" ? {
        method: "POST", signal, body: JSON.stringify(one),
        headers: { "Content-Type": "application/json", "X-CSRF-Token": "synthetic-csrf" },
      } : { method: "GET", signal, headers: {} }),
    );
  });

  it(`${kind}: keeps shape validation ahead of transport`, async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const signal = new AbortController().signal;
    const extra = { ...one, unexpected: "ignored-by-nobody" };
    for (const input of [extra, { ...one, operationId: "none/illegal" }]) {
      await expect(request(input, signal)).rejects.toMatchObject({ code: "invalid_input" });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
}

it("separates two reads that reuse an input object and complete in reverse order", async () => {
  const input = { ...one };
  const replies: Array<(r: Response) => void> = [];
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((resolve) => replies.push(resolve))));
  const signal = new AbortController().signal;
  const first = messageAPI.markRead(input, "synthetic-csrf", signal);
  const firstResult = expect(first).resolves.toEqual(receipt(one));
  Object.assign(input, two);
  const second = messageAPI.readOperation(input, signal);
  const secondResult = expect(second).resolves.toEqual(receipt(two));
  replies[1](Response.json(receipt(two)));
  await secondResult;
  replies[0](Response.json(receipt(one)));
  await firstResult;
});

it("keeps the read-operation 404 before projection matching", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ error: "not_found" }, { status: 404 }));
  await expect(messageAPI.readOperation({ ...one }, new AbortController().signal))
    .rejects.toMatchObject({ code: "not_found", status: 404 });
});
