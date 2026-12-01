import { renderHook, waitFor } from "@testing-library/react";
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
