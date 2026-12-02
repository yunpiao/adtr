import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import AccessUsers from "./AccessUsers";
import type { Profile } from "./api";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("recovers an empty out-of-range user page without clearing filters", async () => {
  const fetcher = vi.fn(async (url: string) => {
    const params = new URL(url, "https://test.invalid").searchParams;
    const pageIdx = Number(params.get("pageIdx"));
    const pageSize = Number(params.get("pageSize"));
    const total = pageIdx === 4 ? 41 : 61;
    return Response.json({
      page: { pageIdx, pageSize, total, totalPage: Math.ceil(total / pageSize) },
      List: [],
      exhausted: (pageIdx - 1) * pageSize >= total,
    });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<AccessUsers roles={[]} context={{
    profile: { ID: 1 } as Profile,
    can: () => false,
    menu: [],
    sessionChanged: vi.fn(),
  }} />);
  await screen.findByRole("table", { name: "平台用户列表" });
  fireEvent.change(screen.getByLabelText("搜索用户名"), { target: { value: "alice" } });
  fireEvent.change(screen.getByLabelText("排序"), { target: { value: "2" } });
  await userEvent.click(screen.getByRole("button", { name: "应用筛选" }));
  await screen.findByRole("table", { name: "平台用户列表" });
  for (const page of [2, 3, 4]) {
    await userEvent.click(screen.getByRole("button", { name: "下一页" }));
    await screen.findByText(new RegExp("第 " + page + " /"));
  }
  expect(screen.queryByText("没有符合条件的用户。")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(5);
  const previous = new URL(fetcher.mock.calls[4][0], "https://test.invalid");
  await userEvent.click(screen.getByRole("button", { name: "返回最后一页用户" }));
  await screen.findByText(/第 3 \//);
  expect(fetcher).toHaveBeenCalledTimes(6);
  const next = new URL(fetcher.mock.calls[5][0], "https://test.invalid");
  previous.searchParams.set("pageIdx", "3");
  expect(next.href).toBe(previous.href);
  expect(next.searchParams.get("search")).toBe("alice");
  expect(next.searchParams.get("sort")).toBe("2");
});
