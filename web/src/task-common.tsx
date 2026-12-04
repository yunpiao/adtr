import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError, type Profile } from "./api";
import { taskError, type TaskOperation } from "./task-api";
export interface TaskContext {
  profile: Profile;
  canArchiveView?: boolean;
  can: (operation: TaskOperation) => boolean;
  sessionChanged: () => void;
}
export const sessionError = (error: unknown) =>
  error instanceof ApiError &&
  [
    "unauthenticated",
    "password_change_required",
    "credential_use_identity_changed",
    "domain_source_identity_changed",
  ].includes(error.code);
const retryRead = (error: unknown) =>
  error instanceof ApiError &&
  (error.status >= 500 || ["network", "invalid_response"].includes(error.code));
function taskReadError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "network")
      return "读取任务状态时连接中断，请等待重试或手动刷新。";
    if (error.code === "invalid_response")
      return "服务器返回的任务数据无法验证，请等待重试或手动刷新。";
  }
  return taskError(error);
}
// Each route/query owns a request generation. Cleanup also invalidates promises
// from transports that ignore AbortSignal, so old views cannot reappear.
export function useTaskRead<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  sessionChanged: () => void,
  poll: (value: T) => boolean = () => false,
  formatError: (error: unknown) => string = taskReadError,
) {
  const [result, setResult] = useState<{
    key: string;
    data: T | null;
    error: string;
    busy: boolean;
  }>({ key, data: null, error: "", busy: true });
  const [revision, setRevision] = useState(0);
  const callbacks = useRef({ key, revision, load, sessionChanged, poll, formatError });
  // Only committed queries may supply handlers to delayed reads.
  useLayoutEffect(() => {
    callbacks.current = { key, revision, load, sessionChanged, poll, formatError };
  });
  useEffect(() => {
    let alive = true,
      timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const isCurrentRead = () =>
      alive &&
      callbacks.current.key === key &&
      callbacks.current.revision === revision;
    setResult((previous) => ({
      key,
      data: previous.key === key ? previous.data : null,
      error: "",
      busy: true,
    }));
    async function read() {
      if (!isCurrentRead()) return;
      try {
        const value = await callbacks.current.load(controller.signal);
        if (!isCurrentRead()) return;
        setResult({ key, data: value, error: "", busy: false });
        if (callbacks.current.poll(value)) timer = setTimeout(read, 1000);
      } catch (error) {
        if (!isCurrentRead()) return;
        const changed = sessionError(error);
        const message = changed ? "" : callbacks.current.formatError(error);
        setResult((previous) => ({
          key,
          data: null,
          error: changed && previous.key === key ? previous.error : message,
          busy: false,
        }));
        if (changed) callbacks.current.sessionChanged();
        if (retryRead(error)) timer = setTimeout(read, 2000);
      }
    }
    void read();
    return () => {
      alive = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, revision]);
  // Stamp rows, errors and their busy flag in the same state update. A
  // render of a new query must not expose a previous query's result, even
  // before the passive effect runs or while its first update is pending.
  const current = result.key === key;
  return {
    data: current ? result.data : null,
    error: current ? result.error : "",
    busy: !current || result.busy,
    refresh: () => setRevision((n) => n + 1),
  };
}
export function useTaskMutation(
  sessionChanged: () => void,
  formatError: (error: unknown) => string = taskError,
) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const sequence = useRef(0),
    locked = useRef(false),
    controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      sequence.current++;
      controller.current?.abort();
      locked.current = false;
    },
    [],
  );
  const run = async <T,>(
    work: (signal: AbortSignal) => Promise<T>,
    success: (value: T) => void,
    uncertain: (error?: unknown) => void,
  ) => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    const id = ++sequence.current,
      current = new AbortController();
    controller.current = current;
    try {
      const value = await work(current.signal);
      if (id === sequence.current) success(value);
    } catch (error) {
      if (id !== sequence.current) return;
      if (sessionError(error)) sessionChanged();
      else {
        setError(formatError(error));
        uncertain(error);
      }
    } finally {
      if (id === sequence.current) {
        locked.current = false;
        setBusy(false);
      }
    }
  };
  return { busy, error, setError, run };
}
