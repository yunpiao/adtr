import { revealNavigation } from "./test-navigation";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import SystemWorkspace from "./SystemWorkspace";
import { observationReason } from "./system-common";
import { ApiError, type Profile } from "./api";
import { labels, marks, type Permission } from "./access-api";
import { PermissionEditor } from "./access-common";
import {
  systemAPI,
  systemOperations,
  validCurrent,
  validContainerMemory,
  validHistory,
  type ContainerMemoryMetric,
  type Current,
  type HistoryInput,
  type StorageItem,
  type SystemInfo,
} from "./system-api";

const now = "2026-10-07T08:00:00Z",
  seconds = Date.parse(now) / 1000;
const meta = {
  observedAt: now,
  source: "linux_proc",
  scope: "kernel_visible",
  availability: "available" as const,
};
const disk: StorageItem = {
  ...meta,
  source: "linux_statfs",
  scope: "runtime_filesystem",
  id: "runtime-root",
  mount: "/",
  fs: "overlay",
  totalBytes: "9007199254740993",
  usedBytes: "1801439850948198",
  freeBytes: "7205759403792795",
  reservedBytes: "0",
  percent: (1801439850948198 / Number(9007199254740993n)) * 100,
  alarmPercent: 85,
  revision: 0,
  alarmExceeded: false,
};
const current = (): Current => ({
  instance: "local-api",
  availability: "available",
  stale: false,
  availableSince: now,
  checkedAt: now,
  snapshot: {
    instance: "local-api",
    observedAt: now,
    cpu: { ...meta, percent: 4, intervalStart: "2026-10-07T07:59:45Z" },
    memory: {
      ...meta,
      percent: 20,
      totalBytes: "100000",
      usedBytes: "20000",
      availableBytes: "80000",
    },
    uptime: { ...meta, seconds: 123 },
    load: { ...meta, values: { one: 1, five: 2, fifteen: 3 } },
    storage: [disk],
  },
});
const storage = (item = disk) => ({
  instance: "local-api",
  storage: [item],
  total: 1,
  page: 1,
  pageSize: 20,
  availability: "available",
  stale: false,
  observedAt: now,
  checkedAt: now,
});
const unknownSummary: SystemInfo["status"] = {
  memoryUsagePercent: null, cpuUsagePercent: null, diskUsagePercent: null,
  bootTime: null, LoadAverage: null,
};
const info = (): SystemInfo => ({
  status: {
    memoryUsagePercent: 20,
    cpuUsagePercent: 4,
    diskUsagePercent: disk.percent,
    bootTime: 123,
    LoadAverage: { one: 1, five: 2, fifteen: 3 },
  },
  version: {
    engineVersion: null,
    majorVersion: null,
    engineVersionTimestamp: null,
    majorVersionTimestamp: null,
    OSPlatform: "linux",
    OSVersion: null,
    goVersion: "go1.27.1",
    revision: null,
    modified: null,
  },
  basic: {
    ip: null,
    systemName: "ADTR",
    companyName: null,
    officialWebsite: null,
  },
  upgrade: { upgradeEngineVersion: null, upgradeMajorVersion: null },
  systemCurrentTime: now,
  current: current(),
  capabilities: {
    engine: "not_configured",
    license: "unsupported",
    upgrade: "not_configured",
    cleanup: "unsupported",
  },
});
const history = (query: URLSearchParams) => {
  const startTime = Number(query.get("startTime"));
  const endTime = Number(query.get("endTime") ?? seconds);
  return {
    instance: "local-api",
    graphType: query.get("graphType"),
    info: [
      {
        mode: query.get("graphType"),
        data: {
          timestamp: [seconds - 30, seconds - 15],
          value: ["4.125", "5.375"],
          dataStatistics: { max: 5.375, min: 4.125, avg: 4.75, current: 5.375 },
        },
      },
    ],
    gaps: [
      ...(seconds - 30 - startTime > 15 ? [{ startTime, endTime: seconds - 30 }] : []),
      ...(endTime - (seconds - 15) > 16 ? [{ startTime: seconds, endTime }] : []),
    ],
    availableSince: "2026-10-07T07:59:30Z",
    sampleIntervalSeconds: 15,
  };
};
const health = () => ({
  result: "healthy",
  checkedAt: now,
  dependencies: [
    {
      id: "postgresql",
      name: "PostgreSQL",
      type: "port",
      status: "healthy",
      reason: "protocol_and_schema_verified",
      source: "postgresql_protocol",
      scope: "configured_dependency",
      checkedAt: now,
      observedAt: now,
    },
    {
      id: "cache",
      name: "Cache",
      type: "service",
      status: "not_configured",
      reason: "not_configured",
      source: "server_configuration",
      scope: "configured_dependency",
      checkedAt: now,
      observedAt: null,
    },
  ],
  worker: {
    cycles: [],
    availability: "unavailable",
    reason: "no_worker_activity",
    checkedAt: now,
    staleAfterSeconds: 15,
  },
});
const metadata = (): Permission[] =>
  marks.map((mark) => ({
    mark,
    name: labels[mark],
    auth: { readable: true, writeable: true },
    allow_auth: { readable: true, writeable: true },
    paths: [],
    children: [],
    checked: true,
    icon: mark,
  }));
const response = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response);
let profile: Profile,
  fetcher: ReturnType<typeof vi.fn>,
  override: (url: string, init: RequestInit) => Promise<Response> | undefined;
beforeEach(() => {
  profile = {
    ID: 1,
    username: "admin",
    role: "platform_admin",
    priv: 1,
    mobile: "",
    email: "",
    remark: "",
    passStrength: "high",
    hasMfa: true,
    needChangePwd: false,
    isExpired: false,
    passwordNotUpdatedDays: 0,
    pwdUpdateTm: now,
    csrfToken: "system-csrf",
  };
  window.history.replaceState({}, "", "#account");
  override = () => undefined;
  fetcher = vi.fn((url: string, init: RequestInit) => {
    const custom = override(url, init);
    if (custom) return custom;
    const [path, query] = url.split("?");
    if (path === "/api/auth/me") return response(profile);
    if (path === "/api/access/menu") return response({ menu: metadata() });
    if (path === "/api/access/check")
      return response({
        results: JSON.parse(init.body as string).paths.map(() => true),
      });
    if (path === "/api/system/info") return response(info());
    if (path === "/api/system/nodes")
      return response({
        nodeList: [
          {
            instance: "local-api",
            hostName: "synthetic-runtime",
            ip: null,
            scope: "kernel_visible",
            availability: "available",
          },
        ],
      });
    if (path === "/api/system/resources/current") return response(current());
    if (path === "/api/system/resources/history")
      return response(history(new URLSearchParams(query)));
    if (path === "/api/system/storage") return response(storage());
    if (path === "/api/system/services" || path === "/api/system/health")
      return response(health());
    if (path === "/api/system/storage/settings") {
      const v = JSON.parse(init.body as string);
      return response({
        result: 1,
        setting: {
          instance: v.instance,
          storageId: v.storageId,
          alarmPercent: v.percent,
          revision: v.expectedRevision + 1,
          updatedAt: now,
        },
      });
    }
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetcher);
});
const click = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const fill = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label, { exact: true }), {
    target: { value },
  });
const calls = (path: string) =>
  fetcher.mock.calls.filter(
    ([url]) => url.split("?")[0] === `/api/system${path}`,
  );
async function start() {
  render(<SystemWorkspace profile={profile} sessionChanged={vi.fn()} />);
  await screen.findByRole("table", { name: "已登记节点" });
}
async function edit() {
  await start();
  click("存储管理");
  await screen.findByRole("table", { name: "实际文件系统存储" });
  click("调整阈值 runtime-root");
}
const proof = () => {
  fill("操作者当前密码", "Synthetic Actor Password 123");
  fill("未使用的认证器验证码", "123456");
};

describe("system read-only route restoration", () => {
  const routes = [
    ["overview", "系统信息", "/info", "已登记节点"],
    ["resources", "资源与历史", "/resources/current", ""],
    ["storage", "存储管理", "/storage", "实际文件系统存储"],
    ["services", "服务运行状态", "/services", "实际依赖检查"],
    ["health", "平台依赖健康", "/health", "实际依赖检查"],
  ] as const;
  const businessCalls = () =>
    fetcher.mock.calls.filter(([url]) => url.startsWith("/api/system/"));
  const expectSelected = (label: string) => {
    const navigation = screen.getByRole("navigation", {
      name: "系统健康分类",
    });
    const selected = within(navigation).getByRole("button", { name: label });
    expect(selected).toHaveAttribute("aria-current", "page");
    const active = navigation.querySelectorAll('[aria-current="page"]');
    expect(active).toHaveLength(1);
  };
  const expectNoProofOrWrite = () => {
    expect(screen.queryByLabelText("操作者当前密码")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("未使用的认证器验证码"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "保存告警阈值" }),
    ).not.toBeInTheDocument();
    expect(calls("/storage/settings")).toHaveLength(0);
  };
  const expectNoReader = () => {
    expect(businessCalls()).toHaveLength(0);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "运行资源与历史" }),
    ).not.toBeInTheDocument();
    expectNoProofOrWrite();
  };

  it.each(routes)(
    "directly restores #system/%s for a read-only user with fresh authorized reads",
    async (tab, label, endpoint, table) => {
      window.history.replaceState({}, "", `#system/${tab}`);
      override = (url) =>
        url === "/api/access/check"
          ? response({
              results: systemOperations.map((operation) =>
                operation.startsWith("GET "),
              ),
            })
          : undefined;
      render(<App />);
      if (table) await screen.findByRole("table", { name: table });
      else await screen.findByRole("img", { name: /2 个实际样本/ });
      expectSelected(label);
      expect(window.location.hash).toBe(`#system/${tab}`);
      expect(calls(endpoint)).toHaveLength(1);
      if (tab === "overview") expect(calls("/nodes")).toHaveLength(1);
      else expect(calls("/info")).toHaveLength(0);
      if (tab === "resources")
        expect(calls("/resources/history")).toHaveLength(1);
      expect(
        screen.queryByRole("button", { name: "调整阈值 runtime-root" }),
      ).not.toBeInTheDocument();
      expectNoProofOrWrite();
    },
  );

  it.each([
    "#system",
    "#system/",
    "#system//health",
    "#system/%",
    "#system/Health",
    "#system/health/",
    "#system/health?tab=storage",
    "#system/health#storage",
    "#system/%68ealth",
    "#system/health/extra",
    "#system/unknown",
    "#system/storage/settings/runtime-root",
    "#system/storage/settings",
    "#system/storage/settings/unknown",
    "#system/storage%2Fsettings%2Fruntime-root",
  ])(
    "keeps %s unchanged and safely opens overview without an editor",
    async (hash) => {
      window.history.replaceState({ tab: "storage", revision: 99 }, "", hash);
      const historyLength = window.history.length;
      render(<App />);
      await screen.findByRole("table", { name: "已登记节点" });
      expectSelected("系统信息");
      expect(window.location.hash).toBe(hash);
      expect(window.history.length).toBe(historyLength);
      expect(window.history.state).toEqual({ tab: "storage", revision: 99 });
      expect(calls("/info")).toHaveLength(1);
      expect(calls("/nodes")).toHaveLength(1);
      expect(calls("/storage")).toHaveLength(0);
      expectNoProofOrWrite();
    },
  );

  it.each(["", "#System/health", "#unrelated"])(
    "preserves App account fallback for non-system hash %s",
    async (hash) => {
      window.history.replaceState({}, "", `${window.location.pathname}${hash}`);
      render(<App />);
      await screen.findByRole("heading", { name: "账户概览" });
      expectNoReader();
      expect(
        screen.queryByRole("navigation", { name: "系统健康分类" }),
      ).not.toBeInTheDocument();
    },
  );

  it.each(["menu", "check"])(
    "waits for current auth and for the still-pending %s before mounting a reader",
    async (pending) => {
      window.history.replaceState({}, "", "#system/health");
      let releaseAuth!: (value: Response) => void,
        releaseMenu!: (value: Response) => void,
        releaseCheck!: (value: Response) => void;
      override = (url) => {
        if (url === "/api/auth/me")
          return new Promise((resolve) => {
            releaseAuth = resolve;
          });
        if (url === "/api/access/menu")
          return new Promise((resolve) => {
            releaseMenu = resolve;
          });
        if (url === "/api/access/check")
          return new Promise((resolve) => {
            releaseCheck = resolve;
          });
        return undefined;
      };
      render(<App />);
      await waitFor(() => expect(releaseAuth).toBeTypeOf("function"));
      expect(
        fetcher.mock.calls.some(([url]) => url.startsWith("/api/access/")),
      ).toBe(false);
      expectNoReader();
      await act(async () => releaseAuth(await response(profile)));
      await screen.findByText("正在确认系统健康权限…");
      await waitFor(() => {
        expect(releaseMenu).toBeTypeOf("function");
        expect(releaseCheck).toBeTypeOf("function");
      });
      expectNoReader();
      await act(async () => {
        if (pending === "menu")
          releaseCheck(
            await response({ results: systemOperations.map(() => true) }),
          );
        else releaseMenu(await response({ menu: metadata() }));
      });
      expect(screen.getByText("正在确认系统健康权限…")).toBeVisible();
      expectNoReader();
      await act(async () => {
        if (pending === "menu")
          releaseMenu(await response({ menu: metadata() }));
        else
          releaseCheck(
            await response({ results: systemOperations.map(() => true) }),
          );
      });
      await screen.findByRole("table", { name: "实际依赖检查" });
      expectSelected("平台依赖健康");
      expect(calls("/health")).toHaveLength(1);
      expect(calls("/info")).toHaveLength(0);
      expectNoProofOrWrite();
    },
  );

  it.each(routes)(
    "does not mount a manually addressed %s reader when just its operation is denied",
    async (tab, label, endpoint) => {
      window.history.replaceState({}, "", `#system/${tab}`);
      override = (url) =>
        url === "/api/access/check"
          ? response({
              results: systemOperations.map(
                (operation) => operation !== `GET /api/system${endpoint}`,
              ),
            })
          : undefined;
      render(<App />);
      await screen.findByText(
        "当前账户没有此项读取权限，请选择已获授权的分类。",
      );
      expect(
        within(
          screen.getByRole("navigation", { name: "系统健康分类" }),
        ).queryByRole("button", { name: label }),
      ).not.toBeInTheDocument();
      expectNoReader();
    },
  );

  it.each([
    "denied-menu",
    "false-readable",
    "non-array-menu",
    "non-array-results",
    "short-results",
    "long-results",
    "non-boolean-result",
    "failed-menu",
    "failed-check",
  ])(
    "does not let a canonical route bypass the existing %s gate",
    async (failure) => {
      window.history.replaceState({}, "", "#system/storage");
      override = (url) => {
        if (url === "/api/access/menu") {
          if (failure === "denied-menu")
            return response({
              menu: metadata().filter((p) => p.mark !== "system"),
            });
          if (failure === "false-readable")
            return response({
              menu: metadata().map((p) => ({
                ...p,
                auth: { readable: p.mark !== "system", writeable: false },
              })),
            });
          if (failure === "non-array-menu") return response({ menu: {} });
          if (failure === "failed-menu")
            return response({ error: "forbidden" }, 403);
        }
        if (url === "/api/access/check") {
          if (failure === "non-array-results") return response({ results: {} });
          if (failure === "short-results")
            return response({
              results: systemOperations.slice(1).map(() => true),
            });
          if (failure === "long-results")
            return response({
              results: [...systemOperations.map(() => true), true],
            });
          if (failure === "non-boolean-result")
            return response({
              results: [1, ...systemOperations.slice(1).map(() => true)],
            });
          if (failure === "failed-check")
            return response({ error: "database_unavailable" }, 503);
        }
        return undefined;
      };
      render(<App />);
      const denied = ["denied-menu", "false-readable"].includes(failure);
      if (denied) await screen.findByText("当前账户没有系统健康读取权限。");
      else await screen.findByRole("alert");
      expectNoReader();
      if (!denied) {
        override = () => undefined;
        click("重新读取系统权限");
        await screen.findByRole("table", { name: "实际文件系统存储" });
        expectSelected("存储管理");
        expect(calls("/storage")).toHaveLength(1);
        expect(calls("/info")).toHaveLength(0);
        expectNoProofOrWrite();
      }
    },
  );

  it("preserves the existing truthy menu readable predicate", async () => {
    window.history.replaceState({}, "", "#system/health");
    override = (url) =>
      url === "/api/access/menu"
        ? response({
            menu: metadata().map((p) => ({
              ...p,
              auth: {
                ...p.auth,
                readable: p.mark === "system" ? 1 : p.auth.readable,
              },
            })),
          })
        : undefined;
    render(<App />);
    await screen.findByRole("table", { name: "实际依赖检查" });
    expectSelected("平台依赖健康");
    expect(calls("/health")).toHaveLength(1);
  });

  it("restores read-only Back/Forward targets and fresh-mount reload without retaining filters", async () => {
    window.history.replaceState({}, "", "#system/resources");
    const view = render(<App />);
    await screen.findByRole("img", { name: /2 个实际样本/ });
    fill("历史指标", "ram_basic");
    await screen.findByRole("heading", { name: "内存使用率历史" });
    click("存储管理");
    await screen.findByRole("table", { name: "实际文件系统存储" });
    expectSelected("存储管理");
    expect(window.history.state).toEqual({});
    const currentCount = calls("/resources/current").length;
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe("#system/resources"));
    await screen.findByRole("img", { name: /CPU 使用率：2 个实际样本/ });
    expectSelected("资源与历史");
    expect(screen.getByLabelText("历史指标")).toHaveValue("cpu_basic");
    expect(calls("/resources/current").length).toBeGreaterThan(currentCount);
    const storageCount = calls("/storage").length;
    act(() => window.history.forward());
    await waitFor(() => expect(window.location.hash).toBe("#system/storage"));
    await screen.findByRole("table", { name: "实际文件系统存储" });
    expectSelected("存储管理");
    expect(calls("/storage").length).toBeGreaterThan(storageCount);
    const reloadCount = calls("/storage").length;
    view.unmount();
    render(<App />);
    await screen.findByRole("table", { name: "实际文件系统存储" });
    expect(window.location.hash).toBe("#system/storage");
    expectSelected("存储管理");
    expect(calls("/storage").length).toBeGreaterThan(reloadCount);
    expectNoProofOrWrite();
  });

  it("aborts a departed read and ignores its late value after external read-only navigation", async () => {
    window.history.replaceState({}, "", "#system/services");
    let release!: (value: Response) => void;
    override = (url) =>
      url.startsWith("/api/system/services?")
        ? new Promise((resolve) => {
            release = resolve;
          })
        : undefined;
    render(<App />);
    await waitFor(() => expect(release).toBeTypeOf("function"));
    const signal = calls("/services")[0][1].signal as AbortSignal;
    act(() => {
      window.location.hash = "#system/storage";
    });
    await screen.findByRole("table", { name: "实际文件系统存储" });
    expectSelected("存储管理");
    expect(signal.aborted).toBe(true);
    const old = health();
    old.dependencies[0].name = "departed-private-dependency";
    await act(async () => release(await response(old)));
    expectSelected("存储管理");
    expect(
      screen.queryByText("departed-private-dependency"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("table", { name: "实际依赖检查" }),
    ).not.toBeInTheDocument();
    expect(calls("/storage").length).toBeGreaterThan(0);
    expectNoProofOrWrite();
  });

  it.each(["logout", "other-actor", "password-change"])(
    "discards a restored private read after an observed %s on history navigation",
    async (change) => {
      window.history.replaceState({}, "", "#system/health");
      let release!: (value: Response) => void;
      override = (url) =>
        url === "/api/system/health"
          ? new Promise((resolve) => {
              release = resolve;
            })
          : undefined;
      render(<App />);
      await waitFor(() => expect(release).toBeTypeOf("function"));
      const signal = calls("/health")[0][1].signal as AbortSignal;
      override = (url) => {
        if (url === "/api/auth/me")
          return change === "logout"
            ? response({ error: "unauthenticated" }, 401)
            : response({
                ...profile,
                ID: change === "other-actor" ? 2 : profile.ID,
                csrfToken: "next-system-csrf",
                needChangePwd: change === "password-change",
              });
        if (url === "/api/access/menu") return response({ menu: [] });
        return undefined;
      };
      act(() => {
        window.location.hash = "#system/storage";
      });
      if (change === "logout")
        await screen.findByRole("heading", { name: "安全登录" });
      else if (change === "password-change")
        await screen.findByText(/首次登录或管理员重置后，需要修改密码/);
      else await screen.findByText("当前账户没有系统健康读取权限。");
      expect(signal.aborted).toBe(true);
      const old = health();
      old.dependencies[0].name = "previous-actor-private-value";
      await act(async () => release(await response(old)));
      expect(
        screen.queryByText("previous-actor-private-value"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("table", { name: "实际依赖检查" }),
      ).not.toBeInTheDocument();
      expect(calls("/storage")).toHaveLength(0);
      expect(calls("/health")).toHaveLength(1);
      expectNoProofOrWrite();
    },
  );

  it.each(["health", "storage"])(
    "rechecks the session when the restored %s read returns 401",
    async (tab) => {
      window.history.replaceState({}, "", `#system/${tab}`);
      const changed = vi.fn();
      override = (url) =>
        url.split("?")[0] === `/api/system/${tab}`
          ? response({ error: "unauthenticated" }, 401)
          : undefined;
      render(<SystemWorkspace profile={profile} sessionChanged={changed} />);
      await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
      expect(calls(`/${tab}`)).toHaveLength(1);
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      expect(calls("/info")).toHaveLength(0);
      expectNoProofOrWrite();
    },
  );
});

describe("system health contract", () => {
  it.each([
    { status: { LoadAverage: undefined } },
    { status: { LoadAverage: { one: 1, five: 2 } } },
    { status: { LoadAverage: { one: -1, five: 2, fifteen: 3 } } },
    { version: { modified: "false" } },
    { version: { modified: undefined } },
    { version: { engineVersionTimestamp: undefined } },
    { version: { engineVersionTimestamp: Number.MAX_SAFE_INTEGER + 1 } },
    { version: { majorVersionTimestamp: 1.5 } },
  ])("rejects malformed system info fields: %j", async (patch) => {
    const full = info();
    const value = {
      ...full,
      status: { ...full.status, ...patch.status },
      version: { ...full.version, ...patch.version },
    };
    override = (url) => url === "/api/system/info" ? response(value) : undefined;
    await expect(
      systemAPI.info(new AbortController().signal),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });
  it("preserves nullable and exact system info measurements and metadata", async () => {
    const full = info();
    const unavailable = {
      ...full,
      status: { ...full.status, LoadAverage: null },
      current: { ...full.current, snapshot: { ...full.current.snapshot!, load: { ...meta, availability: "unavailable", values: null } } },
    };
    const measured = {
      ...full,
      status: { ...full.status, LoadAverage: { one: 0, five: 0.25, fifteen: 101 } },
      current: { ...full.current, snapshot: { ...full.current.snapshot!, load: { ...meta, values: { one: 0, five: 0.25, fifteen: 101 } } } },
      version: {
        ...full.version,
        engineVersionTimestamp: 0,
        majorVersionTimestamp: -1,
        modified: false,
      },
    };
    const signal = new AbortController().signal;
    for (const value of [unavailable, measured]) {
      override = (url) => url === "/api/system/info" ? response(value) : undefined;
      await expect(systemAPI.info(signal)).resolves.toEqual(value);
    }
  });

  it("preserves distinct observations recorded within the same Unix second", async () => {
    const query: HistoryInput = {
      instance: "local-api",
      graphType: "cpu_basic",
      startTime: seconds - 900,
      endTime: seconds,
    };
    const raw = history(
      new URLSearchParams({
        graphType: "cpu_basic",
        startTime: String(query.startTime),
      }),
    );
    raw.info[0].data.timestamp = [seconds - 15, seconds - 15];
    raw.gaps[0].endTime = seconds - 15;
    override = (url) =>
      url.includes("/resources/history") ? response(raw) : undefined;
    const result = await systemAPI.history(query, new AbortController().signal);
    expect(result.info[0].data.value).toEqual(["4.125", "5.375"]);
  });

  it("validates empty history as null statistics, and rejects malformed strings and mismatched times", async () => {
    const query: HistoryInput = {
      instance: "local-api",
      graphType: "cpu_basic",
      startTime: seconds - 900,
      endTime: seconds,
    };
    const raw = history(
      new URLSearchParams({
        graphType: "cpu_basic",
        startTime: String(query.startTime),
      }),
    );
    raw.info[0].data.value = ["NaN", "5"];
    override = (url) =>
      url.includes("/resources/history") ? response(raw) : undefined;
    await expect(
      systemAPI.history(query, new AbortController().signal),
    ).rejects.toMatchObject({ code: "invalid_response" });
    const empty = {
      ...raw,
      gaps: [{ startTime: query.startTime, endTime: query.endTime }],
      info: [
        {
          mode: "cpu_basic",
          data: {
            timestamp: [],
            value: [],
            dataStatistics: { max: null, min: null, avg: null, current: null },
          },
        },
      ],
    };
    override = (url) =>
      url.includes("/resources/history") ? response(empty) : undefined;
    expect(
      (await systemAPI.history(query, new AbortController().signal)).info[0]
        .data.dataStatistics.current,
    ).toBeNull();
    override = (url) =>
      url.includes("/resources/history")
        ? response({
            ...empty,
            info: [
              {
                mode: "cpu_basic",
                data: {
                  timestamp: [],
                  value: [],
                  dataStatistics: { max: 0, min: 0, avg: 0, current: 0 },
                },
              },
            ],
          })
        : undefined;
    await expect(
      systemAPI.history(query, new AbortController().signal),
    ).rejects.toBeInstanceOf(ApiError);
  });
  it("sends only registered target, alarm type, CAS revision and fresh proof, with cookie/CSRF/no-store", async () => {
    await systemAPI.settings(
      {
        instance: "local-api",
        storageId: "runtime-root",
        setType: "alarm",
        percent: 90,
        expectedRevision: 0,
      },
      { actorPassword: "Synthetic Password 123", totpCode: "123456" },
      profile.csrfToken,
      new AbortController().signal,
    );
    const [url, init] = calls("/storage/settings")[0];
    expect(url).toBe("/api/system/storage/settings");
    expect(init).toMatchObject({
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      headers: { "X-CSRF-Token": "system-csrf" },
    });
    expect(JSON.parse(init.body as string)).toEqual({
      instance: "local-api",
      storageId: "runtime-root",
      setType: "alarm",
      percent: 90,
      expectedRevision: 0,
      actorPassword: "Synthetic Password 123",
      totpCode: "123456",
    });
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.getItem("system-csrf")).toBeNull();
  });
  it("rejects false save confirmation and mismatching revision", async () => {
    override = (url) =>
      url.endsWith("/settings")
        ? response({
            result: 1,
            setting: {
              instance: "local-api",
              storageId: "runtime-root",
              alarmPercent: 89,
              revision: 8,
              updatedAt: now,
            },
          })
        : undefined;
    await expect(
      systemAPI.settings(
        {
          instance: "local-api",
          storageId: "runtime-root",
          setType: "alarm",
          percent: 89,
          expectedRevision: 0,
        },
        { actorPassword: "Synthetic Password 123", totpCode: "123456" },
        "csrf",
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "invalid_response" });
  });
});
describe("system health interface", () => {
  it("does not invent disk history targets when trusted storage registration is empty", async () => {
    override = (url) =>
      url.split("?")[0] === "/api/system/storage"
        ? response({ ...storage(), storage: [], total: 0 })
        : undefined;
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /实际样本/ });
    fill("历史指标", "disk_usage");
    await screen.findByText(
      "没有可读取的已登记存储目标，无法查询文件系统历史。",
    );
    expect(screen.getByLabelText("已登记存储目标")).toBeDisabled();
    expect(
      calls("/resources/history").some(([url]) => url.includes("disk_usage")),
    ).toBe(false);
  });

  it("renders actual scopes, nullable metadata, timestamps and no fabricated license/engine", async () => {
    await start();
    expect(screen.getByText("synthetic-runtime")).toBeVisible();
    expect(screen.getByText(/不等同于容器配额/)).toBeVisible();
    expect(screen.getByText("4.00%")).toBeVisible();
    expect(screen.getAllByText("未提供").length).toBeGreaterThan(1);
    expect(
      within(screen.getByText("license").closest("div")!).getByText(
        "unsupported",
      ),
    ).toBeVisible();
    expect(
      within(screen.getByText("cleanup").closest("div")!).getByText(
        "unsupported",
      ),
    ).toBeVisible();
    expect(
      fetcher.mock.calls.find(([u]) => u === "/api/access/check")?.[1].body,
    ).toBe(JSON.stringify({ paths: systemOperations }));
  });
  it("does not query health when the menu or operation gate denies it", async () => {
    override = (url) =>
      url === "/api/access/menu"
        ? response({
            menu: metadata().map((p) => ({
              ...p,
              auth: { readable: p.mark !== "system", writeable: false },
            })),
          })
        : undefined;
    render(<SystemWorkspace profile={profile} sessionChanged={vi.fn()} />);
    await screen.findByText("当前账户没有系统健康读取权限。");
    expect(calls("/info")).toHaveLength(0);
  });
  it("shows unavailable CPU without zero and labels stale measurements", async () => {
    const value = info();
    value.current.stale = true;
    value.current.availability = "unavailable";
    value.current.reason = "stale_sample";
    value.status = { ...unknownSummary };
    value.current.snapshot!.cpu = {
      ...meta,
      percent: null,
      availability: "warming_up",
      reason: "insufficient_samples",
    };
    override = (url) =>
      url === "/api/system/info" ? response(value) : undefined;
    await start();
    expect(screen.getByText(/数据已过期/)).toBeVisible();
    expect(screen.queryByText("0.00%")).not.toBeInTheDocument();
    expect(screen.getByText(/insufficient_samples/)).toBeVisible();
  });
  it("preserves byte strings beyond JS safe integers and readonly settings", async () => {
    override = (url, init) =>
      url === "/api/access/check"
        ? response({
            results: JSON.parse(init.body as string).paths.map(
              (p: string) => p !== "POST /api/system/storage/settings",
            ),
          })
        : undefined;
    await start();
    click("存储管理");
    const table = await screen.findByRole("table", {
      name: "实际文件系统存储",
    });
    expect(within(table).getByText("9,007,199,254,740,993 B")).toBeVisible();
    expect(within(table).getByText("只读")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "调整阈值 runtime-root" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/不代表 PostgreSQL 数据盘/)).toBeVisible();
  });
  it("distinguishes registered storage before its first sample from sampled capacity", async () => {
    const unsampled: StorageItem = {
      ...disk, source: "statfs", reason: "no_samples",
      observedAt: "0001-01-01T00:00:00Z", fs: "", availability: "unavailable",
      percent: null, totalBytes: null, usedBytes: null, freeBytes: null,
      reservedBytes: null, alarmExceeded: null,
    };
    let pending = true;
    override = (url) =>
      url.startsWith("/api/system/storage?") && pending
        ? response({
            ...storage(unsampled),
            availability: "unavailable", observedAt: null, reason: "no_samples",
          })
        : undefined;
    await start();
    click("存储管理");
    const row = await screen.findByRole("row", { name: /runtime-root/ });
    expect(within(row).getByText(/尚未采样/)).toBeVisible();
    expect(within(row).queryByText(/0001-01-01/)).not.toBeInTheDocument();
    expect(within(row).getByText(/85%/)).toBeVisible();
    pending = false;
    click("系统信息");
    click("存储管理");
    const sampled = await screen.findByRole("row", { name: /runtime-root/ });
    expect(within(sampled).getByText(/2026-10-07T08:00:00/)).toBeVisible();
    expect(within(sampled).queryByText(/尚未采样/)).not.toBeInTheDocument();
  });
  it("uses explicit history windows, real gaps, actual decimal values and stops stale query replies", async () => {
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    const q = new URL(calls("/resources/history")[0][0], "http://local")
      .searchParams;
    expect(Number(q.get("endTime")) - Number(q.get("startTime"))).toBe(900);
    let release!: (r: Response) => void;
    override = (url) =>
      url.includes("/resources/history") && url.includes("ram_basic")
        ? new Promise((r) => {
            release = r;
          })
        : undefined;
    fill("历史指标", "ram_basic");
    await waitFor(() => expect(release).toBeTypeOf("function"));
    fill("历史指标", "disk_usage");
    await screen.findByRole("heading", { name: "API 文件系统使用率历史" });
    await act(async () =>
      release(
        await response(
          history(
            new URLSearchParams({
              graphType: "ram_basic",
              startTime: String(seconds - 900),
            }),
          ),
        ),
      ),
    );
    expect(
      screen.queryByRole("heading", { name: "内存使用率历史" }),
    ).not.toBeInTheDocument();
    fill("历史时间范围", "86400");
    await waitFor(() =>
      expect(
        new URL(
          calls("/resources/history").at(-1)![0],
          "http://local",
        ).searchParams.get("startTime"),
      ).toBe(String(seconds - 86400)),
    );
    expect(screen.getByText(/灰色区域为缺测区间/)).toBeVisible();
  });
  it("isolates fixed UTC drafts, rereads identical windows and returns to server rolling time", async () => {
    const measured = current();
    override = (url) =>
      url.includes("/resources/current") ? response(measured) : undefined;
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    const first = calls("/resources/history").length;
    fill("历史时间范围", "fixed");
    fill("固定开始时间（UTC）", "2026-10-07T06:00:00Z");
    fill("固定结束时间（UTC）", now);
    expect(calls("/resources/history")).toHaveLength(first);
    expect(screen.getByText(/已应用：滚动时间窗/)).toBeVisible();
    click("应用固定时间窗");
    await waitFor(() =>
      expect(calls("/resources/history")).toHaveLength(first + 1),
    );
    await screen.findByRole("img", { name: /2 个实际样本/ });
    const fixedURL = calls("/resources/history").at(-1)![0];
    const query = new URL(fixedURL, "http://local").searchParams;
    expect(query.get("startTime")).toBe(String(seconds - 7200));
    expect(query.get("endTime")).toBe(String(seconds));
    expect(screen.getByText(/已应用：固定 UTC 时间窗/)).toBeVisible();
    fill("固定开始时间（UTC）", "");
    click("应用固定时间窗");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "请输入有效的 UTC 整秒",
    );
    expect(calls("/resources/history")).toHaveLength(first + 1);
    expect(screen.getByRole("img", { name: /2 个实际样本/ })).toBeVisible();
    measured.checkedAt = "2026-10-07T08:05:00Z";
    click("刷新资源与历史");
    await waitFor(() =>
      expect(calls("/resources/history")).toHaveLength(first + 2),
    );
    await screen.findByRole("img", { name: /2 个实际样本/ });
    expect(calls("/resources/history").at(-1)![0]).toBe(fixedURL);
    fill("固定开始时间（UTC）", "2026-10-07T06:00:00Z");
    click("应用固定时间窗");
    await waitFor(() =>
      expect(calls("/resources/history")).toHaveLength(first + 3),
    );
    await screen.findByRole("img", { name: /2 个实际样本/ });
    expect(calls("/resources/history").at(-1)![0]).toBe(fixedURL);
    fill("历史时间范围", "900");
    await waitFor(() =>
      expect(calls("/resources/history")).toHaveLength(first + 4),
    );
    expect(
      new URL(
        calls("/resources/history").at(-1)![0],
        "http://local",
      ).searchParams.get("endTime"),
    ).toBe(String(seconds + 300));
  });
  it.each([
    ["", now],
    ["2026-02-30T00:00:00Z", now],
    [now, now],
    [now, "2026-10-07T07:00:00Z"],
    ["1969-12-31T23:59:59Z", "1970-01-01T00:00:01Z"],
    ["2026-10-06T07:59:59Z", now],
    ["2026-10-07T07:00:00Z", "2026-10-07T08:00:01Z"],
  ])(
    "rejects draft %s to %s without replacing confirmed history",
    async (startTime, endTime) => {
      await start();
      click("资源与历史");
      const chart = await screen.findByRole("img", { name: /2 个实际样本/ });
      fill("历史时间范围", "fixed");
      fill("固定开始时间（UTC）", startTime);
      fill("固定结束时间（UTC）", endTime);
      click("应用固定时间窗");
      expect(screen.getByRole("alert")).toBeVisible();
      expect(calls("/resources/history")).toHaveLength(1);
      expect(chart).toBeVisible();
    },
  );
  it("keeps fixed times across polling and metric or registered storage changes", async () => {
    const measured = current();
    override = (url) =>
      url.includes("/resources/current") ? response(measured) : undefined;
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    fill("历史时间范围", "fixed");
    fill("固定开始时间（UTC）", "2026-10-07T06:00:00Z");
    fill("固定结束时间（UTC）", now);
    click("应用固定时间窗");
    await waitFor(() => expect(calls("/resources/history")).toHaveLength(2));
    await screen.findByRole("img", { name: /2 个实际样本/ });
    for (const graph of ["ram_basic", "container_ram", "disk_usage"]) {
      fill("历史指标", graph);
      await waitFor(() =>
        expect(
          new URL(
            calls("/resources/history").at(-1)![0],
            "http://local",
          ).searchParams.get("graphType"),
        ).toBe(graph),
      );
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "刷新资源与历史" }),
        ).toBeEnabled(),
      );
      const params = new URL(
        calls("/resources/history").at(-1)![0],
        "http://local",
      ).searchParams;
      expect(params.get("startTime")).toBe(String(seconds - 7200));
      expect(params.get("endTime")).toBe(String(seconds));
      expect(params.get("storageId")).toBe(
        graph === "disk_usage" ? "runtime-root" : null,
      );
    }
    await screen.findByRole("img", { name: /2 个实际样本/ });
    vi.useFakeTimers();
    try {
      // Restart the poll with fake timers, then advance its normal 15 second cadence.
      click("刷新资源与历史");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      const count = calls("/resources/history").length;
      measured.checkedAt = "2026-10-07T09:00:00Z";
      await act(async () => {
        await vi.advanceTimersByTimeAsync(15000);
      });
      expect(calls("/resources/history")).toHaveLength(count + 1);
      const params = new URL(
        calls("/resources/history").at(-1)![0],
        "http://local",
      ).searchParams;
      expect(params.get("startTime")).toBe(String(seconds - 7200));
      expect(params.get("endTime")).toBe(String(seconds));
    } finally {
      vi.useRealTimers();
    }
  });
  it("can apply a valid fixed window after the first rolling history fails", async () => {
    override = (url) =>
      url.includes("/resources/history") &&
      new URL(url, "http://local").searchParams.get("startTime") ===
        String(seconds - 900)
        ? response({ error: "invalid_input" }, 400)
        : undefined;
    await start();
    click("资源与历史");
    await screen.findByRole("alert");
    fill("历史时间范围", "fixed");
    fill("固定开始时间（UTC）", "2026-10-07T06:00:00Z");
    fill("固定结束时间（UTC）", now);
    click("应用固定时间窗");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    expect(calls("/resources/history")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it.each([401, 403])(
    "does not restore a server clock from late current after storage %s",
    async (status) => {
      let release!: (value: Response) => void;
      override = (url) => {
        if (url.includes("/resources/current"))
          return new Promise((resolve) => {
            release = resolve;
          });
        if (url.split("?")[0] === "/api/system/storage")
          return response(
            { error: status === 401 ? "unauthenticated" : "forbidden" },
            status,
          );
        return undefined;
      };
      await start();
      click("资源与历史");
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "刷新资源与历史" }),
        ).toBeEnabled(),
      );
      await act(async () => release(await response(current())));
      fill("历史时间范围", "fixed");
      fill("固定开始时间（UTC）", "2026-10-07T06:00:00Z");
      fill("固定结束时间（UTC）", now);
      click("应用固定时间窗");
      expect(
        screen.getByText(/结束时间不得晚于最近服务器检查时间/),
      ).toBeVisible();
      expect(calls("/resources/history")).toHaveLength(0);
      expect(calls("/resources/current")).toHaveLength(1);
    },
  );
  it("does not let an aborted old current response advance the fixed submission clock", async () => {
    let release!: (value: Response) => void, oldSignal!: AbortSignal;
    await start();
    override = (url, init) =>
      url.includes("/resources/current")
        ? new Promise((resolve) => {
            release = resolve;
            oldSignal = init.signal as AbortSignal;
          })
        : undefined;
    click("资源与历史");
    await waitFor(() => expect(release).toBeTypeOf("function"));
    override = () => undefined;
    fill("历史时间范围", "3600");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    expect(oldSignal.aborted).toBe(true);
    const late = current();
    late.checkedAt = "2026-10-08T08:00:00Z";
    await act(async () => release(await response(late)));
    const count = calls("/resources/history").length;
    fill("历史时间范围", "fixed");
    fill("固定开始时间（UTC）", now);
    fill("固定结束时间（UTC）", "2026-10-07T08:00:01Z");
    click("应用固定时间窗");
    expect(
      screen.getByText(/结束时间不得晚于最近服务器检查时间/),
    ).toBeVisible();
    expect(calls("/resources/history")).toHaveLength(count);
  });
  it.each([400, 401, 403, 503])(
    "clears fixed history on server %s and permits explicit recovery",
    async (status) => {
      const changed = vi.fn();
      render(<SystemWorkspace profile={profile} sessionChanged={changed} />);
      await screen.findByRole("table", { name: "已登记节点" });
      click("资源与历史");
      await screen.findByRole("img", { name: /2 个实际样本/ });
      fill("历史时间范围", "fixed");
      fill("固定开始时间（UTC）", "2026-10-06T08:00:00Z");
      fill("固定结束时间（UTC）", now);
      click("应用固定时间窗");
      await waitFor(() => expect(calls("/resources/history")).toHaveLength(2));
      await screen.findByRole("img", { name: /2 个实际样本/ });
      const applied = calls("/resources/history").at(-1)![0];
      override = (url) =>
        url.includes("/resources/history")
          ? response(
              {
                error:
                  status === 401
                    ? "unauthenticated"
                    : status === 403
                      ? "forbidden"
                      : status === 503
                        ? "database_unavailable"
                        : "invalid_input",
              },
              status,
            )
          : undefined;
      click("刷新资源与历史");
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "刷新资源与历史" }),
        ).toBeEnabled(),
      );
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(
        screen.queryByRole("heading", { name: "CPU 使用率历史" }),
      ).not.toBeInTheDocument();
      expect(changed).toHaveBeenCalledTimes(status === 401 ? 1 : 0);
      if (status !== 401) expect(screen.getByRole("alert")).toBeVisible();
      override = () => undefined;
      click("刷新资源与历史");
      await screen.findByRole("img", { name: /2 个实际样本/ });
      expect(calls("/resources/history").at(-1)![0]).toBe(applied);
    },
  );
  it("ignores delayed fixed history after switching query and after leaving the panel", async () => {
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    fill("历史时间范围", "fixed");
    fill("固定开始时间（UTC）", "2026-10-07T06:00:00Z");
    fill("固定结束时间（UTC）", now);
    let release!: (value: Response) => void, pendingSignal!: AbortSignal;
    override = (url, init) =>
      url.includes("/resources/history")
        ? new Promise((resolve) => {
            release = resolve;
            pendingSignal = init.signal as AbortSignal;
          })
        : undefined;
    click("应用固定时间窗");
    await waitFor(() => expect(release).toBeTypeOf("function"));
    const oldReply = release,
      oldSignal = pendingSignal;
    override = () => undefined;
    fill("历史时间范围", "3600");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    expect(oldSignal.aborted).toBe(true);
    await act(async () =>
      oldReply(
        await response(
          history(
            new URLSearchParams({
              graphType: "cpu_basic",
              startTime: String(seconds - 7200),
            }),
          ),
        ),
      ),
    );
    expect(screen.getByText(/已应用：滚动时间窗/)).toBeVisible();
    expect(screen.getByText(/范围（UTC）/)).toHaveTextContent(
      "2026-10-07T07:00:00.000Z",
    );
    fill("历史时间范围", "fixed");
    override = (url, init) =>
      url.includes("/resources/history")
        ? new Promise((resolve) => {
            release = resolve;
            pendingSignal = init.signal as AbortSignal;
          })
        : undefined;
    click("应用固定时间窗");
    await waitFor(() => expect(release).not.toBe(oldReply));
    click("系统信息");
    await screen.findByRole("table", { name: "已登记节点" });
    expect(pendingSignal.aborted).toBe(true);
    await act(async () =>
      release(
        await response(
          history(
            new URLSearchParams({
              graphType: "cpu_basic",
              startTime: String(seconds - 7200),
            }),
          ),
        ),
      ),
    );
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    override = () => undefined;
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    expect(screen.getByLabelText("历史时间范围")).toHaveValue("900");
    expect(
      screen.queryByLabelText("固定开始时间（UTC）"),
    ).not.toBeInTheDocument();
  });
  it("keeps fixed bounds when registered disks change and suppresses history without a registered target", async () => {
    let items = [disk, { ...disk, id: "registered-test", mount: "/test" }];
    override = (url) =>
      url.split("?")[0] === "/api/system/storage"
        ? response({ ...storage(), storage: items, total: items.length })
        : undefined;
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    fill("历史时间范围", "fixed");
    fill("固定开始时间（UTC）", "2026-10-07T06:00:00Z");
    fill("固定结束时间（UTC）", now);
    click("应用固定时间窗");
    await waitFor(() => expect(calls("/resources/history")).toHaveLength(2));
    await screen.findByRole("img", { name: /2 个实际样本/ });
    fill("历史指标", "disk_usage");
    await screen.findByRole("heading", { name: "API 文件系统使用率历史" });
    fill("已登记存储目标", "registered-test");
    await waitFor(() =>
      expect(
        new URL(
          calls("/resources/history").at(-1)![0],
          "http://local",
        ).searchParams.get("storageId"),
      ).toBe("registered-test"),
    );
    await screen.findByRole("img", { name: /2 个实际样本/ });
    const query = new URL(
      calls("/resources/history").at(-1)![0],
      "http://local",
    ).searchParams;
    expect(query.get("startTime")).toBe(String(seconds - 7200));
    expect(query.get("endTime")).toBe(String(seconds));
    const count = calls("/resources/history").length;
    items = [];
    click("刷新资源与历史");
    await screen.findByText(
      "没有可读取的已登记存储目标，无法查询文件系统历史。",
    );
    expect(calls("/resources/history")).toHaveLength(count);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
  it("renders an empty fixed window without substituting current observations", async () => {
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    override = (url) => {
      if (!url.includes("/resources/history")) return undefined;
      const q = new URL(url, "http://local").searchParams;
      const result = history(q);
      result.info[0].data.timestamp = [];
      result.info[0].data.value = [];
      return response({
        ...result,
        info: [
          {
            mode: "cpu_basic",
            data: {
              timestamp: [],
              value: [],
              dataStatistics: {
                max: null,
                min: null,
                avg: null,
                current: null,
              },
            },
          },
        ],
        gaps: [
          {
            startTime: Number(q.get("startTime")),
            endTime: Number(q.get("endTime")),
          },
        ],
        availableSince: now,
      });
    };
    fill("历史时间范围", "fixed");
    fill("固定开始时间（UTC）", "1970-01-01T00:00:00Z");
    fill("固定结束时间（UTC）", "1970-01-01T00:00:01Z");
    click("应用固定时间窗");
    await screen.findByText("此范围没有真实历史样本，统计值不可用。");
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getAllByText("不可用")).toHaveLength(4);
    expect(screen.getByText(/已应用：固定 UTC 时间窗/)).toBeVisible();
    expect(screen.getByText(/范围（UTC）/)).toHaveTextContent(
      "1970-01-01T00:00:00.000Z 至 1970-01-01T00:00:01.000Z",
    );
    expect(
      screen.getByRole("heading", { name: "CPU 使用率历史" }),
    ).toBeVisible();
  });
  it("renders empty history with unavailable statistics", async () => {
    override = (url) =>
      url.includes("/resources/history")
        ? response({
            instance: "local-api",
            graphType: "cpu_basic",
            info: [
              {
                mode: "cpu_basic",
                data: {
                  timestamp: [],
                  value: [],
                  dataStatistics: {
                    max: null,
                    min: null,
                    avg: null,
                    current: null,
                  },
                },
              },
            ],
            gaps: [{
              startTime: Number(new URL(url, "http://local").searchParams.get("startTime")),
              endTime: Number(new URL(url, "http://local").searchParams.get("endTime")),
            }],
            availableSince: null,
            sampleIntervalSeconds: 15,
          })
        : undefined;
    await start();
    click("资源与历史");
    await screen.findByText(/此范围没有真实历史样本/);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getAllByText("不可用")).toHaveLength(4);
  });
  it.each(["刷新资源与历史", "资源与历史"])(
    "keeps a current CPU sample out of history until %s reads a window containing it",
    async (reload) => {
      const measured = current();
      measured.checkedAt = "2026-10-07T08:00:00.900Z";
      override = (url) => {
        const [path, query] = url.split("?");
        if (path === "/api/system/resources/current") return response(measured);
        if (path !== "/api/system/resources/history") return undefined;
        const params = new URLSearchParams(query),
          endTime = Number(params.get("endTime")),
          included = seconds < endTime;
        return response({
          instance: "local-api",
          graphType: "cpu_basic",
          info: [
            {
              mode: "cpu_basic",
              data: {
                timestamp: included ? [seconds] : [],
                value: included ? ["4"] : [],
                dataStatistics: {
                  max: included ? 4 : null,
                  min: included ? 4 : null,
                  avg: included ? 4 : null,
                  current: included ? 4 : null,
                },
              },
            },
          ],
          gaps: [
            {
              startTime: Number(params.get("startTime")),
              endTime: included ? seconds : endTime,
            },
          ],
          availableSince: now,
          sampleIntervalSeconds: 15,
        });
      };
      await start();
      click("资源与历史");
      await screen.findByText(/此范围没有真实历史样本/);
      expect(
        screen.getByRole("heading", { name: "CPU 使用率历史" }),
      ).toBeVisible();
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(
        new URL(
          calls("/resources/history")[0][0],
          "http://local",
        ).searchParams.get("endTime"),
      ).toBe(String(seconds));
      expect(screen.getAllByText("不可用")).toHaveLength(4);

      // Only the server's check time advances; no new sample is manufactured.
      measured.checkedAt = "2026-10-07T08:00:01Z";
      click(reload);
      const chart = await screen.findByRole("img", { name: /1 个实际样本/ });
      expect(chart.querySelectorAll("circle")).toHaveLength(1);
      expect(chart).toHaveTextContent(`${new Date(now).toISOString()}：4%`);
      expect(calls("/resources/current")).toHaveLength(2);
      expect(
        new URL(
          calls("/resources/history").at(-1)![0],
          "http://local",
        ).searchParams.get("endTime"),
      ).toBe(String(seconds + 1));
      expect(
        screen.queryByText(/此范围没有真实历史样本/),
      ).not.toBeInTheDocument();
    },
  );
  it("locks repeated writes, clears proof immediately, and reloads after server confirmation", async () => {
    let release!: (r: Response) => void;
    override = (url) =>
      url.endsWith("/settings")
        ? new Promise((r) => {
            release = r;
          })
        : undefined;
    await edit();
    fill("存储告警阈值（%）", "89");
    proof();
    const form = screen
      .getByRole("button", { name: "保存告警阈值" })
      .closest("form")!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(calls("/storage/settings")).toHaveLength(1);
    expect(screen.getByLabelText("操作者当前密码")).toHaveValue("");
    expect(screen.getByLabelText("未使用的认证器验证码")).toHaveValue("");
    override = (url) =>
      url.split("?")[0] === "/api/system/storage"
        ? response(storage({ ...disk, alarmPercent: 89, revision: 1 }))
        : undefined;
    await act(async () =>
      release(
        await response({
          result: 1,
          setting: {
            instance: "local-api",
            storageId: "runtime-root",
            alarmPercent: 89,
            revision: 1,
            updatedAt: now,
          },
        }),
      ),
    );
    await screen.findByText(/已由服务器保存/);
    expect(screen.getByText("89%")).toBeVisible();
    expect(screen.getByText("版本 1")).toBeVisible();
  });
  it.each([
    ["revision_conflict", 409],
    ["network", 0],
    ["invalid_response", 200],
  ])(
    "requires explicit server reread after %s instead of retry",
    async (code, status) => {
      override = (url) =>
        url.endsWith("/settings")
          ? status === 0
            ? Promise.reject(new TypeError("offline"))
            : response(status === 200 ? {} : { error: code }, status)
          : undefined;
      await edit();
      proof();
      click("保存告警阈值");
      await screen.findByText(/本次结果或版本尚未确认/);
      expect(
        screen.getByRole("button", { name: "保存告警阈值" }),
      ).toBeDisabled();
      fireEvent.submit(
        screen.getByRole("button", { name: "保存告警阈值" }).closest("form")!,
      );
      expect(calls("/storage/settings")).toHaveLength(1);
      click("重新读取存储设置");
      await screen.findByRole("table", { name: "实际文件系统存储" });
      expect(calls("/storage")).toHaveLength(2);
      click("调整阈值 runtime-root");
      expect(screen.getByLabelText("操作者当前密码")).toHaveValue("");
    },
  );
  it("validates integer boundaries before sending and preserves same editor", async () => {
    await edit();
    proof();
    for (const n of ["84", "91", "85.5", ""]) {
      fill("存储告警阈值（%）", n);
      fireEvent.submit(
        screen.getByRole("button", { name: "保存告警阈值" }).closest("form")!,
      );
    }
    expect(calls("/storage/settings")).toHaveLength(0);
    expect(screen.getByRole("alert")).toHaveTextContent("85–90");
  });
  it.each([
    [1, "返回最后一页存储", /超出已登记存储目标范围/],
    [0, "返回第一页存储", /当前没有已登记存储目标/],
  ] as const)("recovers a storage page after the registered list shrinks to %s", async (remaining, action, message) => {
    let total = 21;
    override = (url) => {
      if (!url.startsWith("/api/system/storage?")) return undefined;
      const params = new URL(url, "https://example.invalid").searchParams;
      const page = Number(params.get("page")), pageSize = Number(params.get("pageSize"));
      const offset = (page - 1) * pageSize;
      const rows = Array.from({ length: Math.max(0, Math.min(pageSize, total - offset)) }, (_, i) => ({
        ...disk, id: `disk-${offset + i + 1}`, mount: `/synthetic/disk-${offset + i + 1}`,
      }));
      return response({ ...storage(), page, pageSize, total, storage: rows });
    };
    await start();
    click("存储管理");
    await screen.findByRole("rowheader", { name: "disk-1" });
    click("下一页存储");
    await screen.findByRole("rowheader", { name: "disk-21" });
    total = remaining;
    click("刷新存储状态");
    expect(await screen.findByText(message)).toBeVisible();
    click(action);
    await screen.findByText(`共 ${remaining} 条 · 第 1 页`);
    const params = new URL(calls("/storage").at(-1)![0], "https://example.invalid").searchParams;
    expect(params.get("page")).toBe("1");
    expect(params.get("pageSize")).toBe("20");
    expect(calls("/storage/settings")).toHaveLength(0);
  });
  it("discards late mutation after cancel and refetches instead of reopening", async () => {
    let release!: (r: Response) => void;
    override = (url) =>
      url.endsWith("/settings")
        ? new Promise((r) => {
            release = r;
          })
        : undefined;
    await edit();
    proof();
    click("保存告警阈值");
    click("取消");
    await screen.findByRole("table", { name: "实际文件系统存储" });
    await act(async () =>
      release(
        await response({
          result: 1,
          setting: {
            instance: "local-api",
            storageId: "runtime-root",
            alarmPercent: 85,
            revision: 1,
            updatedAt: now,
          },
        }),
      ),
    );
    expect(screen.queryByText(/已由服务器保存/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("操作者当前密码")).not.toBeInTheDocument();
    expect(
      (calls("/storage/settings")[0][1].signal as AbortSignal).aborted,
    ).toBe(true);
  });
  it.each([503, 403])(
    "clears prior health values on refresh failure %s",
    async (status) => {
      await start();
      click("平台依赖健康");
      await screen.findByRole("table", { name: "实际依赖检查" });
      expect(screen.getByText("未配置")).toBeVisible();
      expect(screen.getByText(/尚无 Worker 实际循环活动/)).toBeVisible();
      override = (url) =>
        url === "/api/system/health"
          ? response(
              { error: status === 503 ? "database_unavailable" : "forbidden" },
              status,
            )
          : undefined;
      click("刷新平台依赖健康");
      await screen.findByRole("alert");
      expect(
        screen.queryByRole("table", { name: "实际依赖检查" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("PostgreSQL")).not.toBeInTheDocument();
    },
  );
  it("navigation and Back/Forward clear pending proof and discard late responses", async () => {
    render(<App />);
    await screen.findByRole("heading", { name: "账户概览" });
    await revealNavigation("系统健康");
    click("系统健康");
    await screen.findByRole("table", { name: "已登记节点" });
    click("存储管理");
    await screen.findByRole("table", { name: "实际文件系统存储" });
    click("调整阈值 runtime-root");
    proof();
    let release!: (r: Response) => void;
    override = (url) =>
      url.endsWith("/settings")
        ? new Promise((r) => {
            release = r;
          })
        : undefined;
    click("保存告警阈值");
    const pendingSignal = calls("/storage/settings")[0][1]
      .signal as AbortSignal;
    act(() => window.history.back());
    await waitFor(() => expect(window.location.hash).toBe("#system/storage"));
    await screen.findByRole("table", { name: "实际文件系统存储" });
    expect(screen.getByRole("button", { name: "存储管理" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(pendingSignal.aborted).toBe(true);
    expect(screen.queryByLabelText("操作者当前密码")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("未使用的认证器验证码"),
    ).not.toBeInTheDocument();
    await act(async () =>
      release(
        await response({
          result: 1,
          setting: {
            instance: "local-api",
            storageId: "runtime-root",
            alarmPercent: 85,
            revision: 1,
            updatedAt: now,
          },
        }),
      ),
    );
    expect(screen.queryByLabelText("操作者当前密码")).not.toBeInTheDocument();
    expect(screen.queryByText(/已由服务器保存/)).not.toBeInTheDocument();
    act(() => window.history.forward());
    await waitFor(() =>
      expect(window.location.hash).toBe(
        "#system/storage/settings/runtime-root",
      ),
    );
    await screen.findByRole("table", { name: "已登记节点" });
    expect(screen.getByRole("button", { name: "系统信息" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(screen.queryByLabelText("操作者当前密码")).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("未使用的认证器验证码"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/已由服务器保存/)).not.toBeInTheDocument();
    expect(calls("/storage/settings")).toHaveLength(1);
  });
  it("returns to session check for 401 without retaining content", async () => {
    const changed = vi.fn();
    override = (url) =>
      url === "/api/system/info"
        ? response({ error: "unauthenticated" }, 401)
        : undefined;
    render(<SystemWorkspace profile={profile} sessionChanged={changed} />);
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("synthetic-runtime")).not.toBeInTheDocument();
  });
  it("preserves server system grant when another permission changes", () => {
    const onChange = vi.fn();
    render(
      <PermissionEditor
        metadata={metadata()}
        value={marks.map((mark) => ({
          mark,
          auth: { readable: mark === "system", writeable: false },
        }))}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByLabelText("用户管理：读取"));
    expect(onChange.mock.calls[0][0]).toContainEqual({
      mark: "system",
      auth: { readable: true, writeable: false },
    });
    expect(screen.getByLabelText("系统健康：写入")).toBeEnabled();
  });
});

describe("system SOC diagnostic workspace", () => {
  async function openHealth() {
    await start();
    click("平台依赖健康");
    return screen.findByRole("region", { name: "依赖诊断工作台" });
  }
  function workerHealth() {
    const raw = health();
    raw.result = "degraded";
    raw.worker.reason = "stale_or_incomplete_worker_activity";
    return {
      ...raw,
      worker: {
        ...raw.worker,
        cycles: [{
          workerId: "synthetic-worker", cycle: "queue", status: "success",
          evidence: "completed_cycle", availability: "available",
          lastActivityAt: now, lastSuccessAt: now,
        }],
      },
      dependencies: [...raw.dependencies, {
        id: "worker",
        name: "ADTR worker",
        type: "service",
        status: "unhealthy",
        reason: "stale_or_incomplete_worker_activity",
        source: "worker_cycle_activity",
        scope: "configured_dependency",
        checkedAt: now,
        observedAt: now,
      }],
    };
  }
  it("separates actionable anomalies from configured successes and unconfigured capabilities", async () => {
    override = (url) =>
      url === "/api/system/health" ? response(workerHealth()) : undefined;
    const dashboard = await openHealth();
    const cards = dashboard.querySelectorAll(".system-findings > li");
    expect(cards).toHaveLength(1);
    expect(cards[0]).toHaveTextContent("ADTR worker");
    expect(cards[0]).toHaveTextContent("Worker 活动已过期或必需循环不完整");
    expect(cards[0]).toHaveTextContent("处理建议：");
    expect(cards[0]).toHaveTextContent("核对下方各循环的最近活动与成功时间");
    expect(cards[0]).toHaveTextContent("worker_cycle_activity");
    expect(cards[0]).toHaveTextContent(new Date(now).toISOString());
    expect(cards[0]).not.toHaveTextContent("Cache");
    const unconfigured = within(dashboard)
      .getByText("未配置能力（1）")
      .closest("details")!;
    fireEvent.click(within(dashboard).getByText("未配置能力（1）"));
    expect(unconfigured).toHaveTextContent("Cache · 未配置");
    expect(unconfigured).toHaveTextContent("没有可用检查证据");
  });
  it("filters dependency rows without altering server status or making a new request", async () => {
    override = (url) =>
      url === "/api/system/health" ? response(workerHealth()) : undefined;
    await openHealth();
    const table = screen.getByRole("table", { name: "实际依赖检查" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    fireEvent.click(screen.getByLabelText("只看异常或未知依赖"));
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(table).toHaveTextContent("ADTR worker");
    expect(table).not.toHaveTextContent("Cache");
    expect(calls("/health")).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("只看异常或未知依赖"));
    expect(within(table).getAllByRole("row")).toHaveLength(4);
  });
  it.each(["wrong-result", "repeated-id", "empty-id"] as const)(
    "rejects %s in a filtered dependency response",
    async (defect) => {
      const raw = health();
      const port = raw.dependencies[0];
      raw.dependencies = [port];
      if (defect === "wrong-result") raw.result = "degraded";
      if (defect === "repeated-id") raw.dependencies.push({ ...port });
      if (defect === "empty-id") port.id = "";
      const url = "/api/system/services?type=port";
      override = (path) => (path === url ? response(raw) : undefined);
      await expect(
        systemAPI.services("port", new AbortController().signal),
      ).rejects.toMatchObject({ code: "invalid_response" });
      raw.result = "healthy";
      port.id = "postgresql";
      raw.dependencies = [port];
      await expect(
        systemAPI.services("port", new AbortController().signal),
      ).resolves.toEqual(raw);
    },
  );
  it("does not present contradictory dependency evidence as healthy", async () => {
    override = (url) =>
      url === "/api/system/health"
        ? response({ ...workerHealth(), result: "healthy" })
        : undefined;
    await start();
    click("平台依赖健康");
    const error = await screen.findByText(/服务器返回的系统健康数据无法确认/);
    expect(error).toHaveTextContent("请刷新");
    expect(error).not.toHaveTextContent("阈值");
    expect(screen.queryByRole("region", { name: "依赖诊断工作台" })).toBeNull();
  });
  it("explains a health read connection failure and recovers on refresh", async () => {
    await openHealth();
    override = (url) =>
      url === "/api/system/health"
        ? Promise.reject(new TypeError("synthetic connection error"))
        : undefined;
    click("刷新平台依赖健康");
    const error = await screen.findByText(/读取系统健康数据时连接中断/);
    expect(error).toHaveTextContent("检查连接后刷新");
    expect(error).not.toHaveTextContent("阈值");
    expect(screen.queryByRole("region", { name: "依赖诊断工作台" })).toBeNull();
    override = () => undefined;
    click("刷新平台依赖健康");
    await screen.findByRole("region", { name: "依赖诊断工作台" });
    expect(screen.queryByText(/读取系统健康数据时连接中断/)).toBeNull();
  });
  it("never calls an all-unconfigured filtered response healthy", async () => {
    const raw = health();
    raw.result = "healthy";
    raw.dependencies = raw.dependencies.filter(
      (d) => d.status === "not_configured",
    );
    override = (url) =>
      url === "/api/system/health" ? response(raw) : undefined;
    await openHealth();
    expect(
      screen.getByText(/当前检查范围没有已配置依赖，健康无法判定/),
    ).toBeVisible();
    expect(
      screen.getByText(/当前检查范围没有已配置依赖，健康无法判定/),
    ).toHaveClass("warning");
    fireEvent.click(screen.getByLabelText("只看异常或未知依赖"));
    expect(screen.getByText("筛选范围内没有异常或未知依赖。")).toBeVisible();
  });
  it("replaces stale anomaly evidence only after a confirmed recovery read", async () => {
    let raw = workerHealth();
    override = (url) =>
      url === "/api/system/health" ? response(raw) : undefined;
    const dashboard = await openHealth();
    expect(dashboard.querySelectorAll(".system-findings > li")).toHaveLength(1);
    raw = workerHealth();
    raw.result = "healthy";
    const worker = raw.dependencies.find((d) => d.id === "worker")!;
    worker.status = "healthy";
    worker.reason = "fresh_worker_cycles";
    click("刷新平台依赖健康");
    await waitFor(() =>
      expect(
        screen
          .getByRole("region", { name: "依赖诊断工作台" })
          .querySelectorAll(".system-findings > li"),
      ).toHaveLength(0),
    );
    expect(screen.getByText(/当前返回的依赖中没有异常或未知项/)).toBeVisible();
    expect(calls("/health")).toHaveLength(2);
  });
  it.each([403, 503])(
    "clears anomaly evidence on HTTP %s and recovers via an explicit fresh read",
    async (status) => {
      override = (url) =>
        url === "/api/system/health" ? response(workerHealth()) : undefined;
      await openHealth();
      override = (url) =>
        url === "/api/system/health"
          ? response(
              { error: status === 403 ? "forbidden" : "database_unavailable" },
              status,
            )
          : undefined;
      click("刷新平台依赖健康");
      await screen.findByRole("alert");
      expect(
        screen.queryByRole("region", { name: "依赖诊断工作台" }),
      ).not.toBeInTheDocument();
      override = (url) =>
        url === "/api/system/health" ? response(workerHealth()) : undefined;
      click("刷新平台依赖健康");
      expect(
        await screen.findByRole("region", { name: "依赖诊断工作台" }),
      ).toHaveTextContent("ADTR worker");
    },
  );
  it("keeps unknown evidence codes visible without inventing a root cause", async () => {
    const raw = workerHealth();
    raw.dependencies[2].id = "other";
    raw.dependencies[2].reason = "new_backend_reason";
    override = (url) =>
      url === "/api/system/health" ? response(raw) : undefined;
    const dashboard = await openHealth();
    expect(dashboard).toHaveTextContent(
      "服务器原因：new_backend_reason；具体根因需结合对应服务日志核查",
    );
    expect(dashboard).toHaveTextContent("当前接口没有提供更具体的修复证据");
  });
  it("distinguishes a gap before retained observations from an unexplained later gap", async () => {
    override = (url) => {
      if (!url.startsWith("/api/system/resources/history?")) return undefined;
      const raw = history(new URLSearchParams(url.split("?")[1]));
      raw.info[0].data.timestamp[1] = seconds - 25;
      raw.gaps.push({ startTime: seconds - 10, endTime: seconds });
      return response(raw);
    };
    await start();
    click("资源与历史");
    const summary = await screen.findByText("查看 2 个实际缺测区间");
    fireEvent.click(summary);
    expect(screen.getByText(/早于此指标最早可用记录/)).toBeVisible();
    expect(screen.getByText(/历史接口未提供根因/)).toBeVisible();
    expect(screen.getByText(/历史接口未提供根因/)).toHaveTextContent(
      "数据库写入记录定位",
    );
  });
  it.each(["current", "storage", "worker", "cycle"])(
    "rejects malformed optional %s reasons before rendering",
    async (target) => {
      override = (url) => {
        if (
          target === "current" &&
          url.startsWith("/api/system/resources/current")
        )
          return response({ ...current(), reason: { unsafe: true } });
        if (target === "storage" && url.startsWith("/api/system/storage?"))
          return response({ ...storage(), reason: 123 });
        if (
          (target === "worker" || target === "cycle") &&
          url === "/api/system/health"
        ) {
          const raw = health();
          return response({
            ...raw,
            worker:
              target === "worker"
                ? { ...raw.worker, reason: [] }
                : {
                    ...raw.worker,
                    cycles: [
                      {
                        workerId: "synthetic",
                        cycle: "queue",
                        status: "success",
                        evidence: "completed_cycle",
                        availability: "available",
                        lastActivityAt: now,
                        lastSuccessAt: now,
                        reason: {},
                      },
                    ],
                  },
          });
        }
        return undefined;
      };
      const signal = new AbortController().signal;
      await expect(
        target === "current"
          ? systemAPI.current(signal)
          : target === "storage"
            ? systemAPI.storage(1, 20, signal)
            : systemAPI.health(signal),
      ).rejects.toMatchObject({ code: "invalid_response" });
    },
  );
});

describe("system observation explanations", () => {
  it.each(["__proto__", "constructor", "toString"])(
    "treats prototype key %s as an unknown evidence code",
    (code) => {
      expect(observationReason(code)).toBe(
        `服务器原因：${code}；具体根因需结合对应服务日志核查。`,
      );
    },
  );
  it.each([
    ["no_samples", "尚无持久化采样"],
    ["stale_sample", "最近采样已超过有效期"],
    ["clock_skew", "观测时间晚于检查时间"],
    ["no_worker_activity", "尚未观察到 Worker 活动"],
    ["stale_worker_activity", "Worker 最近活动已超过有效期"],
    ["stale_or_incomplete_worker_activity", "必需循环不完整"],
    ["worker_cycle_failed", "Worker 循环报告失败"],
    ["partial_resource_observation", "部分资源指标缺少可用采样"],
    ["unavailable_resource_observation", "资源指标暂无可用观测"],
    ["unsupported_platform", "当前平台不支持"],
    ["not_configured", "尚无检查证据"],
    ["read_failed", "来源读取失败"],
    ["invalid_data", "格式无法验证"],
    ["clock_reset", "时钟未向前推进"],
    ["counter_reset", "计数器回退或计数字段数量变化"],
    ["zero_delta", "计数在采样区间没有增长"],
    ["first_observation", "CPU 需要两次计数"],
  ])("explains the verified meaning of %s", (code, explanation) => {
    expect(observationReason(code)).toContain(explanation);
    expect(observationReason(code)).toMatch(/请|核对|检查|配置/);
  });
});

describe("system table accessibility", () => {
  it("declares explicit column scopes for node, dependency and worker evidence headers", async () => {
    override = (url) =>
      url === "/api/system/health"
        ? response({
            ...health(),
            worker: {
              ...health().worker,
              cycles: [
                {
                  workerId: "synthetic-worker",
                  cycle: "queue",
                  status: "success",
                  evidence: "completed_cycle",
                  lastActivityAt: now,
                  lastSuccessAt: now,
                  availability: "available",
                },
              ],
            },
          })
        : undefined;
    await start();
    const assertColumns = (table: HTMLElement, count: number) => {
      const columns = within(table).getAllByRole("columnheader");
      expect(columns).toHaveLength(count);
      for (const header of columns)
        expect(header).toHaveAttribute("scope", "col");
      for (const header of within(table).getAllByRole("rowheader"))
        expect(header).toHaveAttribute("scope", "row");
    };
    assertColumns(screen.getByRole("table", { name: "已登记节点" }), 5);
    click("平台依赖健康");
    assertColumns(
      await screen.findByRole("table", { name: "实际依赖检查" }),
      6,
    );
    assertColumns(screen.getByRole("table", { name: "Worker 循环观测" }), 7);
  });
});

const containerMetric = (): ContainerMemoryMetric => ({
  observedAt: now,
  source: "cgroup_v2",
  scope: "runtime_cgroup",
  availability: "available",
  usageBytes: "1250",
  limitBytes: "1000",
  percent: 125,
  limitState: "finite",
  hierarchy: "visible",
});
describe("container memory contract and interface", () => {
  it("accepts finite, unlimited, unknown and legacy observations while preserving kernel memory", () => {
    const raw = current();
    expect(validCurrent(raw)).toBe(true);
    raw.snapshot!.containerMemory = containerMetric();
    expect(validCurrent(raw)).toBe(true);
    expect(raw.snapshot!.memory.percent).toBe(20);
    expect(
      validContainerMemory({
        ...containerMetric(),
        source: "cgroup_v1",
        usageBytes: "0",
        percent: 0,
      }),
    ).toBe(true);
    expect(
      validContainerMemory({
        ...containerMetric(),
        availability: "unavailable",
        reason: "unlimited",
        limitState: "unlimited",
        limitBytes: null,
        percent: null,
      }),
    ).toBe(true);
    for (const availability of ["unsupported", "unavailable"])
      expect(
        validContainerMemory({
          ...containerMetric(),
          availability,
          reason: "read_failed",
          limitState: "unknown",
          usageBytes: null,
          limitBytes: null,
          percent: null,
        }),
      ).toBe(true);
  });
  it.each([
    { percent: 0 },
    { reason: "unlimited" },
    { observedAt: "2026-10-06T08:00:00Z" },
    { percent: -1 },
    { percent: Infinity },
    { percent: NaN },
    { percent: null },
    { limitBytes: "0" },
    { usageBytes: "-1" },
    { usageBytes: "18446744073709551616" },
    { limitBytes: "1.5" },
    { limitBytes: 1000 },
    { scope: "kernel_visible" },
    { hierarchy: "effective" },
    { source: "linux_proc" },
    { source: "cgroup" },
    { observedAt: "invalid" },
    { availability: "unavailable" },
    { limitState: "unknown" },
    {
      limitState: "unlimited",
      availability: "unavailable",
      reason: "unlimited",
      percent: null,
    },
    {
      limitState: "unknown",
      availability: "unsupported",
      usageBytes: null,
      limitBytes: null,
      percent: null,
    },
  ])("rejects malformed or contradictory container data: %j", (patch) => {
    const raw = current();
    raw.snapshot!.containerMemory = {
      ...containerMetric(),
      ...patch,
    } as ContainerMemoryMetric;
    expect(validCurrent(raw)).toBe(false);
  });
  it("permits above-100 container history but keeps kernel graph validation bounded", () => {
    const query: HistoryInput = {
      instance: "local-api",
      graphType: "container_ram",
      startTime: seconds - 900,
      endTime: seconds,
    };
    const raw = history(
      new URLSearchParams({
        graphType: query.graphType,
        startTime: String(query.startTime),
      }),
    );
    raw.info[0].data.value = ["125", "130"];
    raw.info[0].data.dataStatistics = {
      max: 130,
      min: 125,
      avg: 127.5,
      current: 130,
    };
    expect(validHistory(raw, query)).toBe(true);
    raw.graphType = "ram_basic";
    raw.info[0].mode = "ram_basic";
    expect(validHistory(raw, { ...query, graphType: "ram_basic" })).toBe(false);
  });
  it("shows actual container usage and visible hierarchy without relabeling kernel RAM", async () => {
    const value = info();
    value.current.snapshot!.containerMemory = containerMetric();
    override = (url) =>
      url === "/api/system/info" ? response(value) : undefined;
    await start();
    const card = screen.getByRole("region", { name: "容器内存观测" });
    expect(within(card).getByText("125.00%")).toBeVisible();
    expect(within(card).getByText(/可见层级上限：1,000 B/)).toBeVisible();
    expect(within(card).getByText(/隐藏祖先约束与同组进程竞争/)).toBeVisible();
    expect(within(card).queryByText("健康")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "内存使用率" })).toBeVisible();
  });
  it.each(["legacy", "unlimited", "unknown", "stale"])(
    "keeps %s container state explicitly unconfirmed",
    async (state) => {
      const value = info();
      if (state !== "legacy")
        value.current.snapshot!.containerMemory = containerMetric();
      if (state === "unlimited")
        Object.assign(value.current.snapshot!.containerMemory!, {
          availability: "unavailable",
          reason: "unlimited",
          limitState: "unlimited",
          limitBytes: null,
          percent: null,
        });
      if (state === "unknown")
        Object.assign(value.current.snapshot!.containerMemory!, {
          availability: "unsupported",
          reason: "memory_controller_missing",
          limitState: "unknown",
          usageBytes: null,
          limitBytes: null,
          percent: null,
        });
      if (state === "stale") {
        value.current.stale = true;
        value.current.availability = "unavailable";
        value.current.reason = "stale_sample";
        value.status = { ...unknownSummary };
      }
      override = (url) =>
        url === "/api/system/info" ? response(value) : undefined;
      await start();
      const card = screen.getByRole("region", { name: "容器内存观测" });
      expect(card.querySelector('[data-state="unknown"]')).not.toBeNull();
      expect(card.querySelector('[data-state="healthy"]')).toBeNull();
      const expected = {
        legacy: /没有容器内存观测字段/,
        unlimited: /无法计算配额使用率/,
        unknown: /容器内存压力未知/,
        stale: /当前压力未知/,
      }[state]!;
      expect(within(card).getByText(expected)).toBeVisible();
    },
  );
  it("clears invalid container API output instead of showing healthy data", async () => {
    const value = info();
    value.current.snapshot!.containerMemory = {
      ...containerMetric(),
      percent: -1,
    };
    override = (url) =>
      url === "/api/system/info" ? response(value) : undefined;
    render(<SystemWorkspace profile={profile} sessionChanged={vi.fn()} />);
    await screen.findByText(/服务器返回的系统健康数据无法确认/);
    expect(
      screen.queryByRole("region", { name: "容器内存观测" }),
    ).not.toBeInTheDocument();
  });
  it("queries persisted container history and scales actual points above 100%", async () => {
    override = (url) => {
      if (!url.includes("/resources/history") || !url.includes("container_ram"))
        return undefined;
      const raw = history(new URLSearchParams(url.split("?")[1]));
      raw.info[0].data.value = ["125", "130"];
      raw.info[0].data.dataStatistics = {
        max: 130,
        min: 125,
        avg: 127.5,
        current: 130,
      };
      return response(raw);
    };
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    fill("历史指标", "container_ram");
    const graph = await screen.findByRole("img", {
      name: /容器内存使用率：2 个实际样本/,
    });
    expect(within(graph).getByText("130%")).toBeInTheDocument();
    for (const point of graph.querySelectorAll("circle"))
      expect(Number(point.getAttribute("cy"))).toBeGreaterThanOrEqual(15);
    expect(calls("/resources/history").at(-1)![0]).toContain(
      "graphType=container_ram",
    );
    expect(screen.getByText(/仅使用已持久化的有限上限观测/)).toBeVisible();
  });
});

describe("container memory health diagnostics", () => {
  it.each([
    ["unknown", "unlimited"],
    ["unhealthy", "visible_limit_reached"],
  ])("explains %s evidence and next steps", async (status, reason) => {
    const raw = health();
    raw.result = "degraded";
    raw.dependencies.push({
      id: "container-memory",
      name: "Runtime cgroup memory",
      type: "service",
      status,
      reason,
      source: "cgroup_v2",
      scope: "runtime_cgroup",
      checkedAt: now,
      observedAt: now,
    });
    override = (url) =>
      url === "/api/system/health" ? response(raw) : undefined;
    await start();
    click("平台依赖健康");
    const dashboard = await screen.findByRole("region", {
      name: "依赖诊断工作台",
    });
    const finding = within(dashboard)
      .getByText("Runtime cgroup memory")
      .closest("li")!;
    expect(finding).toHaveTextContent(observationReason(reason));
    expect(finding).toHaveTextContent("隐藏祖先仍可能施加额外约束");
    expect(finding.querySelector('[data-state="healthy"]')).toBeNull();
  });
});

describe("container observation trust and boundaries", () => {
  const query: HistoryInput = {
    instance: "local-api",
    graphType: "container_ram",
    startTime: seconds - 900,
    endTime: seconds,
  };
  const segmented = () => ({
    ...history(
      new URLSearchParams({
        graphType: query.graphType,
        startTime: String(query.startTime),
      }),
    ),
    segments: [
      {
        startTime: seconds - 30,
        source: "cgroup_v2",
        limitBytes: "1000",
        sourceID: "a".repeat(64),
      },
      { startTime: seconds - 15, source: "cgroup_v1", limitBytes: "2000" },
    ],
  });
  it.each([undefined, "a".repeat(64), "0123456789abcdef".repeat(4)])(
    "accepts legacy or valid source identity %s",
    (sourceID) => {
      expect(validContainerMemory({ ...containerMetric(), sourceID })).toBe(
        true,
      );
    },
  );
  it.each(["", "a".repeat(63), "a".repeat(65), "z".repeat(64), 123, null])(
    "rejects invalid source identity %s",
    (sourceID) => {
      expect(validContainerMemory({ ...containerMetric(), sourceID })).toBe(
        false,
      );
    },
  );
  it("validates real ordered boundaries including legacy identity absence", () => {
    expect(validHistory(segmented(), query)).toBe(true);
    const raw = segmented();
    raw.segments = [];
    expect(validHistory(raw, query)).toBe(false);
    const empty = {
      ...raw,
      gaps: [{ startTime: query.startTime, endTime: query.endTime }],
      info: [
        {
          mode: query.graphType,
          data: {
            timestamp: [],
            value: [],
            dataStatistics: { max: null, min: null, avg: null, current: null },
          },
        },
      ],
    };
    expect(validHistory(empty, query)).toBe(true);
  });
  it.each([
    { startTime: seconds - 29 },
    { startTime: seconds },
    { startTime: seconds - 901 },
    { source: "cgroup" },
    { source: "linux_proc" },
    { limitBytes: "0" },
    { limitBytes: "-1" },
    { limitBytes: "18446744073709551616" },
    { sourceID: "x".repeat(64) },
    { sourceID: "" },
  ])("rejects invalid boundary %j", (patch) => {
    const raw = segmented();
    Object.assign(raw.segments[0], patch);
    expect(validHistory(raw, query)).toBe(false);
  });
  it("rejects unordered, repeated, missing-first and excessive boundaries", () => {
    const raw = segmented();
    raw.segments.reverse();
    expect(validHistory(raw, query)).toBe(false);
    raw.segments = [segmented().segments[1]];
    expect(validHistory(raw, query)).toBe(false);
    raw.segments = [segmented().segments[0], segmented().segments[0]];
    expect(validHistory(raw, query)).toBe(false);
    raw.segments = [...segmented().segments, segmented().segments[1]];
    expect(validHistory(raw, query)).toBe(false);
  });
  it("preserves distinct boundary points recorded in the same Unix second", () => {
    const raw = segmented();
    raw.info[0].data.timestamp[1] = seconds - 30;
    raw.segments[1].startTime = seconds - 30;
    expect(validHistory(raw, query)).toBe(true);
  });
  it("keeps clock-skew samples unavailable even when stale is false", async () => {
    const value = info();
    value.current.snapshot!.containerMemory = containerMetric();
    value.current.availability = "unavailable";
    value.current.stale = false;
    value.current.reason = "clock_skew";
    value.status = { ...unknownSummary };
    override = (url) =>
      url === "/api/system/info" ? response(value) : undefined;
    await start();
    const card = screen.getByRole("region", { name: "容器内存观测" });
    expect(card.querySelector('[data-state="observed"]')).toBeNull();
    expect(within(card).getByText("不可用 · 观测未确认")).toBeVisible();
    expect(
      within(card).getByText(/当前容器内存观测不可用，压力未知/),
    ).toHaveTextContent("时钟证据不一致");
  });
  it("explains source and limit boundary segments separately from sampling gaps", async () => {
    override = (url) =>
      url.includes("/resources/history") && url.includes("container_ram")
        ? response(segmented())
        : undefined;
    await start();
    click("资源与历史");
    await screen.findByRole("img", { name: /2 个实际样本/ });
    fill("历史指标", "container_ram");
    await screen.findByRole("img", {
      name: /容器内存使用率：2 个实际样本，1 个缺测区间/,
    });
    expect(screen.getByText(/观测分段：2 段/)).toHaveTextContent(
      "段边界表示计量依据变化，与缺测区间分别展示",
    );
  });
  it("explains a zero limit without claiming malformed kernel data", () => {
    expect(observationReason("zero_limit")).toContain("内存上限为零");
    expect(observationReason("zero_limit")).toContain(
      "核对运行环境的内存限制配置",
    );
  });
  it("translates the actual missing-observation backend reason", () => {
    expect(observationReason("no_cgroup_observation")).toContain(
      "此记录没有容器内存观测",
    );
  });
});
