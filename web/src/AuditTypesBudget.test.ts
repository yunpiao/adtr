import { afterEach, expect, it, vi } from "vitest";
import { auditAPI, auditError } from "./audit-api";
import { auditTypeChoices } from "./audit-types-test-fixture";

const names = Array.from({ length: 500 }, (_, i) => `event-${i}`);
afterEach(() => vi.unstubAllGlobals());

it.each([999, 1000, 1001])("binds successful audit types to the %s pair budget", async (pairs) => {
  // The same name in two types is two SQL rows, even though the flat union is smaller.
  const List = auditTypeChoices({ 1: names, 2: names.slice(0, pairs === 999 ? 499 : 500),
    3: pairs === 1001 ? names.slice(0, 1) : [] });
  const body = { List, events: names };
  vi.stubGlobal("fetch", async () => Response.json(body));
  const decoded = auditAPI.types(new AbortController().signal);
  if (pairs <= 1000) await expect(decoded).resolves.toEqual(body);
  else await expect(decoded).rejects.toMatchObject({ code: "invalid_response" });
});

it("explains the real server budget denial without retry or export instructions", async () => {
  const fetcher = vi.fn(async () =>
    Response.json({ error: "metadata_too_large" }, { status: 422 }),
  );
  vi.stubGlobal("fetch", fetcher);
  const error = await auditAPI.types(new AbortController().signal).catch(value => value);
  expect(error).toMatchObject({ status: 422, code: "metadata_too_large" });
  expect(auditError(error)).toEqual(
    "当前授权范围内的审计类型与事件组合超过 1,000 对，服务器未返回候选项。请联系管理员核对。",
  );
  expect(fetcher).toHaveBeenCalledTimes(1);
});
