import { ApiError } from "./api";
import { accessMessages, type Proof } from "./access-api";

export const systemOperations = [
  "GET /api/system/info",
  "GET /api/system/nodes",
  "GET /api/system/resources/current",
  "GET /api/system/resources/history",
  "GET /api/system/storage",
  "GET /api/system/services",
  "GET /api/system/health",
  "POST /api/system/storage/settings",
] as const;
export type SystemOperation = (typeof systemOperations)[number];
export type Availability =
  | "available"
  | "unavailable"
  | "warming_up"
  | "unsupported";
export type GraphType =
  | "cpu_basic"
  | "ram_basic"
  | "container_ram"
  | "disk_usage";
export interface Metadata {
  observedAt: string;
  source: string;
  scope: string;
  availability: Availability;
  reason?: string;
}
export interface PercentMetric extends Metadata {
  percent: number | null;
  intervalStart?: string;
}
export interface MemoryMetric extends PercentMetric {
  totalBytes: string | null;
  usedBytes: string | null;
  availableBytes: string | null;
}
export interface ContainerMemoryMetric extends PercentMetric {
  source: "cgroup_v2" | "cgroup_v1" | "cgroup";
  scope: "runtime_cgroup";
  usageBytes: string | null;
  limitBytes: string | null;
  limitState: "finite" | "unlimited" | "unknown";
  hierarchy: "visible";
  sourceID?: string;
}
export interface StorageMetric extends PercentMetric {
  id: string;
  mount: string;
  fs: string;
  totalBytes: string | null;
  usedBytes: string | null;
  freeBytes: string | null;
  reservedBytes: string | null;
}
export interface Snapshot {
  instance: string;
  observedAt: string;
  cpu: PercentMetric;
  memory: MemoryMetric;
  containerMemory?: ContainerMemoryMetric;
  uptime: Metadata & { seconds: number | null };
  load: Metadata & {
    values: { one: number; five: number; fifteen: number } | null;
  };
  storage: StorageMetric[];
}
export interface Current {
  instance: string;
  snapshot: Snapshot | null;
  availability: Availability;
  reason?: string;
  stale: boolean;
  availableSince: string | null;
  checkedAt: string;
}
export interface StorageItem extends StorageMetric {
  alarmPercent: number;
  revision: number;
  alarmExceeded: boolean | null;
}
export interface StorageView {
  instance: string;
  storage: StorageItem[];
  total: number;
  page: number;
  pageSize: number;
  availability: Availability;
  reason?: string;
  stale: boolean;
  observedAt: string | null;
  checkedAt: string;
}
export interface HistoryInput {
  instance: string;
  graphType: GraphType;
  startTime: number;
  endTime: number;
  storageId?: string;
}
export interface History {
  instance: string;
  graphType: GraphType;
  info: {
    mode: string;
    data: {
      timestamp: number[];
      value: string[];
      dataStatistics: Record<"max" | "avg" | "min" | "current", number | null>;
    };
  }[];
  gaps: { startTime: number; endTime: number }[];
  segments?: {
    startTime: number;
    source: "cgroup_v1" | "cgroup_v2";
    limitBytes: string;
    sourceID?: string;
  }[];
  availableSince: string | null;
  sampleIntervalSeconds: number;
}
export interface AlarmInput {
  instance: string;
  storageId: string;
  setType: "alarm";
  percent: number;
  expectedRevision: number;
}
export interface AlarmSetting {
  instance: string;
  storageId: string;
  alarmPercent: number;
  revision: number;
  updatedAt: string | null;
}

const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const integer = (
  v: unknown,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const number = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0;
const percent = (v: unknown) => v === null || (number(v) && v <= 100);
const date = (v: unknown): v is string =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const nullableDate = (v: unknown) => v === null || date(v);
const available = (v: unknown) =>
  ["available", "unavailable", "warming_up", "unsupported"].includes(
    v as string,
  );
const meta = (v: unknown): v is Metadata & Record<string, unknown> =>
  object(v) &&
  date(v.observedAt) &&
  typeof v.source === "string" &&
  typeof v.scope === "string" &&
  available(v.availability) &&
  (v.reason === undefined || typeof v.reason === "string");
const measured = (v: unknown): v is PercentMetric & Record<string, unknown> =>
  meta(v) &&
  percent(v.percent) &&
  (v.availability !== "available" ? v.percent === null : v.percent !== null);
const uint64Bytes = (v: unknown): v is string =>
  typeof v === "string" &&
  /^(0|[1-9][0-9]{0,19})$/.test(v) &&
  BigInt(v) <= 18446744073709551615n;
const storage = (v: unknown): v is StorageMetric => {
  if (!measured(v) ||
      !["id", "mount", "fs"].every((k) => typeof v[k] === "string"))
    return false;
  const { totalBytes, usedBytes, freeBytes, reservedBytes } = v;
  if (v.availability !== "available")
    // Persistence allows non-null historical counters, but parses them as uint64.
    return [totalBytes, usedBytes, freeBytes, reservedBytes].every(
      (value) => value === null || uint64Bytes(value),
    );
  if (
    !uint64Bytes(totalBytes) || !uint64Bytes(usedBytes) ||
    !uint64Bytes(freeBytes) || !uint64Bytes(reservedBytes)
  )
    return false;
  // statfs partitions total into used, available to this process, and
  // reserved. Preserve all decimal bits until the sampler's float64 ratio.
  const used = BigInt(usedBytes), usable = used + BigInt(freeBytes);
  return (
    usable > 0n &&
    BigInt(totalBytes) === usable + BigInt(reservedBytes) &&
    v.percent === (Number(used) / Number(usable)) * 100
  );
};
// Container pressure can exceed 100% during limit changes; do not clamp it.
const containerPercent = (v: unknown) => v === null || number(v);
const sourceIdentity = (v: unknown) =>
  v === undefined || (typeof v === "string" && /^[a-f0-9]{64}$/.test(v));
export function validContainerMemory(v: unknown): v is ContainerMemoryMetric {
  if (
    !meta(v) ||
    !["cgroup_v2", "cgroup_v1", "cgroup"].includes(v.source) ||
    v.scope !== "runtime_cgroup" ||
    v.hierarchy !== "visible" ||
    !sourceIdentity(v.sourceID)
  )
    return false;
  if (v.limitState === "finite")
    return (
      v.source !== "cgroup" &&
      v.availability === "available" &&
      (v.reason === undefined || v.reason === "") &&
      uint64Bytes(v.usageBytes) &&
      uint64Bytes(v.limitBytes) &&
      BigInt(v.limitBytes) > 0n &&
      number(v.percent) &&
      v.percent === (Number(v.usageBytes) / Number(v.limitBytes)) * 100
    );
  if (v.limitState === "unlimited")
    return (
      v.source !== "cgroup" &&
      v.availability === "unavailable" &&
      v.reason === "unlimited" &&
      uint64Bytes(v.usageBytes) &&
      v.limitBytes === null &&
      v.percent === null
    );
  return (
    v.limitState === "unknown" &&
    ["unavailable", "unsupported"].includes(v.availability) &&
    typeof v.reason === "string" &&
    v.reason.length > 0 &&
    v.usageBytes === null &&
    v.limitBytes === null &&
    v.percent === null
  );
}
function validKernelMemory(v: unknown): v is MemoryMetric {
  if (!measured(v)) return false;
  const { totalBytes, usedBytes, availableBytes } = v;
  if (v.availability !== "available")
    // The sampler leaves every kernel memory counter null if it has no sample.
    return totalBytes === null && usedBytes === null && availableBytes === null;
  if (!uint64Bytes(totalBytes) || !uint64Bytes(usedBytes) || !uint64Bytes(availableBytes))
    return false;
  const total = BigInt(totalBytes), used = BigInt(usedBytes);
  // Validate the exact integer relationship before mirroring Go's
  // float64 conversion and ratio for the displayed percent.
  return total > 0n &&
    total === used + BigInt(availableBytes) &&
    v.percent === (Number(used) / Number(total)) * 100;
}
function validKernelLoad(v: unknown): boolean {
  if (!meta(v)) return false;
  if (v.availability !== "available") return v.values === null;
  const values = v.values;
  // sampleLoad projects nonnegative finite averages bounded by uint32.
  return object(values) &&
    [values.one, values.five, values.fifteen].every(
      (value) => number(value) && value <= 4294967295,
    );
}
const validSnapshot = (v: unknown): v is Snapshot =>
  object(v) &&
  v.instance === "local-api" &&
  date(v.observedAt) &&
  measured(v.cpu) &&
  sameObservation(v.cpu.observedAt, v.observedAt) &&
  (v.cpu.intervalStart === undefined ||
    (v.cpu.availability === "available" &&
      earlierObservation(v.cpu.intervalStart, v.cpu.observedAt))) &&
  (v.containerMemory === undefined ||
    (validContainerMemory(v.containerMemory) &&
      sameObservation(v.containerMemory.observedAt, v.observedAt))) &&
  validKernelMemory(v.memory) &&
  sameObservation(v.memory.observedAt, v.observedAt) &&
  meta(v.uptime) &&
  (v.uptime.availability === "available"
    ? integer(v.uptime.seconds)
    : v.uptime.seconds === null) &&
  validKernelLoad(v.load) &&
  Array.isArray(v.storage) &&
  // The sampler limits configured targets and persistence rejects duplicate IDs.
  v.storage.length <= 32 &&
  v.storage.every((item) =>
    storage(item) && sameObservation(item.observedAt, v.observedAt)
  ) &&
  new Set(v.storage.map((item) => item.id)).size === v.storage.length;
export const validCurrent = (v: unknown): v is Current =>
  object(v) &&
  v.instance === "local-api" &&
  (v.snapshot === null || validSnapshot(v.snapshot)) &&
  // CurrentTx only emits available snapshots or unavailable observations.
  // Metric-level warming-up/unsupported states remain valid within snapshots.
  (v.availability === "available"
    ? v.snapshot !== null && v.stale === false
    : v.availability === "unavailable" &&
      (v.snapshot !== null || v.stale === false)) &&
  (v.reason === undefined || typeof v.reason === "string") &&
  typeof v.stale === "boolean" &&
  nullableDate(v.availableSince) &&
  date(v.checkedAt);
export const validStorage = (v: unknown): v is StorageView =>
  object(v) &&
  v.instance === "local-api" &&
  // StorageTx copies Current's envelope; metric-level states belong to rows.
  (v.availability === "available"
    ? v.observedAt !== null && v.stale === false
    : v.availability === "unavailable" &&
      (v.observedAt !== null || v.stale === false)) &&
  Array.isArray(v.storage) &&
  v.storage.length <= 50 &&
  v.storage.every(
    (x) =>
      storage(x) &&
      // A sampled page projects rows from the same validated snapshot.
      (v.observedAt === null
        ? x.availability === "unavailable" &&
          x.totalBytes === null && x.usedBytes === null &&
          x.freeBytes === null && x.reservedBytes === null
        : sameObservation(x.observedAt, v.observedAt)) &&
      object(x) &&
      integer(x.alarmPercent, 85, 90) &&
      integer(x.revision) &&
      // StorageTx only evaluates alarms against an available measurement.
      x.alarmExceeded ===
        (v.availability === "available" &&
        x.availability === "available" &&
        typeof x.percent === "number"
          ? x.percent >= x.alarmPercent
          : null),
  ) &&
  integer(v.total, 0, 32) &&
  integer(v.page, 1) &&
  integer(v.pageSize, 1, 50) &&
  (v.reason === undefined || typeof v.reason === "string") &&
  typeof v.stale === "boolean" &&
  nullableDate(v.observedAt) &&
  date(v.checkedAt);
function matchesHistoryGaps(
  gaps: readonly unknown[],
  timestamps: readonly number[],
  { startTime, endTime }: HistoryInput,
  cadence: number,
): boolean {
  let index = 0;
  const match = (start: number, end: number) => {
    const gap = gaps[index++];
    return object(gap) && gap.startTime === start && gap.endTime === end;
  };
  if (timestamps.length === 0)
    return gaps.length === 1 && match(startTime, endTime);
  const first = timestamps[0];
  if (first - startTime > cadence && !match(startTime, first)) return false;
  // The backend tolerates one second of jitter between samples and at the end.
  for (let i = 1; i < timestamps.length; i++) {
    const previous = timestamps[i - 1];
    const current = timestamps[i];
    if (current - previous > cadence + 1 && !match(previous + cadence, current))
      return false;
  }
  const last = timestamps[timestamps.length - 1];
  if (endTime - last > cadence + 1 && !match(last + cadence, endTime)) return false;
  return index === gaps.length;
}

export function validHistory(v: unknown, query: HistoryInput): v is History {
  if (
    !object(v) ||
    v.instance !== query.instance ||
    v.graphType !== query.graphType ||
    !nullableDate(v.availableSince) ||
    !integer(v.sampleIntervalSeconds, 1) ||
    !Array.isArray(v.gaps) ||
    !v.gaps.every(
      (g) =>
        object(g) &&
        integer(g.startTime, query.startTime, query.endTime) &&
        integer(g.endTime, g.startTime as number, query.endTime),
    ) ||
    !Array.isArray(v.info) ||
    v.info.length !== 1
  )
    return false;
  const { gaps, sampleIntervalSeconds } = v;
  const validPercent =
    query.graphType === "container_ram" ? containerPercent : percent;
  return v.info.every((s) => {
    if (!object(s) || s.mode !== query.graphType || !object(s.data))
      return false;
    const { timestamp, value, dataStatistics } = s.data;
    if (
      !Array.isArray(timestamp) ||
      timestamp.length > 5760 ||
      !timestamp.every(
        (t, i, a) =>
          integer(t, query.startTime, query.endTime - 1) &&
          (i === 0 || t >= a[i - 1]),
      ) ||
      !matchesHistoryGaps(gaps, timestamp, query, sampleIntervalSeconds) ||
      !Array.isArray(value) ||
      value.length !== timestamp.length ||
      !value.every(
        (n) =>
          typeof n === "string" &&
          /^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(n) &&
          validPercent(Number(n)),
      ) ||
      !object(dataStatistics)
    )
      return false;
    if (v.segments !== undefined) {
      if (
        query.graphType !== "container_ram" ||
        !Array.isArray(v.segments) ||
        v.segments.length > timestamp.length ||
        (timestamp.length > 0 && v.segments.length === 0)
      )
        return false;
      let previousIndex = -1;
      for (const [index, segment] of v.segments.entries()) {
        if (
          !object(segment) ||
          !integer(segment.startTime, query.startTime, query.endTime - 1) ||
          !["cgroup_v1", "cgroup_v2"].includes(segment.source as string) ||
          !uint64Bytes(segment.limitBytes) ||
          BigInt(segment.limitBytes) === 0n ||
          !sourceIdentity(segment.sourceID)
        )
          return false;
        const sampleIndex = timestamp.findIndex(
          (time, i) => i > previousIndex && time === segment.startTime,
        );
        if (sampleIndex < 0 || (index === 0 && sampleIndex !== 0)) return false;
        previousIndex = sampleIndex;
      }
    }
    const { min, max, avg, current } = dataStatistics;
    if (!value.length)
      return [min, max, avg, current].every((n) => n === null);
    if (![min, max, avg, current].every((n) => n !== null && validPercent(n)))
      return false;
    // historyData uses the same float64 samples for the graph and summary.
    // The decimal strings round-trip to those numbers. Keep the server's
    // addition order rather than using differently rounded display values.
    const samples = value.map(Number);
    const total = samples.reduce((sum, n) => sum + n, 0);
    return (
      min === Math.min(...samples) &&
      max === Math.max(...samples) &&
      current === samples[samples.length - 1] &&
      avg === total / samples.length
    );
  });
}
export interface SystemInfo {
  status: {
    memoryUsagePercent: number | null;
    cpuUsagePercent: number | null;
    diskUsagePercent: number | null;
    bootTime: number | null;
    LoadAverage: { one: number; five: number; fifteen: number } | null;
  };
  version: {
    engineVersion: string | null;
    majorVersion: string | null;
    engineVersionTimestamp: number | null;
    majorVersionTimestamp: number | null;
    OSPlatform: string;
    OSVersion: string | null;
    goVersion: string;
    revision: string | null;
    modified: boolean | null;
  };
  basic: {
    ip: string | null;
    systemName: string;
    companyName: string | null;
    officialWebsite: string | null;
  };
  upgrade: {
    upgradeEngineVersion: string | null;
    upgradeMajorVersion: string | null;
  };
  systemCurrentTime: string;
  current: Current;
  capabilities: Record<string, string>;
}
export interface SystemNode {
  instance: string;
  hostName: string | null;
  ip: string | null;
  scope: string;
  availability: Availability;
}
export interface Dependency {
  id: string;
  name: string;
  type: string;
  status: "healthy" | "unhealthy" | "unknown" | "not_configured";
  reason: string;
  checkedAt: string;
  observedAt: string | null;
  source: string;
  scope: string;
}
export interface WorkerCycle {
  workerId: string;
  cycle: "queue" | "recovery" | "scheduler";
  status: "success" | "failure" | "progress";
  evidence: string;
  lastActivityAt: string | null;
  lastSuccessAt: string | null;
  availability: Availability;
  reason?: string;
}
export interface SystemHealth {
  result: "healthy" | "degraded";
  checkedAt: string;
  dependencies: Dependency[];
  worker: {
    cycles: WorkerCycle[];
    availability: Availability;
    reason?: string;
    checkedAt: string;
    staleAfterSeconds: number;
  };
}
const nullableString = (v: unknown) => v === null || typeof v === "string";
const nullableLoadAverages = (v: unknown): boolean =>
  v === null ||
  (object(v) && number(v.one) && number(v.five) && number(v.fifteen));
const nullableVersionTimestamp = (v: unknown): boolean =>
  v === null || integer(v, Number.MIN_SAFE_INTEGER);
// The compatibility summary is a projection of this same fresh snapshot,
// not an independent measurement. Stale/unavailable evidence stays in current.
function validInfoSummary(status: Record<string, unknown>, current: Current) {
  const snapshot = !current.stale && current.availability === "available"
    ? current.snapshot
    : null;
  let diskPercent: number | null = null;
  for (const disk of snapshot?.storage ?? []) {
    if (disk.id === "runtime-root") diskPercent = disk.percent;
  }
  const load = snapshot?.load.values ?? null;
  return (
    status.memoryUsagePercent === (snapshot?.memory.percent ?? null) &&
    status.cpuUsagePercent === (snapshot?.cpu.percent ?? null) &&
    status.diskUsagePercent === diskPercent &&
    status.bootTime === (snapshot?.uptime.seconds ?? null) &&
    (load === null
      ? status.LoadAverage === null
      : object(status.LoadAverage) &&
        status.LoadAverage.one === load.one &&
        status.LoadAverage.five === load.five &&
        status.LoadAverage.fifteen === load.fifteen)
  );
}
const validInfo = (v: unknown): v is SystemInfo =>
  object(v) &&
  object(v.status) &&
  ["memoryUsagePercent", "cpuUsagePercent", "diskUsagePercent"].every((k) =>
    percent((v.status as Record<string, unknown>)[k]),
  ) &&
  (v.status.bootTime === null || integer(v.status.bootTime)) &&
  nullableLoadAverages(v.status.LoadAverage) &&
  object(v.version) &&
  nullableVersionTimestamp(v.version.engineVersionTimestamp) &&
  nullableVersionTimestamp(v.version.majorVersionTimestamp) &&
  (v.version.modified === null || typeof v.version.modified === "boolean") &&
  ["engineVersion", "majorVersion", "OSVersion", "revision"].every((k) =>
    nullableString((v.version as Record<string, unknown>)[k]),
  ) &&
  typeof v.version.OSPlatform === "string" &&
  typeof v.version.goVersion === "string" &&
  object(v.basic) &&
  typeof v.basic.systemName === "string" &&
  // The server deliberately does not project a service IP.
  v.basic.ip === null &&
  nullableString(v.basic.companyName) &&
  nullableString(v.basic.officialWebsite) &&
  object(v.upgrade) &&
  nullableString(v.upgrade.upgradeEngineVersion) &&
  nullableString(v.upgrade.upgradeMajorVersion) &&
  validCurrent(v.current) &&
  // /info copies the same CurrentTx check instant into both clocks.
  sameObservation(v.systemCurrentTime, v.current.checkedAt) &&
  validInfoSummary(v.status, v.current) &&
  object(v.capabilities) &&
  Object.values(v.capabilities).every((x) => typeof x === "string");
// Match os.Hostname with the server's validAccessText guard, not DNS syntax.
const validNodeHostName = (v: unknown) =>
  v === null ||
  (typeof v === "string" &&
    v !== "" &&
    Array.from(v).length <= 255 &&
    !/[\p{Cc}\ud800-\udfff]/u.test(v));
const validNodes = (v: unknown): v is { nodeList: SystemNode[] } =>
  object(v) &&
  Array.isArray(v.nodeList) &&
  v.nodeList.length === 1 &&
  v.nodeList.every(
    (n) =>
      object(n) &&
      n.instance === "local-api" &&
      validNodeHostName(n.hostName) &&
      n.ip === null &&
      n.scope === "kernel_visible" &&
      // The node inherits CurrentTx availability, not per-metric states.
      (n.availability === "available" || n.availability === "unavailable"),
  );
// Diagnostic evidence is a Go time.Time JSON timestamp, not a date-like
// string. Validate wall-clock fields before JS can silently roll them over.
function diagnosticTime(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const pattern =
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u;
  if (pattern.exec(value)?.[0] !== value) return false;
  const wall = value.slice(0, 19);
  const parsed = new Date(`${wall}Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 19) === wall
  );
}
function earlierObservation(start: unknown, end: unknown): boolean {
  if (!diagnosticTime(start) || !diagnosticTime(end)) return false;
  const startMs = Date.parse(start), endMs = Date.parse(end);
  // Compare sub-millisecond samples without discarding nanoseconds.
  return startMs < endMs ||
    (startMs === endMs && observationFraction(start) < observationFraction(end));
}
const observationFraction = (value: string) =>
  (value.match(/\.(\d+)/u)?.[1] ?? "").padEnd(9, "0");
// The sampler pins container memory to the same observation as its snapshot.
// Date.parse compares milliseconds only; retain all 9 fractional digits.
function sameObservation(a: unknown, b: unknown): boolean {
  return (
    diagnosticTime(a) &&
    diagnosticTime(b) &&
    Date.parse(a) === Date.parse(b) &&
    observationFraction(a) === observationFraction(b)
  );
}
const nullableDiagnosticTime = (value: unknown) =>
  value === null || diagnosticTime(value);

function observationNanoseconds(value: string): bigint {
  return BigInt(Date.parse(value)) * 1_000_000n +
    BigInt(observationFraction(value).slice(3));
}
function validWorkerCycles(
  cycles: readonly unknown[],
  checkedAt: string,
  staleAfterSeconds: number,
): boolean {
  const check = observationNanoseconds(checkedAt);
  const staleAfter = BigInt(staleAfterSeconds) * 1_000_000_000n;
  const cycleAvailability = (status: unknown, lastActivityAt: string) => {
    // WorkerActivityTx checks its own DB clock, not the enclosing report time.
    const age = check - observationNanoseconds(lastActivityAt);
    return status !== "failure" && age >= 0n && age <= staleAfter
      ? "available" : "unavailable";
  };
  return cycles.every(
    (c) =>
      object(c) &&
      typeof c.workerId === "string" &&
      c.workerId.trim() !== "" &&
      ["queue", "recovery", "scheduler"].includes(c.cycle as string) &&
      ["success", "failure", "progress"].includes(c.status as string) &&
      // A queue lease/checkpoint is progress evidence, not a completed cycle.
      (c.status === "progress"
        ? c.cycle === "queue" && c.evidence === "executor_lease_or_checkpoint"
        : c.evidence === "completed_cycle") &&
      (c.reason === undefined || typeof c.reason === "string") &&
      diagnosticTime(c.lastActivityAt) &&
      nullableDiagnosticTime(c.lastSuccessAt) &&
      // Recording a successful cycle stores one timestamp in both columns.
      (c.status !== "success" || sameObservation(c.lastActivityAt, c.lastSuccessAt)) &&
      c.availability === cycleAvailability(c.status, c.lastActivityAt),
  );
}
// The report doesn't identify the server schema. Queue and recovery must
// be fresh for the same worker on every schema; only newer schemas require
// scheduler. Preserve both outcomes when that distinction matters.
function validWorkerAvailability(worker: SystemHealth["worker"]): boolean {
  if (worker.availability !== "available" && worker.availability !== "unavailable") {
    return false;
  }
  const checkedAt = observationNanoseconds(worker.checkedAt);
  const staleAfter = BigInt(worker.staleAfterSeconds) * 1_000_000_000n;
  const healthy = new Map<string, Set<WorkerCycle["cycle"]>>();
  for (const cycle of worker.cycles) {
    if (cycle.lastActivityAt === null) return false;
    if (cycle.status === "failure") {
      const age = checkedAt - observationNanoseconds(cycle.lastActivityAt);
      if (age >= 0n && age <= staleAfter) return worker.availability === "unavailable";
    } else if (cycle.availability === "available") {
      const peers = healthy.get(cycle.workerId) ?? new Set<WorkerCycle["cycle"]>();
      peers.add(cycle.cycle);
      healthy.set(cycle.workerId, peers);
    }
  }
  const complete = [...healthy.values()].filter((set) => set.has("queue") && set.has("recovery"));
  return worker.availability === "available"
    ? complete.length > 0
    : !complete.some((set) => set.has("scheduler"));
}
// The Worker row is a projection of the activity included in this report.
function validWorkerDependency(dependency: Dependency | undefined, worker: SystemHealth["worker"]) {
  if (!dependency) return true; // Port and engine views omit the service row.
  const expected = worker.availability === "available" ? "healthy"
    : worker.cycles.length > 0 ? "unhealthy" : "unknown";
  if (dependency.status !== expected) return false;
  let latest: string | null = null;
  for (const { lastActivityAt } of worker.cycles) {
    if (lastActivityAt !== null &&
        (latest === null || earlierObservation(latest, lastActivityAt))) {
      latest = lastActivityAt;
    }
  }
  return latest === null
    ? dependency.observedAt === null
    : sameObservation(dependency.observedAt, latest);
}
const validHealth = (v: unknown): v is SystemHealth =>
  object(v) &&
  ["healthy", "degraded"].includes(v.result as string) &&
  diagnosticTime(v.checkedAt) &&
  Array.isArray(v.dependencies) &&
  v.dependencies.every(
    (d) =>
      object(d) &&
      ["id", "name", "type", "reason", "source", "scope"].every(
        (k) => typeof d[k] === "string",
      ) &&
      ["healthy", "unhealthy", "unknown", "not_configured"].includes(
        d.status as string,
      ) &&
      // All dependency rows share the exact check instant of this report.
      // Worker activity and prior observation times have independent clocks.
      sameObservation(d.checkedAt, v.checkedAt) &&
      nullableDiagnosticTime(d.observedAt),
  ) &&
  v.dependencies.every((d) => d.id.trim() !== "") &&
  new Set(v.dependencies.map((d) => d.id)).size === v.dependencies.length &&
  // The server folds only the returned dependency rows, not Worker activity.
  v.result ===
    (v.dependencies.some(
      (d) => d.status === "unknown" || d.status === "unhealthy",
    )
      ? "degraded"
      : "healthy") &&
  object(v.worker) &&
  available(v.worker.availability) &&
  (v.worker.reason === undefined || typeof v.worker.reason === "string") &&
  diagnosticTime(v.worker.checkedAt) &&
  integer(v.worker.staleAfterSeconds, 1) &&
  Array.isArray(v.worker.cycles) &&
  // WorkerActivityTx returns up to 32 workers, with one row per cycle.
  v.worker.cycles.length <= 32 * 3 &&
  validWorkerCycles(v.worker.cycles, v.worker.checkedAt, v.worker.staleAfterSeconds) &&
  new Set(v.worker.cycles.map((c) => c.workerId)).size <= 32 &&
  new Set(v.worker.cycles.map((c) => JSON.stringify([c.workerId, c.cycle])))
    .size === v.worker.cycles.length &&
  validWorkerAvailability(v.worker as SystemHealth["worker"]) &&
  validWorkerDependency(v.dependencies.find((d) => d.id === "worker"), v.worker as SystemHealth["worker"]);

async function transport(
  path: string,
  signal: AbortSignal,
  body?: unknown,
  csrf?: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/system${path}`, {
      method: body === undefined ? "GET" : "POST",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal,
      headers:
        body === undefined
          ? {}
          : {
              "Content-Type": "application/json",
              ...(csrf ? { "X-CSRF-Token": csrf } : {}),
            },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiError("network");
  }
  // A read denied by HTTP stays denied when a gateway omits the error JSON.
  // Writes retain their proof errors and uncertain-result handling.
  const readDenial =
    body === undefined
      ? response.status === 401
        ? "unauthenticated"
        : response.status === 403
          ? "forbidden"
          : undefined
      : undefined;
  const data: unknown = await response.json().catch(() => {
    throw new ApiError(readDenial ?? "invalid_response", response.status);
  });
  if (!response.ok)
    throw new ApiError(
      object(data) &&
        typeof data.error === "string" &&
        (!readDenial || data.error.trim() !== "")
        ? data.error
        : (readDenial ?? "internal"),
      response.status,
    );
  return data;
}
function checked<T>(
  value: unknown,
  validate: (value: unknown) => value is T,
): T {
  if (!validate(value)) throw new ApiError("invalid_response");
  return value;
}
export const systemAPI = {
  async info(signal: AbortSignal) {
    return checked(await transport("/info", signal), validInfo);
  },
  async nodes(signal: AbortSignal) {
    return checked(await transport("/nodes", signal), validNodes);
  },
  async services(
    type: "all" | "service" | "port" | "engine",
    signal: AbortSignal,
  ) {
    const result = checked(
      await transport(`/services?type=${type}`, signal),
      validHealth,
    );
    // The server filters dependency rows, not worker activity, by this type.
    if (type !== "all" && result.dependencies.some((row) => row.type !== type))
      throw new ApiError("invalid_response");
    return result;
  },
  async health(signal: AbortSignal) {
    return checked(await transport("/health", signal), validHealth);
  },
  async current(signal: AbortSignal) {
    return checked(
      await transport("/resources/current?instance=local-api", signal),
      validCurrent,
    );
  },
  async storage(page: number, pageSize: number, signal: AbortSignal) {
    const storage = checked(
      await transport(
        `/storage?${new URLSearchParams({ instance: "local-api", page: String(page), pageSize: String(pageSize) })}`,
        signal,
      ),
      validStorage,
    );
    if (storage.page !== page || storage.pageSize !== pageSize)
      throw new ApiError("invalid_response");
    // StorageTx returns a slice of one registered-target list, including
    // targets without samples. A short page is valid only at the end.
    const expectedRows = Math.min(
      pageSize,
      Math.max(0, storage.total - (page - 1) * pageSize),
    );
    if (
      storage.storage.length !== expectedRows ||
      new Set(storage.storage.map((item) => item.id)).size !== expectedRows
    )
      throw new ApiError("invalid_response");
    return storage;
  },
  async history(query: HistoryInput, signal: AbortSignal) {
    // Validate against the scalar values captured for the URL, not a
    // caller object that may have changed while this read was pending.
    const sent: HistoryInput = {
      instance: query.instance,
      graphType: query.graphType,
      startTime: query.startTime,
      endTime: query.endTime,
      storageId: query.storageId,
    };
    const params = new URLSearchParams({
      instance: sent.instance,
      graphType: sent.graphType,
      startTime: String(sent.startTime),
      endTime: String(sent.endTime),
      ...(sent.storageId ? { storageId: sent.storageId } : {}),
    });
    return checked(
      await transport(`/resources/history?${params}`, signal),
      (v): v is History => validHistory(v, sent),
    );
  },
  async settings(
    input: AlarmInput,
    proof: Proof,
    csrf: string,
    signal: AbortSignal,
  ) {
    // Check the receipt against the scalars sent with this write, even if
    // the caller reuses the input object before the response arrives.
    const sent = { ...input, ...proof };
    const value = await transport("/storage/settings", signal, sent, csrf);
    if (!object(value) || value.result !== 1)
      throw new ApiError("invalid_response");
    return checked(
      value.setting,
      (v): v is AlarmSetting =>
        object(v) &&
        v.instance === sent.instance &&
        v.storageId === sent.storageId &&
        v.alarmPercent === sent.percent &&
        integer(v.revision, 1) &&
        v.revision === sent.expectedRevision + 1 &&
        diagnosticTime(v.updatedAt),
    );
  },
};
export function systemError(error: unknown) {
  const messages: Record<string, string> = {
    network:
      "连接中断，结果尚未确认。已清除旧数据显示；修改阈值前请重新读取服务器版本。",
    invalid_response: "服务器结果无法确认。修改阈值前请重新读取服务器版本。",
    revision_conflict:
      "存储设置已被其他操作修改。请重新读取最新阈值与版本，再决定是否提交。",
    forbidden: "当前账户没有此系统健康操作权限，或权限已被撤销。",
    database_unavailable:
      "数据库暂不可用，无法确认会话与当前健康状态。旧数据已清除，请恢复连接后重新读取。",
    service_unavailable: "服务暂不可用，旧数据已清除，请稍后重新读取。",
  };
  return error instanceof ApiError
    ? (messages[error.code] ??
        (error.status >= 500
          ? messages.service_unavailable
          : (accessMessages[error.code] ??
            `系统健康请求失败（${error.code}），请重新读取。`)))
    : "系统健康请求失败，请重新读取服务器状态。";
}

export function systemReadError(error: unknown) {
  if (error instanceof ApiError) {
    // A gateway may return a JSON error code that does not describe the
    // denial. Keep the explicit password-change instruction when present.
    if (error.code === "password_change_required") return systemError(error);
    if (error.status === 401) return accessMessages.unauthenticated;
    if (error.status === 403)
      return systemError(new ApiError("forbidden", 403));
    if (error.code === "network")
      return "读取系统健康数据时连接中断，已清除旧数据。请检查连接后刷新。";
    if (error.code === "invalid_response")
      return "服务器返回的系统健康数据无法确认，已清除旧数据。请刷新；若仍失败，请检查服务日志。";
  }
  return systemError(error);
}
