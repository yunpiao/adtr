import { useLayoutEffect } from "react";
import { act, render, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { taskError } from "./task-api";
import { useTaskRead } from "./task-common";

describe("task read errors", () => {
  it.each(["network", "invalid_response"])(
    "shows read-only guidance for %s while preserving write guidance",
    async (code) => {
      const failure = new ApiError(code);
      const load = vi.fn(async () => {
        throw failure;
      });
      const sessionChanged = vi.fn();
      const { result } = renderHook(() =>
        useTaskRead("task-read", load, sessionChanged),
      );

      await waitFor(() => expect(result.current.busy).toBe(false));
      expect(result.current.data).toBeNull();
      expect(result.current.error).toMatch(/读取|刷新/);
      expect(result.current.error).not.toMatch(/幂等键|验证码|提交/);
      expect(sessionChanged).not.toHaveBeenCalled();
      expect(taskError(failure)).toMatch(/幂等键/);
    },
  );

  it("preserves a caller's explicit read formatter", async () => {
    const load = vi.fn(async () => {
      throw new ApiError("network");
    });
    const { result } = renderHook(() =>
      useTaskRead("custom", load, vi.fn(), undefined, () => "专用读取提示"),
    );
    await waitFor(() => expect(result.current.error).toBe("专用读取提示"));
  });
});

it("does not expose a different task read key's rows in the first layout commit", async () => {
  const commits: Array<{ key: string; data: string | null; busy: boolean }> = [];
  const changed = vi.fn();
  function Probe({ requestKey }: { requestKey: string }) {
    const read = useTaskRead(requestKey, async () => requestKey, changed);
    useLayoutEffect(() => {
      commits.push({ key: requestKey, data: read.data, busy: read.busy });
    });
    return null;
  }
  const view = render(<Probe requestKey="page-1" />);
  await waitFor(() =>
    expect(commits.at(-1)).toEqual({
      key: "page-1", data: "page-1", busy: false,
    }),
  );
  await act(async () => view.rerender(<Probe requestKey="page-2" />));
  expect(commits.find((entry) => entry.key === "page-2")).toEqual({
    key: "page-2", data: null, busy: true,
  });
  expect(commits.at(-1)).toEqual({
    key: "page-2", data: "page-2", busy: false,
  });
});

it("does not issue an old poll using a newly committed task query", async () => {
  vi.useFakeTimers();
  const sent: string[] = [];
  function Probe({ requestKey }: { requestKey: string }) {
    useTaskRead(
      requestKey,
      async () => {
        sent.push(requestKey);
        return requestKey;
      },
      () => {},
      () => requestKey === "old",
    );
    useLayoutEffect(() => {
      if (requestKey === "new") vi.advanceTimersByTime(1000);
    }, [requestKey]);
    return null;
  }
  const view = render(<Probe requestKey="old" />);
  try {
    await act(async () => {});
    expect(sent).toEqual(["old"]);
    await act(async () => view.rerender(<Probe requestKey="new" />));
    expect(sent).toEqual(["old", "new"]);
  } finally {
    view.unmount();
    vi.useRealTimers();
  }
});
