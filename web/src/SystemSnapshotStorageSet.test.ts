import { afterEach, expect, it, vi } from "vitest";
import { systemAPI } from "./system-api";

const at = "2026-12-07T00:00:00.000000009Z";
const meta = { observedAt: at, availability: "available", source: "proc_stat", scope: "kernel_visible" };
const row = (id: string, mount = "/shared") => ({
  ...meta, source: "statfs", scope: "runtime_filesystem", id, mount, fs: "",
  totalBytes: "10", usedBytes: "5", freeBytes: "5", reservedBytes: "0", percent: 50,
});
const snapshot = {
  instance: "local-api", observedAt: at, cpu: { ...meta, percent: 20 },
  memory: { ...meta, totalBytes: "2", usedBytes: "1", availableBytes: "1", percent: 50 },
  load: { ...meta, values: { one: 0, five: 0, fifteen: 0 } },
  uptime: { ...meta, seconds: 1 },
};
const rows = (n: number) => Array.from({ length: n }, (_, i) => row("mount-" + i));
afterEach(() => vi.unstubAllGlobals());

it.each([
  ["configured empty set", [], true],
  ["distinct IDs can share mount labels", [row("a"), row("b")], true],
  ["32 targets", rows(32), true],
  ["33 targets", rows(33), false],
  ["duplicate ID with same label", [row("a"), row("a")], false],
  ["duplicate ID with different label", [row("a"), row("a", "/different")], false],
  ["IDs remain case-sensitive", [row("a"), row("A")], true],
] as const)("%s", async (_name, storage, accepted) => {
  const body = {
    instance: "local-api", availability: "available", stale: false, checkedAt: at,
    availableSince: at, snapshot: { ...snapshot, storage },
  };
  const fetcher = vi.fn(async () => Response.json(body));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const result = systemAPI.current(signal);
  if (accepted) await expect(result).resolves.toEqual(body);
  else await expect(result).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledWith(
    "/api/system/resources/current?instance=local-api",
    expect.objectContaining({ method: "GET", signal }),
  );
});
