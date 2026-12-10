import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError, type Profile } from "./api";
import { auditError, type AuditOperation } from "./audit-api";
export interface AuditContext {
  profile: Profile;
  can: (operation: AuditOperation) => boolean;
  sessionChanged: () => void;
}
export const sessionError = (error: unknown) =>
  error instanceof ApiError &&
  ["unauthenticated", "password_change_required"].includes(error.code);
const retryRead = (error: unknown) =>
  error instanceof ApiError &&
  (error.status >= 500 || ["network", "invalid_response"].includes(error.code));
function auditReadError(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === "network") return "读取审计数据时连接中断，请刷新重试。";
    if (error.code === "invalid_response")
      return "服务器返回的审计数据无法确认，请刷新重试。";
  }
  return auditError(error);
}
// Each route/query owns a request generation. Cleanup also invalidates promises
// from transports that ignore AbortSignal, so old views cannot reappear.
export function useAuditRead<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  sessionChanged: () => void,
  poll: (value: T) => boolean = () => false,
) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    key: string;
    revision: number;
    data: T | null;
    error: string;
    failure: { code: string; status: number } | null;
    busy: boolean;
  }>({ key, revision, data: null, error: "", failure: null, busy: true });
  const callbacks = useRef({ key, revision, load, sessionChanged, poll });
  // An uncommitted render must not redirect a scheduled read. Publish the
  // handlers at commit, before the previous passive read is torn down.
  useLayoutEffect(() => {
    callbacks.current = { key, revision, load, sessionChanged, poll };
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
      revision,
      data: previous.key === key ? previous.data : null,
      error: "",
      failure: null,
      busy: true,
    }));
    async function read() {
      if (!isCurrentRead()) return;
      try {
        const value = await callbacks.current.load(controller.signal);
        if (!isCurrentRead()) return;
        setResult({ key, revision, data: value, error: "", failure: null, busy: false });
        if (callbacks.current.poll(value)) timer = setTimeout(read, 1000);
      } catch (error) {
        if (!isCurrentRead()) return;
        const changed = sessionError(error);
        const message = changed ? "" : auditReadError(error);
        setResult((previous) => ({
          key,
          revision,
          data: null,
          error: changed && previous.key === key && previous.revision === revision
            ? previous.error
            : message,
          failure: !changed && error instanceof ApiError
            ? { code: error.code, status: error.status }
            : null,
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
  // A refresh invalidates actions based on the last error before the next
  // passive effect runs. Keep same-query data for consumers that need it
  // while refreshing; data from a different query stays hidden.
  const sameKey = result.key === key;
  const current = sameKey && result.revision === revision;
  return {
    data: sameKey ? result.data : null,
    error: current ? result.error : "",
    failure: current ? result.failure : null,
    busy: !current || result.busy,
    refresh: () => setRevision((n) => n + 1),
  };
}
export function useAuditMutation(sessionChanged: () => void) {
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
    uncertain: (error: unknown) => void,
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
        setError(auditError(error));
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
