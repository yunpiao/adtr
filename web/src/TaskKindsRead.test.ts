import { afterEach, describe, expect, it, vi } from "vitest";
import { taskAPI } from "./task-api";

const health = {
  taskName: "infrastructure.health",
  scope: "platform",
  payloadVersion: 1,
  maxAttempts: 5,
  timeoutSeconds: 10,
};
const domain = {
  ...health,
  taskName: "example.domain",
  scope: "domain",
  maxAttempts: 1,
  timeoutSeconds: 0,
};
const signal = () => new AbortController().signal;
afterEach(() => vi.unstubAllGlobals());

describe("task kind catalogue reads", () => {
  it.each([
    { label: "empty", kinds: [] },
    { label: "populated", kinds: [domain, health] },
  ])("preserves a valid $label catalogue", async ({ kinds }) => {
    const current = signal();
    const fetcher = vi.fn().mockResolvedValue(Response.json({ kinds }));
    vi.stubGlobal("fetch", fetcher);
    await expect(taskAPI.kinds(current)).resolves.toEqual(kinds);
    expect(fetcher).toHaveBeenCalledWith(
      "/api/tasks/kinds",
      expect.objectContaining({ method: "GET", signal: current }),
    );
  });

  it.each([
    [[health, { ...health, payloadVersion: 2 }]],
    [[{ ...health, taskName: "" }]],
    [[{ ...health, taskName: "Infrastructure.Health" }]],
    [[{ ...health, scope: "unknown" }]],
    [[{ ...health, maxAttempts: 6 }]],
    [[{ ...health, timeoutSeconds: 3601 }]],
  ])("rejects an inconsistent catalogue (%j)", async (kinds) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ kinds })));
    await expect(taskAPI.kinds(signal())).rejects.toMatchObject({
      code: "invalid_response",
    });
  });
});
