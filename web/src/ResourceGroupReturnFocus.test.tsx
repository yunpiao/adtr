import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import ResourceGroups from "./ResourceGroups";
import type { Profile } from "./api";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("returns focus to the resource group heading before a list reread finishes", async () => {
  const group = {
    id: "Group_A",
    name: "SyntheticGroup",
    mark: "",
    datas: [],
    applyRoleCount: 0,
    createTime: "2026-10-01T00:00:00Z",
  };
  let listReads = 0;
  let release!: (value: Response) => void;
  const pending = new Promise<Response>((resolve) => { release = resolve; });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = url.split("?")[0];
    if (path === "/api/resources/groups/detail")
      return Response.json({ meta: group });
    if (path !== "/api/resources/groups")
      throw new Error("Unexpected request: " + url);
    if (++listReads > 1) return pending;
    return Response.json({
      metas: [group],
      page: { pageIdx: 1, pageSize: 20, total: 1, totalPage: 1 },
      exhausted: true,
    });
  }));
  render(<ResourceGroups context={{
    profile: { ID: 1 } as Profile,
    can: (endpoint) => endpoint === "GET /api/resources/groups/detail",
    sessionChanged: vi.fn(),
  }} />);
  const heading = screen.getByRole("heading", { name: "资源组" });
  const details = await screen.findByRole("button", { name: "查看 SyntheticGroup" });
  expect(heading).not.toHaveFocus();
  await userEvent.click(details);
  await userEvent.click(await screen.findByRole("button", { name: "返回资源组列表" }));
  expect(heading).toHaveFocus();
  const search = screen.getByRole("textbox", { name: "搜索资源组名称" });
  await userEvent.click(search);
  release(Response.json({ error: "internal" }, { status: 500 }));
  await screen.findByRole("alert");
  expect(search).toHaveFocus();
  expect(listReads).toBe(2);
});
