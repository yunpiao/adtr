import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ResourceGroups from "./ResourceGroups";
import type { Profile } from "./api";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("returns to the last resource-group page explicitly without losing filters", async () => {
  let total = 11;
  const requested: URLSearchParams[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const target = new URL(url, "https://example.test");
    expect(target.pathname).toBe("/api/resources/groups");
    expect(init.method).toBe("GET");
    const q = target.searchParams;
    requested.push(q);
    const pageIdx = Number(q.get("pageIdx"));
    const pageSize = Number(q.get("pageSize"));
    const offset = (pageIdx - 1) * pageSize;
    const metas = Array.from(
      { length: Math.min(pageSize, Math.max(0, total - offset)) },
      (_, i) => ({
        id: `Group_${offset + i + 1}`,
        name: `Team${offset + i + 1}`,
        mark: "",
        datas: [],
        applyRoleCount: 0,
        createTime: "2026-10-01T00:00:00Z",
      }),
    );
    return Response.json({
      metas,
      page: { pageIdx, pageSize, total, totalPage: Math.ceil(total / pageSize) },
      exhausted: offset + metas.length >= total,
    });
  }));
  render(<ResourceGroups context={{
    profile: { ID: 1 } as Profile,
    can: () => false,
    sessionChanged: vi.fn(),
  }} />);
  await screen.findByText("Team1", { exact: true });
  fireEvent.change(screen.getByLabelText("搜索资源组名称"), { target: { value: "Team" } });
  fireEvent.change(screen.getByLabelText("每页条数"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("资源组排序"), { target: { value: "true" } });
  fireEvent.click(screen.getByRole("button", { name: "筛选资源组" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "下一页" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  await screen.findByText("Team11", { exact: true });

  total = 3;
  fireEvent.click(screen.getByRole("button", { name: "刷新资源组列表" }));
  const recover = await screen.findByRole("button", { name: "返回最后一页资源组" });
  expect(screen.getByText("当前页已超出资源组列表范围。")).toBeVisible();
  expect(requested.at(-1)?.get("pageIdx")).toBe("2");
  const count = requested.length;
  fireEvent.click(recover);
  await screen.findByText("Team1", { exact: true });
  expect(requested).toHaveLength(count + 1);
  const expected = new URLSearchParams(requested[count - 1]);
  expected.set("pageIdx", "1");
  expect(requested.at(-1)?.toString()).toBe(expected.toString());
  expect(expected.get("name")).toBe("Team");
  expect(expected.get("pageSize")).toBe("10");
  expect(expected.get("sort")).toBe("true");

  total = 0;
  fireEvent.click(screen.getByRole("button", { name: "刷新资源组列表" }));
  await screen.findByText("没有匹配的资源组。");
  expect(screen.queryByRole("button", { name: "返回最后一页资源组" })).not.toBeInTheDocument();
});
