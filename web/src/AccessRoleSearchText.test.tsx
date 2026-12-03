import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import AccessRoles from "./AccessRoles";
import { readAccessRoleList } from "./access-api";
import type { Profile } from "./api";

vi.mock("./access-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./access-api")>()),
  readAccessRoleList: vi.fn(),
}));

const read = vi.mocked(readAccessRoleList);

async function mount() {
  read.mockImplementation(async (query) => {
    const q = new URLSearchParams(query);
    return {
      page: {
        pageIdx: Number(q.get("pageIdx")),
        pageSize: Number(q.get("pageSize")),
        total: 0,
        totalPage: 0,
      },
      list: [],
      exhausted: true,
    };
  });
  render(
    <AccessRoles context={{
      profile: { ID: 1, csrfToken: "synthetic" } as Profile,
      can: () => false,
      sessionChanged: vi.fn(),
    }} />,
  );
  await screen.findByText("没有符合条件的角色。");
  return screen.getByLabelText("搜索角色名称");
}
const apply = () => fireEvent.click(screen.getByRole("button", { name: "筛选角色" }));
const sentSearch = () => new URLSearchParams(read.mock.calls.at(-1)?.[0]).get("search");
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("applies the entire 50-code-point supplementary keyword", async () => {
  const field = await mount();
  const user = userEvent.setup();
  const word = "𠮷".repeat(50);
  await user.click(field);
  await user.paste(word);
  expect(field).toHaveValue(word);
  apply();
  await waitFor(() => expect(sentSearch()).toBe(word));
});

it("keeps an overlong draft and the previous applied query until correction", async () => {
  const field = await mount();
  fireEvent.change(field, { target: { value: "已应用" } });
  apply();
  await waitFor(() => expect(sentSearch()).toBe("已应用"));
  const before = read.mock.calls.length;
  const word = "𠮷".repeat(51);
  fireEvent.change(field, { target: { value: word } });
  apply();
  expect(screen.getByRole("alert")).toHaveTextContent("最多 50 个字符");
  expect(field).toHaveValue(word);
  expect(read.mock.calls).toHaveLength(before);
  expect(sentSearch()).toBe("已应用");
  fireEvent.click(screen.getByRole("button", { name: "清空角色名关键词" }));
  expect(field).toHaveValue("");
  expect(field).toHaveFocus();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(read.mock.calls).toHaveLength(before);
});
