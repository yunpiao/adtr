import { afterEach, expect, it, vi } from "vitest";
import { messageAPI, type MessageSnapshot } from "./message-api";
import { defaultMessageQuery } from "./message-query";

const time = "2026-12-05T00:00:00Z";
const snapshot = (resultId = "r1"): MessageSnapshot => ({
  resultId, confirmedAt: time, expiresAt: "2026-12-05T00:30:00Z",
  total: 1, counts: { all: 1, read: 0, unread: 1 }, offset: 0, limit: 20,
  items: [{
    messageId: "m1", taskUUID: "t1", type: "task_result", subType: "succeeded",
    title: "original", description: "", scopeKind: "platform", domainId: "",
    occurredAt: "2026-12-04T23:59:59.999999999Z", ingestedAt: time, read: false, firstReadAt: null,
  }],
});

function hold() {
  let respond!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { respond = resolve; });
  const fetcher = vi.fn(() => pending);
  vi.stubGlobal("fetch", fetcher);
  return { fetcher, reply: (value: unknown) => respond(Response.json(value)) };
}
afterEach(() => vi.unstubAllGlobals());

it("uses the query as sent, not filters edited before the response", async () => {
  const q = { ...defaultMessageQuery(), keyword: "original", readFilter: "unread" as const };
  const wire = hold(), signal = new AbortController().signal;
  const promise = messageAPI.query(q, "fixture", signal);
  q.keyword = "replacement";
  q.limit = 50;
  wire.reply(snapshot());
  await expect(promise).resolves.toEqual(snapshot());
  const body = { types: ["task_result"], subTypes: [], keyword: "original", readFilter: "unread", sort: "desc", offset: 0, limit: 20 };
  expect(wire.fetcher).toHaveBeenCalledWith("/api/messages/query", expect.objectContaining({
    method: "POST", signal, body: JSON.stringify(body),
  }));
});

it("pins page snapshot metadata, filter and same-page row contents before the read", async () => {
  const sent = snapshot(), query = defaultMessageQuery(), wire = hold();
  const signal = new AbortController().signal;
  const promise = messageAPI.page(sent, 0, signal, query);
  Object.assign(sent, { resultId: "r2", limit: 50, confirmedAt: "changed" });
  sent.counts.all = 2;
  sent.items[0].title = "replacement";
  query.keyword = "replacement";
  wire.reply(snapshot());
  await expect(promise).resolves.toEqual(snapshot());
  expect(wire.fetcher).toHaveBeenCalledWith(
    "/api/messages/page?resultId=r1&offset=0&limit=20",
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("rejects a page that only matches rows and snapshot metadata modified after sending", async () => {
  const sent = snapshot(), wire = hold();
  const promise = messageAPI.page(sent, 0, new AbortController().signal);
  sent.items[0].description = "late text";
  wire.reply(sent);
  await expect(promise).rejects.toMatchObject({ code: "invalid_response" });
});

it("pins location identity, size and original result bounds", async () => {
  const sent = snapshot(), wire = hold(), signal = new AbortController().signal;
  const promise = messageAPI.locate(sent, "m1", signal);
  Object.assign(sent, { resultId: "r2", limit: 50, total: 0 });
  const value = { resultId: "r1", found: true, index: 0, page: 1 };
  wire.reply(value);
  await expect(promise).resolves.toEqual(value);
  expect(wire.fetcher).toHaveBeenCalledWith(
    "/api/messages/locate?resultId=r1&messageId=m1&limit=20",
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("rejects a location that only matches a later result identity", async () => {
  const sent = snapshot(), wire = hold();
  const promise = messageAPI.locate(sent, "m1", new AbortController().signal);
  sent.resultId = "r2";
  wire.reply({ resultId: "r2", found: true, index: 0, page: 1 });
  await expect(promise).rejects.toMatchObject({ code: "invalid_response" });
});

const laterWindow = (): MessageSnapshot => {
  const first = snapshot();
  return {
    ...first,
    offset: 20, total: 24,
    counts: { all: 24, read: 0, unread: 24 },
    items: Array.from({ length: 4 }, (_, i) => ({
      ...first.items[0], messageId: "visible-" + i,
    })),
  };
};
const foundAt = (index: number) => ({
  resultId: "r1", found: true, index, page: Math.floor(index / 20) + 1,
});
const missing = { resultId: "r1", found: false, index: -1, page: 0 };

it("preserves exact visible positions, unseen hits, and unseen misses", async () => {
  for (const [id, value] of [
    ["visible-2", foundAt(22)],
    ["unseen", foundAt(19)],
    ["unseen", missing],
  ] as const) {
    const wire = hold();
    const call = messageAPI.locate(laterWindow(), id, new AbortController().signal);
    wire.reply(value);
    await expect(call).resolves.toEqual(value);
    expect(wire.fetcher).toHaveBeenCalledTimes(1);
  }
});

it("rejects a hit or miss that contradicts already rendered snapshot rows", async () => {
  for (const [id, value] of [
    ["visible-2", foundAt(21)],
    ["visible-2", foundAt(19)],
    ["visible-2", missing],
    ["unseen", foundAt(20)],
    ["unseen", foundAt(23)],
  ] as const) {
    const wire = hold();
    const call = messageAPI.locate(laterWindow(), id, new AbortController().signal);
    wire.reply(value);
    await expect(call).rejects.toMatchObject({ code: "invalid_response" });
  }
});

it("keeps the known position after the caller replaces the visible page", async () => {
  const sent = laterWindow(), wire = hold();
  const call = messageAPI.locate(sent, "visible-2", new AbortController().signal);
  sent.items[2].messageId = "other";
  sent.items[3].messageId = "visible-2";
  sent.offset = 0;
  wire.reply(foundAt(22));
  await expect(call).resolves.toEqual(foundAt(22));
});

it("does not accept a hit that only matches caller edits after fetch", async () => {
  const sent = laterWindow(), wire = hold();
  const call = messageAPI.locate(sent, "unseen", new AbortController().signal);
  sent.items[0].messageId = "unseen";
  wire.reply(foundAt(20));
  await expect(call).rejects.toMatchObject({ code: "invalid_response" });
});
