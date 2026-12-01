import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ResourceGroups from "./ResourceGroups";
import type { ResourceContext } from "./resource-common";

afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "#resources/groups");
});

it("clears a previous name result while rechecking and after a failed recheck", async () => {
  let resolve!: (value: Response) => void;
  const pending = new Promise<Response>((done) => {
    resolve = done;
  });
  const check = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ isExist: false }))
    .mockReturnValueOnce(pending)
    .mockResolvedValueOnce(Response.json({ isExist: true }));
  const fetcher = vi.fn((url: string, init: RequestInit) => {
    expect(init.method).toBe("GET");
    if (url.startsWith("/api/resources/groups/exists?")) return check(url, init);
    expect(url.startsWith("/api/resources/groups?")).toBe(true);
    return Promise.resolve(
      Response.json({
        page: { pageIdx: 1, pageSize: 20, total: 0, totalPage: 0 },
        metas: [],
        exhausted: true,
      }),
    );
  });
  vi.stubGlobal("fetch", fetcher);
  const context: ResourceContext = {
    sessionChanged: vi.fn(),
    can: () => true,
    profile: {
      ID: 1,
      username: "synthetic-admin",
      role: "platform_admin",
      priv: 1,
      email: "",
      mobile: "",
      remark: "",
      passStrength: "high",
      hasMfa: true,
      needChangePwd: false,
      isExpired: false,
      passwordNotUpdatedDays: 0,
      pwdUpdateTm: "2026-12-01T00:00:00Z",
      csrfToken: "synthetic",
    },
  };
  render(<ResourceGroups context={context} />);
  fireEvent.click(await screen.findByRole("button", { name: "新增资源组" }));
  fireEvent.change(screen.getByLabelText("资源组名称"), {
    target: { value: "重名%组" },
  });
  const button = screen.getByRole("button", { name: "检查资源组名称" });
  fireEvent.click(button);
  await screen.findByText(/重名%组.*当前未占用/);

  fireEvent.click(button);
  expect(button).toBeDisabled();
  expect(screen.queryByText(/当前未占用/)).not.toBeInTheDocument();
  await act(async () => resolve(Response.json(null)));
  await screen.findByText(/服务返回了无法识别的结果/);
  expect(screen.queryByText(/当前未占用/)).not.toBeInTheDocument();
  expect(button).toBeEnabled();

  fireEvent.click(button);
  await screen.findByText(/重名%组.*已存在/);
  expect(screen.queryByText(/服务返回了无法识别的结果/)).not.toBeInTheDocument();
  expect(check).toHaveBeenCalledTimes(3);
  for (const [url] of check.mock.calls) {
    expect(new URL(url, "https://synthetic.invalid").searchParams.get("name")).toBe(
      "重名%组",
    );
  }
});
