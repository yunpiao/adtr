import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { accessRequest } from "./access-api";
import type { Profile } from "./api";
import ResourcesWorkspace from "./ResourcesWorkspace";

const { panels } = vi.hoisted(() => ({
  panels: { scope: vi.fn(), groups: vi.fn(), tenant: vi.fn() },
}));
vi.mock("./access-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./access-api")>()),
  accessRequest: vi.fn(),
}));
vi.mock("./ResourceScope", () => ({
  default: () => {
    panels.scope();
    return <h3>当前数据权限</h3>;
  },
}));
vi.mock("./ResourceGroups", () => ({
  default: () => {
    panels.groups();
    return <h3>资源组</h3>;
  },
}));
vi.mock("./ResourceTenant", () => ({
  default: () => {
    panels.tenant();
    return <h3>租户配置</h3>;
  },
}));

const profile = { ID: 1, csrfToken: "synthetic" } as Profile;
function stubCapabilities(allowed: ReadonlySet<string>, rolesReadable = true) {
  vi.mocked(accessRequest).mockImplementation(async (path, _signal, body) => {
    if (path === "/menu")
      return { menu: [{ mark: "roles", auth: { readable: rolesReadable, writeable: false } }] } as never;
    if (path !== "/check") throw new Error(`Unexpected capability route: ${path}`);
    const { paths } = body as { paths: string[] };
    return { results: paths.map((operation) => allowed.has(operation)) } as never;
  });
}
function mount(hash: string) {
  window.history.replaceState({}, "", hash);
  render(<ResourcesWorkspace profile={profile} sessionChanged={vi.fn()} />);
}
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.history.replaceState({}, "", "#account");
});

it("restores a saved authorized category without mounting the default", async () => {
  stubCapabilities(new Set(["GET /api/resources/grants", "GET /api/resources/tenant"]));
  mount("#resources/tenant");
  await screen.findByRole("heading", { name: "租户配置" });
  expect(screen.getByRole("button", { name: "租户配置" })).toHaveAttribute("aria-current", "page");
  expect(panels.scope).not.toHaveBeenCalled();
});

it("starts on the only available category at the workspace root", async () => {
  stubCapabilities(new Set(["GET /api/resources/groups"]));
  mount("#resources");
  await screen.findByRole("heading", { name: "资源组" });
  expect(screen.getByRole("button", { name: "资源组" })).toHaveAttribute("aria-current", "page");
  expect(panels.scope).not.toHaveBeenCalled();
});

it("falls back after permission refresh without reopening a denied route", async () => {
  const allowed = new Set(["GET /api/resources/tenant", "GET /api/resources/grants"]);
  stubCapabilities(allowed);
  mount("#resources/tenant");
  await screen.findByRole("heading", { name: "租户配置" });
  allowed.delete("GET /api/resources/tenant");
  panels.tenant.mockClear();
  fireEvent.click(screen.getByRole("button", { name: "重新读取资源权限" }));
  await screen.findByRole("heading", { name: "当前数据权限" });
  expect(screen.getByRole("status")).toHaveTextContent("当前账户无权打开请求的分类");
  expect(screen.queryByRole("button", { name: "租户配置" })).not.toBeInTheDocument();
  expect(panels.tenant).not.toHaveBeenCalled();
});

it("keeps the existing roles-menu gate even if the group endpoint check is positive", async () => {
  stubCapabilities(new Set(["GET /api/resources/groups"]), false);
  mount("#resources/groups");
  expect(await screen.findByText("服务器没有授予可用的资源功能权限。")).toBeInTheDocument();
  expect(panels.groups).not.toHaveBeenCalled();
});
