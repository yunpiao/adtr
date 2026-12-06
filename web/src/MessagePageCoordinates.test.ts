import { afterEach, expect, it, vi } from "vitest";
import { messageAPI, type MessageSnapshot } from "./message-api";
import { defaultMessageQuery } from "./message-query";
import { sampleSnapshot } from "./message-test-fixtures";

const build = (offset: number): MessageSnapshot => ({
  ...sampleSnapshot(),
  offset,
  limit: 2,
  total: 5,
  counts: { all: 5, unread: 5, read: 0 },
  items: Array.from({ length: Math.max(0, Math.min(2, 5 - offset)) }, (_, i) => ({
    ...sampleSnapshot().items[0],
    messageId: `message-${offset + i}`,
  })),
});

function hold() {
  let resolve!: (value: Response) => void;
  const pending = new Promise<Response>((r) => { resolve = r; });
  const fetcher = vi.fn(() => pending);
  vi.stubGlobal("fetch", fetcher);
  return {
    fetcher,
    reply: (snapshot: MessageSnapshot) => resolve(Response.json(snapshot)),
    forbidden: () => resolve(new Response("Not authorized", { status: 403 })),
  };
}
afterEach(() => vi.unstubAllGlobals());

it.each([[1, 2], [2, 1], [0, 2], [4, 5], [2, Number.MAX_SAFE_INTEGER]])(
  "preserves stable, disjoint and empty slices from %d to %d",
  async (oldOffset, offset) => {
    const wire = hold(), signal = new AbortController().signal;
    const response = build(offset);
    const pending = messageAPI.page(build(oldOffset), offset, signal, defaultMessageQuery());
    wire.reply(response);
    await expect(pending).resolves.toEqual(response);
    expect(wire.fetcher).toHaveBeenCalledWith(
      `/api/messages/page?resultId=${response.resultId}&offset=${offset}&limit=2`,
      expect.objectContaining({ method: "GET", signal }),
    );
  },
);

it.each([[1, 2, 0], [2, 1, 1]])(
  "rejects a changed entry in the overlap from %d to %d",
  async (oldOffset, offset, index) => {
    const wire = hold();
    const pending = messageAPI.page(build(oldOffset), offset, new AbortController().signal);
    const response = build(offset);
    response.items[index].description = "contradictory response";
    wire.reply(response);
    await expect(pending).rejects.toMatchObject({ code: "invalid_response" });
  },
);

it("rejects a previously seen ID at a new index on a disjoint page", async () => {
  const wire = hold();
  const pending = messageAPI.page(build(0), 2, new AbortController().signal);
  const response = build(2);
  response.items[0].messageId = "message-1";
  wire.reply(response);
  await expect(pending).rejects.toMatchObject({ code: "invalid_response" });
});

it("keeps the original overlap despite edited rows and offset after fetch", async () => {
  const sent = build(1), wire = hold(), response = build(2);
  const pending = messageAPI.page(sent, 2, new AbortController().signal);
  sent.items[1].description = "late edit";
  sent.items[1].messageId = "new-local";
  sent.offset = 0;
  wire.reply(response);
  await expect(pending).resolves.toEqual(response);
});

it("rejects an overlapping row that only matches a late edit", async () => {
  const sent = build(1), wire = hold(), response = build(2);
  const pending = messageAPI.page(sent, 2, new AbortController().signal);
  sent.items[1].description = "late edit";
  response.items[0].description = "late edit";
  wire.reply(response);
  await expect(pending).rejects.toMatchObject({ code: "invalid_response" });
});

it("preserves an opaque access denial even when requesting an overlapping page", async () => {
  const wire = hold();
  const pending = messageAPI.page(build(1), 2, new AbortController().signal);
  wire.forbidden();
  await expect(pending).rejects.toMatchObject({ code: "forbidden", status: 403 });
});
