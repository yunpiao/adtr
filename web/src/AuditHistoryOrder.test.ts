import { describe, expect, it } from "vitest";
import {
  emptyHistoryQuery,
  exportFilename,
  parseHistory,
  type ExportHistoryRow,
} from "./audit-history";

const row = (id: number, createdAt: string): ExportHistoryRow => {
  const taskUUID = `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`;
  return {
    taskUUID,
    fileName: exportFilename(taskUUID),
    modelType: "Audit",
    fileType: "xlsx",
    state: "queued",
    progress: 0,
    error: "",
    createdAt,
    updatedAt: "2026-10-08T00:00:00Z",
    attempt: 0,
    maxAttempts: 3,
    downloadReady: false,
    downloadStatus: "not_ready",
  };
};

const first = row(1, "2026-10-07T00:00:00.123456Z");
const second = row(2, "2026-10-07T00:00:00.123457Z");
const same = row(3, "2026-10-07T00:00:00.123456000Z");
const previous = row(4, "2026-10-06T23:59:59.999999Z");

function response(list: ExportHistoryRow[], pageSize = 20) {
  return {
    page: {
      pageIdx: 1,
      pageSize,
      total: list.length,
      totalPage: list.length ? 1 : 0,
    },
    list,
    exhausted: true,
  };
}

describe("audit export history creation-time order", () => {
  it("preserves genuine ascending and descending order at microsecond precision", () => {
    const asc = response([previous, first, second]);
    const desc = response([second, first, previous]);
    expect(parseHistory(asc, { ...emptyHistoryQuery(), sortTm: 1 })).toBe(asc);
    expect(parseHistory(desc, emptyHistoryQuery())).toBe(desc);
  });

  it("rejects an ascending response with a reversed adjacent pair", () => {
    expect(() =>
      parseHistory(response([previous, second, first]), {
        ...emptyHistoryQuery(),
        sortTm: 1,
      }),
    ).toThrow("invalid_response");
  });

  it("rejects a descending response with a reversed adjacent pair", () => {
    expect(() =>
      parseHistory(response([second, previous, first]), emptyHistoryQuery()),
    ).toThrow("invalid_response");
  });

  it("rejects reversed creation times in bounded-all mode", () => {
    expect(() =>
      parseHistory(response([first, second], -1), {
        ...emptyHistoryQuery(),
        pageSize: -1,
      }),
    ).toThrow("invalid_response");
  });

  it("accepts equal instants expressed with different fractional precision", () => {
    const equal = response([same, first]);
    expect(parseHistory(equal, emptyHistoryQuery())).toBe(equal);
    const reverse = response([first, same]);
    expect(parseHistory(reverse, { ...emptyHistoryQuery(), sortTm: 1 })).toBe(reverse);
  });

  it("rejects equal timestamps whose UUIDs disagree with descending sort", () => {
    expect(() =>
      parseHistory(response([second, first, same]), emptyHistoryQuery()),
    ).toThrow("invalid_response");
  });

  it("rejects equal timestamps whose UUIDs disagree with ascending sort", () => {
    expect(() =>
      parseHistory(response([previous, same, first]), {
        ...emptyHistoryQuery(),
        sortTm: 1,
      }),
    ).toThrow("invalid_response");
  });

  it("enforces the same UUID tie-break in bounded-all mode", () => {
    expect(() =>
      parseHistory(response([first, same], -1), {
        ...emptyHistoryQuery(),
        pageSize: -1,
      }),
    ).toThrow("invalid_response");
  });

  it("keeps legitimate empty and single-row pages", () => {
    const empty = response([]);
    const single = response([first]);
    expect(parseHistory(empty, emptyHistoryQuery())).toBe(empty);
    expect(parseHistory(single, emptyHistoryQuery())).toBe(single);
  });
});
