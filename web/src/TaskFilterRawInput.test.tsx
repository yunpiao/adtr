import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import TaskWorkspace from "./TaskWorkspace";
import type { Profile } from "./api";
import { taskOperations } from "./task-api";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "#account");
});

it("keeps the applied task list when raw task kind input contains a lone surrogate", async () => {
  window.history.replaceState({}, "", "#tasks");
  const requested: URLSearchParams[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const target = new URL(url, "https://example.test");
    if (target.pathname === "/api/access/menu")
      return Response.json({ menu: [{ mark: "tasks", auth: { readable: true } }] });
    if (target.pathname === "/api/access/check")
      return Response.json({ results: taskOperations.map((p) => p === "GET /api/tasks") });
    expect(target.pathname).toBe("/api/tasks");
    expect(init.method).toBe("GET");
    requested.push(target.searchParams);
    return Response.json({
      page: {
        pageIdx: Number(target.searchParams.get("pageIdx")),
        pageSize: Number(target.searchParams.get("pageSize")),
        total: 0,
        totalPage: 0,
      },
      tasks: [],
      exhausted: true,
    });
  }));
  render(<TaskWorkspace profile={{
    ID: 311,
    username: "synthetic_reader",
    csrfToken: "synthetic-read-only",
  } as Profile} sessionChanged={vi.fn()} />);
  await screen.findByRole("table", { name: "任务列表" });
  const summary = () => screen.getByText(/^筛选条件/, { selector: "summary" });
  const fillKind = (value: string) => fireEvent.change(
    screen.getByLabelText("任务种类筛选"),
    { target: { value } },
  );
  const apply = () => fireEvent.click(screen.getByRole("button", { name: "筛选任务" }));
  fireEvent.click(summary());
  fillKind("infrastructure.health");
  apply();
  await waitFor(() => expect(requested).toHaveLength(2));
  expect(requested[1]?.get("taskName")).toBe("infrastructure.health");

  fireEvent.click(summary());
  const applied = window.history.state;
  for (const malformed of ["\ud800", "a\udfff"]) {
    fillKind(malformed);
    apply();
    expect(screen.getByText(/任务种类必须是有效 Unicode/)).toBeVisible();
    expect(window.history.state).toEqual(applied);
    expect(requested).toHaveLength(2);
    expect(summary().parentElement).toHaveAttribute("open");
  }
});
