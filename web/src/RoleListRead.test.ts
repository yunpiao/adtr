import { afterEach, expect, it, vi } from "vitest";
import { readAccessRoleList, type Role } from "./access-api";

const viewer: Role = {
  id: "viewer",
  name: "viewer",
  userNum: 0,
  remark: "",
  created: "1970-01-01T00:00:00Z",
  allowEdit: false,
  allowDelete: false,
  dataSrc: {},
};
const view = (list: Role[], pageIdx = 1, pageSize = 20, total = list.length) => ({
  page: { pageIdx, pageSize, total, totalPage: Math.ceil(total / Math.abs(pageSize)) },
  list,
  exhausted: true,
});
afterEach(() => vi.unstubAllGlobals());

it("preserves the literal search and tolerates separate-count drift", async () => {
  const payload = view([viewer], 1, 1, 0);
  const query = "search=%E8%A7%92%E8%89%B2%25&pageSize=1";
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(payload));
  vi.stubGlobal("fetch", fetcher);
  await expect(readAccessRoleList(query, signal)).resolves.toEqual(payload);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/access/roles?" + query,
    expect.objectContaining({ method: "GET", signal }),
  );
});

it.each([
  view([viewer], 2),
  view([viewer], 1, 10),
  view([viewer, { ...viewer, name: "duplicate" }]),
  view([{ ...viewer, id: "" }]),
  view([{ ...viewer, userNum: -1 }]),
  { ...view([viewer]), list: [{ ...viewer, allowDelete: "false" }] },
])("rejects an incompatible page or malformed role", async (payload) => {
  vi.stubGlobal("fetch", async () => Response.json(payload));
  await expect(
    readAccessRoleList("", new AbortController().signal),
  ).rejects.toMatchObject({ code: "invalid_response" });
});
