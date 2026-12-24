import { useEffect, useEffectEvent, useRef, useState } from "react";

export type Change =
  | "activity"
  | "railroad"
  | "rfid"
  | "freight"
  | "simulation"
  | "plan"
  | "detection"
  | "throttle"
  | "all";
type Listener = (change: Change) => void;
const listeners = new Set<Listener>();
export type Connection = "Connecting" | "Live" | "Reconnecting";

// One connection per signed-in tab. The first message after subscription
// is a full invalidation, covering changes during connection and downtime.
export function useConnection(enabled: boolean) {
  const [status, setStatus] = useState<Connection>("Connecting");
  useEffect(() => {
    if (!enabled) return;
    setStatus("Connecting");
    let socket: WebSocket | undefined,
      stopped = false,
      delay = 1000;
    let retry: number | undefined, flush: number | undefined;
    // Cab motion often updates throttle and detection together. Avoid
    // turning those two notifications into a reload of the entire plan.
    const pending = new Set<Change>();
    function queue(topic: Change) {
      if (document.hidden || stopped) return;
      pending.add(topic);
      if (flush !== undefined) return;
      flush = window.setTimeout(() => {
        const motionOnly =
          pending.size === 2 &&
          pending.has("throttle") &&
          pending.has("detection");
        const changes: Change[] =
          pending.size > 1 && !motionOnly ? ["all"] : [...pending];
        pending.clear();
        flush = undefined;
        for (const change of changes)
          listeners.forEach((notify) => notify(change));
      }, 100);
    }
    function disconnected() {
      if (stopped) return;
      setStatus("Reconnecting");
      if (delay === 1000) queue("all");
      retry = window.setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30000);
    }
    function connect() {
      const url = new URL("/api/updates", location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      try {
        socket = new WebSocket(url);
      } catch {
        disconnected();
        return;
      }
      socket.onmessage = ({ data }) => {
        if (stopped) return;
        delay = 1000;
        setStatus("Live");
        queue(data);
      };
      socket.onclose = disconnected;
    }
    const visible = () => queue("all");
    document.addEventListener("visibilitychange", visible);
    // A reverse proxy may pass HTTP but refuse the upgrade.
    const fallback = window.setInterval(() => {
      if (!socket || socket.readyState !== WebSocket.OPEN) queue("all");
    }, 10000);
    // Recover from missed notifications and transient HTTP failures.
    const reconcile = window.setInterval(() => {
      if (socket && socket.readyState === WebSocket.OPEN) queue("all");
    }, 60000);
    connect();
    return () => {
      stopped = true;
      clearTimeout(flush);
      clearTimeout(retry);
      clearInterval(fallback);
      clearInterval(reconcile);
      document.removeEventListener("visibilitychange", visible);
      socket?.close();
    };
  }, [enabled]);
  return status;
}

// Keep one pending refresh when a write or an edit temporarily blocks reads.
export function useChanges(
  topics: readonly Change[],
  refresh: (change: Change) => void,
  paused = false,
) {
  const pending = useRef(false);
  const listen = useEffectEvent((change: Change) => {
    if (change !== "all" && !topics.includes(change)) return;
    if (paused) pending.current = true;
    else refresh(change);
  });
  useEffect(() => {
    const listener: Listener = (change) => listen(change);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  useEffect(() => {
    if (!paused && pending.current) {
      pending.current = false;
      listen("all");
    }
  }, [paused]);
}
