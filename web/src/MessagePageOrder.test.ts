import { afterEach, expect, it, vi } from "vitest";
import { messageAPI, type MessageSnapshot } from "./message-api";
import { defaultMessageQuery, type MessageQuery } from "./message-query";
import { sampleSnapshot } from "./message-test-fixtures";

const page = (offset: number, fraction: string, prefix = "m"): MessageSnapshot => {
  const original = sampleSnapshot();
  return {
    ...original, offset, total: 45, counts: { all: 45, unread: 45, read: 0 },
    items: Array.from({ length: Math.max(0, Math.min(20, 45 - offset)) }, (_, i) => ({
      ...original.items[0],
      messageId: prefix + String(offset + i).padStart(2, "0"),
      occurredAt: "2026-10-10T23:59:59." + fraction + "Z",
    })),
  };
};
const q = (sort: MessageQuery["sort"]): MessageQuery => ({ ...defaultMessageQuery(), sort });
const older = "123456781";
const newer = "123456782";
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["adjacent descending", page(0, newer), page(20, older), q("desc"), true],
  ["earlier result after browsing forward", page(20, older), page(0, newer), q("desc"), true],
  ["ascending jump over unknown members", page(0, older), page(40, newer), q("asc"), true],
  ["tie remains in ASCII ID order", page(0, "10"), page(20, "100000000"), q("desc"), true],
  ["forward reversed timestamps", page(0, older), page(20, newer), q("desc"), false],
  ["backward reversed timestamps", page(20, newer), page(0, older), q("desc"), false],
  ["ascending wrong across gap", page(0, newer), page(40, older), q("asc"), false],
  ["ties use ID order in ascending view too", page(0, "10", "z"), page(20, "100000000", "a"), q("asc"), false],
  ["ties use ID order in descending view too", page(0, "10", "z"), page(20, "100000000", "a"), q("desc"), false],
  ["empty page does not imply a boundary", page(0, newer), page(60, newer), q("desc"), true],
  ["omitted query does not imply direction", page(0, older), page(20, newer), undefined, true],
] as const)("%s", async (_label, prior, next, query, allowed) => {
  const fetcher = vi.fn(async () => Response.json(next));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const read = messageAPI.page(prior, next.offset, signal, query);
  if (allowed) await expect(read).resolves.toEqual(next);
  else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/messages/page?resultId=result-1&offset=" + next.offset + "&limit=20",
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("rejects a reversal on the exact facing edges, pinned before awaiting", async () => {
  const prior = page(0, newer), next = page(20, older);
  prior.items[19].occurredAt = "2026-10-10T23:59:59.123456780Z";
  let respond!: (value: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => { respond = resolve; }));
  const query = q("desc");
  const read = messageAPI.page(prior, 20, new AbortController().signal, query);
  prior.items[19].occurredAt = prior.items[0].occurredAt;
  prior.offset = 20;
  respond(Response.json(next));
  await expect(read).rejects.toMatchObject({ code: "invalid_response" });
});
