import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ResourceGroups from "./ResourceGroups";
import type { Profile } from "./api";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("rejects invalid raw search text without changing the applied filters", async () => {
  const requested: URLSearchParams[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const target = new URL(url, "https://example.test");
    expect(target.pathname).toBe("/api/resources/groups");
    requested.push(target.searchParams);
    return Response.json({
      metas: [],
      page: {
        pageIdx: Number(target.searchParams.get("pageIdx")),
        pageSize: Number(target.searchParams.get("pageSize")),
        total: 0,
        totalPage: 0,
      },
      exhausted: true,
    });
  }));
  render(<ResourceGroups context={{
    profile: { ID: 1 } as Profile,
    can: () => false,
    sessionChanged: vi.fn(),
  }} />);
  await screen.findByText("没有匹配的资源组。");
  const input = screen.getByLabelText("搜索资源组名称");
  const submit = screen.getByRole("button", { name: "筛选资源组" });
  for (const value of ["Name\u0085", "\ud800", "𠮷".repeat(51)]) {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(submit);
    expect(screen.getByRole("alert")).toBeVisible();
    expect(requested).toHaveLength(1);
  }

  fireEvent.change(screen.getByLabelText("每页条数"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("资源组排序"), { target: { value: "true" } });
  const literal = "  𠮷%e\u0301_+\ufffd&  ";
  fireEvent.change(input, { target: { value: literal } });
  fireEvent.click(submit);
  await waitFor(() => expect(requested).toHaveLength(2));
  expect(requested[1]?.get("name")).toBe(literal);
  expect(requested[1]?.get("pageIdx")).toBe("1");
  expect(requested[1]?.get("pageSize")).toBe("10");
  expect(requested[1]?.get("sort")).toBe("true");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  fireEvent.change(input, { target: { value: "𠮷".repeat(50) } });
  fireEvent.click(submit);
  await waitFor(() => expect(requested).toHaveLength(3));
  expect(requested[2]?.get("name")).toBe("𠮷".repeat(50));
});
