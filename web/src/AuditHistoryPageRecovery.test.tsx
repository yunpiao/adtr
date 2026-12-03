import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import AuditHistory from "./AuditHistory";
import type { Profile } from "./api";
import type { ExportHistoryQuery } from "./audit-history";

const { state } = vi.hoisted(() => ({
  state: {
    busy: false,
    data: {
      page: { pageIdx: 4, pageSize: 10, total: 21, totalPage: 3 },
      list: [],
      exhausted: true,
    },
    error: "",
    refresh: vi.fn(),
  },
}));
vi.mock("./audit-common", () => ({ useAuditRead: () => state }));

afterEach(cleanup);

it("offers the last page for an out-of-range empty result without losing applied filters", async () => {
  const query: ExportHistoryQuery = {
    pageIdx: 4,
    pageSize: 10,
    status: ["succeeded"],
    startTm: "2026-10-07T08:00:00Z",
    endTm: "2026-10-08T08:00:00Z",
    sortTm: 1,
  };
  const change = vi.fn();
  const props = {
    context: { profile: { ID: 1 } as Profile, can: () => false, sessionChanged: vi.fn() },
    query, change, open: vi.fn(), done: vi.fn(),
  };
  const { rerender } = render(<AuditHistory {...props} />);
  const action = () => screen.getByRole("button", { name: "返回最后一页导出" });
  expect(change).not.toHaveBeenCalled();
  state.busy = true;
  rerender(<AuditHistory {...props} />);
  expect(action()).toBeDisabled();
  state.busy = false;
  rerender(<AuditHistory {...props} />);
  await userEvent.click(action());
  expect(change).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith({ ...query, pageIdx: 3 });
  state.data.page = { ...state.data.page, total: 0, totalPage: 0 };
  rerender(<AuditHistory {...props} />);
  expect(screen.queryByRole("button", { name: "返回最后一页导出" })).not.toBeInTheDocument();
  expect(screen.getByText("当前页没有符合条件的可见导出。")).toBeInTheDocument();
});

it("allows millisecond UTC bounds without rounding when submitting the filter", () => {
  const change = vi.fn();
  const query: ExportHistoryQuery = {
    pageIdx: 1,
    pageSize: 20,
    status: [],
    startTm: "",
    endTm: "",
    sortTm: -1,
  };
  render(
    <AuditHistory
      context={{ profile: { ID: 1 } as Profile, can: () => false, sessionChanged: vi.fn() }}
      query={query}
      change={change}
      open={vi.fn()}
      done={vi.fn()}
    />,
  );
  const start = screen.getByLabelText("导出创建开始时间（UTC）") as HTMLInputElement;
  const end = screen.getByLabelText("导出创建结束时间（UTC，不包含）") as HTMLInputElement;
  expect(start).toHaveAttribute("step", "0.001");
  expect(end).toHaveAttribute("step", "0.001");
  fireEvent.change(start, { target: { value: "2026-10-07T08:00:00.123" } });
  fireEvent.change(end, { target: { value: "2026-10-07T08:00:00.124" } });
  expect(start.validity.stepMismatch).toBe(false);
  expect(end.validity.stepMismatch).toBe(false);
  fireEvent.submit(start.form!);
  expect(change).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith({
    ...query,
    startTm: "2026-10-07T08:00:00.123Z",
    endTm: "2026-10-07T08:00:00.124Z",
  });
});
