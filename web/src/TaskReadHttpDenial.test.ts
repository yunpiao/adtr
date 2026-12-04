import { afterEach, expect, it, vi } from "vitest";
import { taskAPI, taskTransport } from "./task-api";

const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["<html>expired</html>", 401, "unauthenticated"],
  ["", 403, "forbidden"],
  ["{}", 404, "not_found"],
  ['{"error":"  "}', 403, "forbidden"],
  ['{"error":"password_change_required"}', 401, "password_change_required"],
  ['{"error":"role_changed"}', 403, "role_changed"],
  ['{"error":"task_archived"}', 404, "task_archived"],
  ['{"error":"invalid_input"}', 422, "invalid_input"],
  ["<html>upstream</html>", 502, "invalid_response"],
  ["{}", 200, "invalid_response"],
] as const)("keeps task read error from %s (%i): %s", async (body, status, code) => {
  const fetcher = vi.fn(async () => new Response(body, { status }));
  vi.stubGlobal("fetch", fetcher);
  const current = signal();
  for (const [url, read] of [
    ["/api/tasks?pageSize=1", () => taskAPI.list("pageSize=1", current)],
    ["/api/tasks/kinds", () => taskAPI.kinds(current)],
    ["/api/tasks/detail?taskUUID=synthetic", () => taskAPI.detail("synthetic", current)],
  ] as const) {
    await expect(read()).rejects.toMatchObject({ code, status: status === 200 ? 0 : status });
    expect(fetcher).toHaveBeenCalledWith(url, expect.objectContaining({ method: "GET", signal: current }));
  }
});

it("does not replace the cancellation error from a denied response body", async () => {
  const controller = new AbortController();
  const cancelled = new DOMException("fixture", "AbortError");
  vi.stubGlobal("fetch", vi.fn(async () => ({
    status: 401, ok: false,
    json: async () => { controller.abort(); throw cancelled; },
  })));
  await expect(taskAPI.kinds(controller.signal)).rejects.toBe(cancelled);
});

it("keeps ambiguous write behavior and explicit POST headers", async () => {
  const fetcher = vi.fn(async () => new Response("<html>denied</html>", { status: 401 }));
  vi.stubGlobal("fetch", fetcher);
  const current = signal();
  const body = { taskUUID: "synthetic" };
  await expect(taskTransport("/cancel", current, body, "fixture")).rejects.toMatchObject({
    code: "invalid_response", status: 401,
  });
  expect(fetcher).toHaveBeenCalledWith("/api/tasks/cancel", expect.objectContaining({
    method: "POST", signal: current, body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "X-CSRF-Token": "fixture" },
  }));
});
