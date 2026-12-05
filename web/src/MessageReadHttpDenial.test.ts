import { afterEach, expect, it, vi } from "vitest";
import { messageAPI, messageRequest } from "./message-api";

const readRoutes = [
  "/page?resultId=r&offset=0&limit=20",
  "/locate?resultId=r&messageId=m&limit=20",
  "/read-operation?operationId=o",
  "/bulk-read-operation?operationId=o",
];
const invalidBodies = [
  "", "<html>gateway</html>", "{", "null", "{}", '{"error":" "}', '{"error":true}',
  JSON.stringify({ error: "password_change_required\n" }),
];
afterEach(() => vi.unstubAllGlobals());

for (const [status, code] of [[401, "unauthenticated"], [403, "forbidden"]] as const) {
  it.each(invalidBodies)("keeps a GET authority error from a gateway response", async raw => {
    for (const path of readRoutes) {
      const signal = new AbortController().signal;
      const fetcher = vi.fn(async () => new Response(raw, { status }));
      vi.stubGlobal("fetch", fetcher);
      await expect(messageRequest(path, signal)).rejects.toMatchObject({ code, status });
      expect(fetcher).toHaveBeenCalledTimes(1);
      expect(fetcher).toHaveBeenCalledWith("/api/messages" + path,
        expect.objectContaining({ method: "GET", signal, headers: {} }));
    }
  });
}

it("preserves explicit authority code precedence", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ error: "password_change_required" }, { status: 403 }));
  await expect(messageRequest(readRoutes[0], new AbortController().signal))
    .rejects.toMatchObject({ code: "password_change_required", status: 403 });
});

it("does not infer a write outcome from malformed 403", async () => {
  const fetcher = vi.fn(async () => new Response("<html>gateway</html>", { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const body = { resultId: "r", messageId: "m", operationId: "o" };
  await expect(messageAPI.markRead(body, "fixture", signal))
    .rejects.toMatchObject({ code: "invalid_response", status: 403 });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith("/api/messages/read", expect.objectContaining({
    method: "POST", body: JSON.stringify(body), signal,
    headers: { "Content-Type": "application/json", "X-CSRF-Token": "fixture" },
  }));
});

it("keeps a malformed non-authority GET classified as invalid_response", async () => {
  vi.stubGlobal("fetch", async () => new Response("<html>gateway</html>", { status: 503 }));
  await expect(messageRequest(readRoutes[0], new AbortController().signal))
    .rejects.toMatchObject({ code: "invalid_response", status: 503 });
});

it("does not show an authority fallback when the GET was aborted in flight", async () => {
  const controller = new AbortController();
  let reply!: (response: Response) => void;
  vi.stubGlobal("fetch", () => new Promise<Response>(resolve => { reply = resolve; }));
  const pending = messageRequest(readRoutes[0], controller.signal);
  controller.abort();
  reply(new Response("<html>gateway</html>", { status: 403 }));
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
});
