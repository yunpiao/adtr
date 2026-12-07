import { afterEach, expect, it, vi } from "vitest";
import { messageAPI, type MessageSnapshot } from "./message-api";
import { defaultMessageQuery } from "./message-query";
import { sampleSnapshot } from "./message-test-fixtures";

function page(offset: number, states: boolean[], read: number): MessageSnapshot {
  const base = sampleSnapshot();
  return {
    ...base, total: 5, limit: 2, offset, counts: { all: 5, read, unread: 5 - read },
    items: states.map((value, index) => ({
      ...base.items[0], messageId: "m-" + (offset + index),
      read: value, firstReadAt: value ? base.confirmedAt : null,
    })),
  };
}

function hold() {
  let settle!: (r: Response) => void;
  const pending = new Promise<Response>((r) => { settle = r; });
  const fetcher = vi.fn(() => pending);
  vi.stubGlobal("fetch", fetcher);
  return { settle, fetcher, signal: new AbortController().signal };
}

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["disjoint read overflow", 0, [true, true], 2, [true, false], 2, false],
  ["reversed disjoint unread overflow", 2, [false, false], 0, [false, true], 3, false],
  ["overlap still exposes impossible read count", 0, [true, true], 1, [true, true], 2, false],
  ["overlap counted only once", 0, [false, true], 1, [true, false], 1, true],
  ["reversed overlap counted only once", 1, [true, false], 0, [false, true], 1, true],
  ["disjoint gap remains unknown", 0, [true, false], 3, [false, true], 2, true],
  ["partial final page", 2, [false, true], 4, [true], 2, true],
  ["empty page far past result", 2, [false, true], Number.MAX_SAFE_INTEGER, [], 1, true],
] as const)("%s", async (_label, oldOffset, states, offset, nextStates, read, passes) => {
  const wire = hold();
  const from = page(oldOffset, [...states], read), next = page(offset, [...nextStates], read);
  const result = messageAPI.page(from, offset, wire.signal);
  wire.settle(Response.json(next));
  if (passes) await expect(result).resolves.toEqual(next);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(wire.fetcher).toHaveBeenCalledTimes(1);
  expect(wire.fetcher).toHaveBeenCalledWith(
    `/api/messages/page?resultId=${from.resultId}&offset=${offset}&limit=2`,
    expect.objectContaining({ method: "GET", signal: wire.signal }),
  );
});

it("uses the original read flags even if the caller marks one unread while pending", async () => {
  const from = page(0, [true, true], 2), wire = hold();
  const result = messageAPI.page(from, 2, wire.signal, defaultMessageQuery());
  from.items[0].read = false;
  from.items[0].firstReadAt = null;
  wire.settle(Response.json(page(2, [true, false], 2)));
  await expect(result).rejects.toMatchObject({ code: "invalid_response" });
});

it("retains HTTP denial without running a success-body check", async () => {
  const from = page(0, [true, true], 2), wire = hold();
  const result = messageAPI.page(from, 2, wire.signal);
  wire.settle(new Response("Not authorized", { status: 403 }));
  await expect(result).rejects.toMatchObject({ code: "forbidden", status: 403 });
});
