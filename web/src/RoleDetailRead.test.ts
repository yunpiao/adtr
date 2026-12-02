import { afterEach, describe, expect, it, vi } from "vitest";
import { readRoleDetail } from "./access-api";

function detail(id: string) {
  return {
    role: {
      id,
      name: "示例角色",
      userNum: 0,
      remark: "",
      allowDelete: false,
      allowEdit: false,
      created: "2026-11-30T00:00:00Z",
      dataSrc: {},
    },
    permissions: [
      {
        mark: "roles",
        name: "Roles",
        auth: { readable: false, writeable: false },
        allow_auth: { readable: true, writeable: true },
        children: [],
        paths: [],
        checked: false,
        icon: "roles",
      },
    ],
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("role detail read", () => {
  it("requests the exact selected ID and preserves the signal and response", async () => {
    const roleID = "abcdefghijklmnopqrstuvwx";
    const signal = new AbortController().signal;
    const response = detail(roleID);
    const fetchMock = vi.fn().mockResolvedValue(Response.json(response));
    vi.stubGlobal("fetch", fetchMock);

    await expect(readRoleDetail(roleID, signal)).resolves.toEqual(response);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/access/roles/detail?roleID=abcdefghijklmnopqrstuvwx",
      expect.objectContaining({ method: "GET", signal }),
    );
  });

  it.each([
    detail("another-role"),
    { role: {}, permissions: [] },
    null,
    { ...detail("selected"), permissions: null },
    { ...detail("selected"), permissions: [] },
    { ...detail("selected"), permissions: [null] },
    {
      ...detail("selected"),
      permissions: [
        detail("selected").permissions[0],
        detail("selected").permissions[0],
      ],
    },
    {
      ...detail("selected"),
      role: { ...detail("selected").role, allowEdit: "false" },
    },
    {
      ...detail("selected"),
      role: { ...detail("selected").role, userNum: -1 },
    },
  ])("rejects an unusable detail response (%j)", async (response) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json(response)));
    await expect(
      readRoleDetail("selected", new AbortController().signal),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });

  it.each([
    [401, "unauthenticated"],
    [403, "forbidden"],
    [404, "not_found"],
  ] as const)("preserves the server error status %i", async (status, error) => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ error }, { status })),
    );
    await expect(
      readRoleDetail("selected", new AbortController().signal),
    ).rejects.toMatchObject({ code: error, status });
  });

  it("propagates cancellation instead of converting it to a network error", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(controller.signal.reason));
    await expect(readRoleDetail("selected", controller.signal)).rejects.toBe(
      controller.signal.reason,
    );
  });
});
