import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";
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
