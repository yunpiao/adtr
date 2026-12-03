import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AccessRoles from "./AccessRoles";
import { readAccessRoleList } from "./access-api";
import type { Profile } from "./api";

vi.mock("./access-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./access-api")>()),
  readAccessRoleList: vi.fn(),
}));

const read = vi.mocked(readAccessRoleList);
afterEach(() => {
  cleanup();
  read.mockReset();
});

it("returns to the last counted role page only on request and keeps applied filters", async () => {
  let total = 11;
  let omitRows = false;
  read.mockImplementation(async (query) => {
    const q = new URLSearchParams(query);
    const pageIdx = Number(q.get("pageIdx"));
    const pageSize = Number(q.get("pageSize"));
    const offset = (pageIdx - 1) * pageSize;
    const list = Array.from(
      { length: omitRows ? 0 : Math.min(pageSize, Math.max(0, total - offset)) },
      (_, i) => ({
        id: `Role${offset + i + 1}`,
        name: `Team${offset + i + 1}`,
        userNum: 0,
        remark: "",
        allowDelete: false,
        allowEdit: false,
        created: "2026-12-01T00:00:00Z",
        dataSrc: {},
      }),
    );
    return {
      page: { pageIdx, pageSize, total, totalPage: Math.ceil(total / pageSize) },
      list,
      exhausted: offset + list.length >= total,
    };
  });
  render(<AccessRoles context={{
    profile: { ID: 1, csrfToken: "synthetic" } as Profile,
    can: () => false,
    sessionChanged: vi.fn(),
  }} />);
  await screen.findByText("Team1", { exact: true });
  fireEvent.change(screen.getByLabelText("搜索角色名称"), { target: { value: "Team +" } });
  fireEvent.change(screen.getByLabelText("每页条数"), { target: { value: "10" } });
  fireEvent.change(screen.getByLabelText("角色排序"), { target: { value: "1" } });
  fireEvent.click(screen.getByRole("button", { name: "筛选角色" }));
  await waitFor(() =>
    expect(new URLSearchParams(read.mock.calls.at(-1)?.[0]).get("search")).toBe("Team +"),
  );
  await waitFor(() => expect(screen.getByRole("button", { name: "下一页" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "下一页" }));
  await screen.findByText("Team11", { exact: true });

  total = 3;
  fireEvent.click(screen.getByRole("button", { name: "刷新角色列表" }));
  const recover = await screen.findByRole("button", { name: "返回最后一页角色" });
  const current = new URLSearchParams(read.mock.calls.at(-1)?.[0]);
  expect(current.get("pageIdx")).toBe("2");
  const count = read.mock.calls.length;
  fireEvent.click(recover);
  await screen.findByText("Team1", { exact: true });
  expect(read).toHaveBeenCalledTimes(count + 1);
  current.set("pageIdx", "1");
  expect(read.mock.calls.at(-1)?.[0]).toBe(current.toString());
  expect(current.get("search")).toBe("Team +");
  expect(current.get("pageSize")).toBe("10");
  expect(current.get("sort")).toBe("1");

  omitRows = true;
  fireEvent.click(screen.getByRole("button", { name: "刷新角色列表" }));
  await screen.findByText("当前页没有角色，请刷新列表重新核对。");
  expect(screen.queryByRole("button", { name: "返回最后一页角色" })).toBeNull();

  total = 0;
  fireEvent.click(screen.getByRole("button", { name: "刷新角色列表" }));
  await screen.findByText("没有符合条件的角色。");
  expect(screen.queryByRole("button", { name: "返回最后一页角色" })).toBeNull();
});
