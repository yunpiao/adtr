import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";
import { exportFilename } from "./audit-history";

const id = "00000000-0000-4000-8000-000000000001";
const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const download = (signal = new AbortController().signal) => auditAPI.download(id, signal, 1);

function fixture(chunks: string[], patch: Record<string, string> = {}) {
  let reads = 0;
  const cancel = vi.fn();
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks[reads];
      if (next === undefined) controller.close();
      else {
        reads++;
        controller.enqueue(new TextEncoder().encode(next));
      }
    },
    cancel,
  }, { highWaterMark: 0 });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream, {
    headers: {
      "Content-Type": mime,
      "Content-Disposition": `attachment; filename="${exportFilename(id)}"`,
      "X-ADTR-User-ID": "1",
      ...patch,
    },
  })));
  return { cancel, readCount: () => reads, stream };
}

afterEach(() => vi.unstubAllGlobals());

const successHeaders: Record<string, string>[] = [
  {},
  { "Content-Length": "3" },
  { "Content-Length": "200", "Content-Encoding": "gzip" },
];
it.each(successHeaders)("preserves valid decoded output with headers %j", async (headers) => {
  const { cancel, stream } = fixture(["ab", "c"], headers);
  expect((await download()).size).toBe(3);
  expect(cancel).not.toHaveBeenCalled();
  expect(stream.locked).toBe(false);
});

it.each([
  ["Content-Length", "+3"],
  ["Content-Length", "0"],
  ["Content-Length", String(128 * 1024 * 1024 + 1)],
  ["Content-Type", "text/plain"],
])("abandons an invalid %s without reading bytes", async (name, value) => {
  const { cancel, readCount, stream } = fixture(["abc"], { [name]: value });
  await expect(download()).rejects.toMatchObject({ code: "invalid_response" });
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(readCount()).toBe(0);
  expect(stream.locked).toBe(false);
});

it("abandons the stream once it exceeds the declared decoded length", async () => {
  const { cancel, readCount, stream } = fixture(["ab", "c", "not consumed"], { "Content-Length": "2" });
  await expect(download()).rejects.toMatchObject({ code: "invalid_response" });
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(readCount()).toBe(2);
  expect(stream.locked).toBe(false);
});

it("rejects incomplete bytes instead of returning an XLSX blob", async () => {
  const { stream } = fixture(["ab"], { "Content-Length": "3" });
  await expect(download()).rejects.toMatchObject({ code: "invalid_response" });
  expect(stream.locked).toBe(false);
});

it("abandons a response for a different account", async () => {
  const { cancel, readCount, stream } = fixture(["abc"], { "X-ADTR-User-ID": "2" });
  await expect(download()).rejects.toMatchObject({ code: "unauthenticated", status: 401 });
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(readCount()).toBe(0);
  expect(stream.locked).toBe(false);
});
