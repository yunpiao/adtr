import { afterEach, describe, expect, it, vi } from "vitest";
import { readResourceTenant } from "./resource-tenant-read";

const tenant = { maxAdCount: 0, expireTime: 0, uid: "synthetic", name: "测试" };
afterEach(() => vi.unstubAllGlobals());

function read(body: unknown, status = 200) {
  const signal = new AbortController().signal;
  const fetcher = vi.fn(async () => Response.json(body, { status }));
  vi.stubGlobal("fetch", fetcher);
  const result = readResourceTenant(signal);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith(
    "/api/resources/tenant",
    expect.objectContaining({ method: "GET", signal }),
  );
  return result;
}

describe("tenant adjustment uses a verified configuration or a confirmed unconfigured state", () => {
  it("keeps zero for an existing expired configuration", async () => {
    await expect(read(tenant)).resolves.toEqual(tenant);
  });

  it("keeps numeric upper bounds and astral Unicode within text limits", async () => {
    const valid = {
      maxAdCount: 100000,
      expireTime: 253402300799,
      uid: "😀".repeat(256),
      name: "😀".repeat(32),
    };
    await expect(read(valid)).resolves.toEqual(valid);
  });

  it("only recognizes an authoritative 409 as unconfigured", async () => {
    await expect(read({ error: "tenant_not_configured" }, 409)).resolves.toEqual(null);
    await expect(read({ error: "tenant_not_configured" }, 403))
      .rejects.toMatchObject({ code: "tenant_not_configured", status: 403 });
  });

  it("does not treat a null or structurally invalid success as editable", async () => {
    for (const invalid of [null, [], {}, { ...tenant, uid: [] }]) {
      await expect(read(invalid)).rejects.toMatchObject({ code: "invalid_response" });
    }
  });

  it("rejects configured fields outside the persisted schema", async () => {
    for (const invalid of [
      { ...tenant, maxAdCount: "0" },
      { ...tenant, maxAdCount: 100001 },
      { ...tenant, maxAdCount: -1 },
      { ...tenant, expireTime: 1.5 },
      { ...tenant, expireTime: 253402300800 },
      { ...tenant, expireTime: -1 },
      { ...tenant, name: "😀".repeat(33) },
      { ...tenant, uid: "\ud800" },
      { ...tenant, name: "" },
    ]) {
      await expect(read(invalid)).rejects.toMatchObject({ code: "invalid_response" });
    }
  });

  it("preserves unrelated errors", async () => {
    await expect(read({ error: "unauthenticated" }, 401))
      .rejects.toMatchObject({ code: "unauthenticated", status: 401 });
    await expect(read({ error: "forbidden" }, 403))
      .rejects.toMatchObject({ code: "forbidden", status: 403 });
  });
});
