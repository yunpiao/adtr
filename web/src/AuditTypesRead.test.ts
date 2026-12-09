import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";

const category = (logType: number, ...eventNameList: string[]) => ({
  logType,
  logTypeName: "类别 " + logType,
  eventNameList,
});
const valid = {
  events: ["other", "shared"],
  List: Array.from({ length: 9 }, (_, index) => {
    const type = index + 1;
    return category(type, ...(type === 7 ? ["other", "shared"] : type === 9 ? ["shared"] : []));
  }),
};
afterEach(() => vi.unstubAllGlobals());

it.each([
  valid,
  { events: [], List: Array.from({ length: 9 }, (_, i) => category(i + 1)) },
])("accepts the matching union of audited events", async (payload) => {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetcher);
  await expect(auditAPI.types(signal)).resolves.toEqual(payload);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/audit/types",
    expect.objectContaining({ method: "GET", signal }),
  );
});

it.each([
  { ...valid, List: [...valid.List, category(7, "other")] },
  { ...valid, List: valid.List.map(x => x.logType === 7 ? category(7, "other", "other", "shared") : x) },
  { ...valid, List: valid.List.map(x => x.logType === 8 ? category(7) : x) },
  { ...valid, List: valid.List.filter(x => x.logType !== 8) },
  { events: [], List: [] },
  { ...valid, List: valid.List.map(x => x.logType === 8 ? { ...x, logTypeName: " " } : x) },
  { ...valid, events: ["other", "shared", "shared"] },
  { ...valid, events: ["other", "shared", "extra"] },
  { ...valid, events: ["other"] },
  { ...valid, events: ["other", "extra"] },
])("rejects conflicting or duplicate filter metadata", async (payload) => {
  vi.stubGlobal("fetch", async () => Response.json(payload));
  await expect(auditAPI.types(new AbortController().signal)).rejects.toMatchObject(
    { code: "invalid_response" },
  );
});
