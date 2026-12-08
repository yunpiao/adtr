import { afterEach, expect, it, vi } from "vitest";
import { auditAPI } from "./audit-api";

afterEach(() => vi.unstubAllGlobals());

async function request(query: string, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(status === 200 ? {
    page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 },
    List: [], exhausted: true,
  } : { error: "invalid_input" }, { status }));
  vi.stubGlobal("fetch", fetcher);
  try { return await auditAPI.list(query, signal); }
  finally {
    expect(fetcher).toHaveBeenCalledWith("/api/audit?" + query, expect.objectContaining({ method: "GET", signal }));
  }
}

it.each([
  "", "&&", "keyword=%EF%BF%BD", "keyword=a%3Bb%26c",
  "keyword=" + "界".repeat(50), "keyword=+", "keyword=" + "😀".repeat(50),
  "filterEvent=x&filterEvent=X&filterEvent=%20", "filterEvent=%3B",
  "filterEvent=" + "😀".repeat(128),
  Array.from({ length: 100 }, (_, i) => "filterEvent=" + i).join("&"),
  "logTypeList=9&logTypeList=%31&logTypeList=2",
  "startTm=2026-12-07T20%3A00%3A00%2B08%3A00&endTm=2026-12-08T12%3A00%3A00Z",
])("accepts the valid serialized filter %s", async query => {
  expect((await request(query)).List).toEqual([]);
});
it.each([
  "?keyword=a", "other=x", "unrecognized", "keyword=a;b", "keyword=%", "keyword=%FF",
  "keyword=%ED%A0%80", "keyword=", "keyword", "keyword=x&keywor%64=y", "keyword=%00",
  "keyword=%7F", "keyword=%C2%85", "keyword=" + "😀".repeat(51),
  "filterEvent=", "filterEvent", "filterEvent=a&filterEvent=%61", "filterEvent=%C2%9F",
  "filterEvent=" + "界".repeat(129), "filterEvent=x&filterEvent=%78",
  Array.from({ length: 101 }, (_, i) => "filterEvent=" + i).join("&"),
  "logTypeList=", "logTypeList=01", "logTypeList=%2B1", "logTypeList=0",
  "logTypeList=10", "logTypeList=9&logTypeList=%39",
  "startTm=", "endTm", "startTm=x&startT%6D=y", "endTm=x&endTm=y",
])("rejects invalid query shape on a successful transport: %s", async query => {
  await expect(request(query)).rejects.toMatchObject({ code: "invalid_response" });
});
it.each([400, 401, 403, 503])("preserves HTTP %s before query checks", async status => {
  await expect(request("keyword=%FF", status)).rejects.toMatchObject({ status });
});
