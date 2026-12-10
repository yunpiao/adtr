import { act, renderHook, waitFor } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { expect, it, vi } from "vitest";
import { ApiError } from "./api";
import { useAuditRead } from "./audit-common";

it("hides an old same-query failure before the refreshed effect runs", async () => {
  const load = vi.fn<(_signal: AbortSignal) => Promise<string>>();
  load
    .mockRejectedValueOnce(new ApiError("result_too_large", 422))
    .mockImplementationOnce(() => new Promise<string>(() => {}));
  const sessionChanged = vi.fn();
  const commits: Array<{ busy: boolean; error: string; status?: number }> = [];
  const { result } = renderHook(() => {
    const value = useAuditRead("same-audit-query", load, sessionChanged);
    useLayoutEffect(() => {
      commits.push({ busy: value.busy, error: value.error, status: value.failure?.status });
    });
    return value;
  });
  await waitFor(() => expect(result.current.failure?.status).toBe(422));
  commits.length = 0;
  act(() => result.current.refresh());
  expect(load).toHaveBeenCalledTimes(2);
  expect(commits.length).toBeGreaterThan(0);
  expect(commits.every((value) => value.busy && !value.error && value.status === undefined)).toBe(true);
  expect(sessionChanged).not.toHaveBeenCalled();
});
