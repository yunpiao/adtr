import { afterEach, describe, expect, it, vi } from "vitest";
import { userAssetsV2API } from "./user-assets-v2-api";

const selection = { domainId: "domain-a", revision: "1", credentialRevision: "2" };
const pins = {
  domainId: selection.domainId,
  expectedRevision: selection.revision,
  expectedCredentialRevision: selection.credentialRevision,
};
const source = {
  server_name: "synthetic directory",
  dc_host_name: "dc.example.test",
  domain: "example.test",
  naming_context: "DC=example,DC=test",
  started_at: "2026-10-01T00:00:00Z",
  completed_at: "2026-10-01T00:00:01Z",
  elapsed_milliseconds: 1000,
  pages: 1,
};
const observationId = "observation-a";
const object = {
  objectGUID: "10000000-1000-1000-1000-100000000001",
  distinguishedName: "CN=Alpha,DC=example,DC=test",
  kind: "user",
  objectClass: ["top", "user"],
  samAccountName: "Alpha",
  userAccountControl: null,
  objectSid: null,
  mail: null,
  description: null,
  whenCreated: "2026-10-01T00:00:00Z",
};
const list = (pageSize = 20) => ({
  dictionaryVersion: 2,
  selection,
  available: true,
  observationId,
  source,
  list: [object],
  page: { pageIdx: 1, pageSize, total: 1, totalPage: 1 },
});
const detail = () => ({ dictionaryVersion: 2, selection, observationId, source, object });
const listQuery = () => ({ ...pins, search: "Alpha", pageIdx: 1, pageSize: 20 });
const detailQuery = () => ({ ...pins, observationId, objectGUID: object.objectGUID });
const listPath =
  "/api/user-assets/v2?domainId=domain-a&expectedRevision=1&expectedCredentialRevision=2&search=Alpha&pageIdx=1&pageSize=20";
const detailPath =
  "/api/user-assets/v2/detail?domainId=domain-a&expectedRevision=1&expectedCredentialRevision=2&observationId=observation-a&objectGUID=10000000-1000-1000-1000-100000000001";

afterEach(() => vi.unstubAllGlobals());

function held(
  path: string,
  invoke: (signal: AbortSignal) => Promise<unknown>,
  response: unknown,
  status = 200,
) {
  let release!: () => void;
  const signal = new AbortController().signal;
  const fetcher = vi.fn(() => new Promise<Response>((resolve) => {
    release = () => resolve(Response.json(response, {
      status,
      headers: { "X-ADTR-User-ID": "7" },
    }));
  }));
  vi.stubGlobal("fetch", fetcher);
  const result = invoke(signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    path,
    expect.objectContaining({ method: "GET", signal, redirect: "error" }),
  );
  return { result, release };
}

describe("dictionary 2 user assets validate the exact sent query", () => {
  it("accepts the original page even if its caller later changes filters and size", async () => {
    const q = listQuery();
    const body = list();
    const pending = held(listPath, (signal) => userAssetsV2API.list(q, 7, signal), body);
    Object.assign(q, { pageSize: 10, search: "other" });
    pending.release();
    await expect(pending.result).resolves.toEqual(body);
  });

  it("rejects the new size of the caller, not sent to the server", async () => {
    const q = listQuery();
    const pending = held(listPath, (signal) => userAssetsV2API.list(q, 7, signal), list(10));
    q.pageSize = 10;
    pending.release();
    await expect(pending.result).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("accepts the originally requested object after caller reuse", async () => {
    const q = detailQuery();
    const body = detail();
    const pending = held(detailPath, (signal) => userAssetsV2API.detail(q, 7, signal), body);
    Object.assign(q, { observationId: "observation-b", expectedCredentialRevision: "3" });
    pending.release();
    await expect(pending.result).resolves.toEqual(body);
  });

  it("rejects a different observation even if caller now asks for it", async () => {
    const q = detailQuery();
    const pending = held(detailPath, (signal) => userAssetsV2API.detail(q, 7, signal),
      { ...detail(), observationId: "observation-b" });
    q.observationId = "observation-b";
    pending.release();
    await expect(pending.result).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("preserves the actual HTTP denial after caller mutation", async () => {
    const q = listQuery();
    const pending = held(listPath, (signal) => userAssetsV2API.list(q, 7, signal),
      { error: "forbidden" }, 403);
    q.pageSize = 10;
    pending.release();
    await expect(pending.result).rejects.toMatchObject({ code: "forbidden", status: 403 });
  });
});
