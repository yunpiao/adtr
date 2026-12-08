import { afterEach, describe, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const checkedAt = "2026-12-01T00:00:00Z";
const dependency = (type: string) => ({
  id: type,
  name: type,
  type,
  status: "healthy",
  reason: "synthetic",
  checkedAt,
  observedAt: checkedAt,
  source: "synthetic",
  scope: "process",
});
const health = (...types: string[]) => ({
  result: "healthy",
  checkedAt,
  dependencies: types.map(dependency),
  worker: {
    availability: "unavailable",
    checkedAt,
    cycles: [],
    staleAfterSeconds: 90,
  },
});
const signal = () => new AbortController().signal;

afterEach(() => vi.unstubAllGlobals());

describe("system service filter response", () => {
  it.each(["service", "port", "engine"] as const)(
    "preserves matching %s rows and rejects mixed rows",
    async (type) => {
      const valid = health(type);
      const fetcher = vi
        .fn()
        .mockResolvedValueOnce(Response.json(valid))
        .mockResolvedValueOnce(Response.json(health(type, "other")));
      vi.stubGlobal("fetch", fetcher);
      const current = signal();

      await expect(systemAPI.services(type, current)).resolves.toEqual(valid);
      expect(fetcher).toHaveBeenCalledWith(
        `/api/system/services?type=${type}`,
        expect.objectContaining({ method: "GET", signal: current }),
      );
      await expect(systemAPI.services(type, current)).rejects.toMatchObject({
        code: "invalid_response",
      });
    },
  );

  it("does not filter the all-services or separate platform health response", async () => {
    const mixed = health("service", "port", "engine");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async () => Response.json(mixed)),
    );
    await expect(systemAPI.services("all", signal())).resolves.toEqual(mixed);
    await expect(systemAPI.health(signal())).resolves.toEqual(mixed);
  });
});
