import { afterEach, expect, it, vi } from "vitest";
import { auditAPI, auditColumns } from "./audit-api";

const labels = ["用户ID", "登录用户", "登录IP", "审计类型", "事件", "事件参数", "事件结果", "审计时间"];
const columns = auditColumns.map((prop, i) => ({ prop, label: labels[i] }));
const full = { columns, defaultColumns: [...auditColumns], maxColumns: 8 };
const reversed = [...columns].reverse();

afterEach(() => vi.unstubAllGlobals());

it.each([
  ["full current catalogue", full, true],
  ["synchronized order is not rewritten", { ...full, columns: reversed, defaultColumns: reversed.map(({ prop }) => prop) }, true],
  ["valid label is not rewritten", { ...full, columns: columns.map((v, i) => i === 0 ? { ...v, label: " 用户ID " } : v) }, true],
  ["default silently omits seven fields", { ...full, defaultColumns: ["event"] }, false],
  ["default silently omits one field", { ...full, defaultColumns: auditColumns.slice(0, -1) }, false],
  ["defaults disagree with display order", { ...full, defaultColumns: [...auditColumns].reverse() }, false],
  ["columns disagree with default order", { ...full, columns: reversed }, false],
  ["empty label", { ...full, columns: columns.map((v, i) => i === 0 ? { ...v, label: "" } : v) }, false],
  ["whitespace label", { ...full, columns: columns.map((v, i) => i === 0 ? { ...v, label: " \n\u3000 " } : v) }, false],
  ["missing default array", { ...full, defaultColumns: undefined }, false],
  ["max remains exactly eight", { ...full, maxColumns: 7 }, false],
  ["duplicate advertised column", { ...full, columns: [...columns.slice(0, -1), columns[0]] }, false],
] as const)("audit export catalogue: %s", async (_name, payload, ok) => {
  const fetcher = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetcher);
  const signal = new AbortController().signal;
  const read = auditAPI.columns(signal);
  if (ok) await expect(read).resolves.toEqual(payload);
  else await expect(read).rejects.toMatchObject({ code: "invalid_response" });
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/audit/columns",
    expect.objectContaining({ method: "GET", signal }),
  );
});

it("does not consume or retry an opaque denial as a catalogue", async () => {
  const fetcher = vi.fn(async () => new Response("<html>not authorized</html>", { status: 403 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(auditAPI.columns(new AbortController().signal))
    .rejects.toMatchObject({ code: "forbidden", status: 403 });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
