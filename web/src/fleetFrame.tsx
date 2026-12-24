// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState, useRef } from "react";
import { useChanges } from "./live";
import { request } from "./request";
import {
  type FleetFrame,
  type Feed,
  layoutByEngine,
  layoutSummary,
  decoderSummary,
  decoderFault,
} from "./monitorModel";

export function useFleetFrame(enabled: boolean, viewer: boolean) {
  const [snapshot, set] = useState<{
    frame: FleetFrame;
    updated: Date;
    viewer: boolean;
  }>();
  const [failed, fail] = useState(false);
  const refresh = useRef(() => {});
  useChanges(["throttle", "railroad"], () => refresh.current());
  useEffect(() => {
    set(undefined);
    fail(false);
    if (!enabled) return;
    let active = true,
      busy = false;
    async function poll() {
      if (document.hidden || busy) return;
      busy = true;
      try {
        const signal = AbortSignal.timeout(1500);
        const frame: FleetFrame = viewer
          ? {
              layout: await request<Feed>(
                "throttle/live",
                undefined,
                "GET",
                undefined,
                signal,
              ),
              decoders: {},
            }
          : await request<FleetFrame>(
              "locomotives/live",
              undefined,
              "GET",
              undefined,
              signal,
            );
        if (active && !document.hidden) {
          set({ frame, updated: new Date(), viewer });
          fail(false);
        }
      } catch {
        if (active) {
          set(undefined);
          fail(true);
        }
      } finally {
        busy = false;
      }
    }
    function visibility() {
      set(undefined);
      void poll();
    }
    refresh.current = poll;
    document.addEventListener("visibilitychange", visibility);
    const timer = setInterval(poll, 1000);
    void poll();
    return () => {
      active = false;
      refresh.current = () => {};
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [enabled, viewer]);
  const current = enabled && snapshot?.viewer === viewer ? snapshot : undefined;
  return {
    snapshot: current,
    layout: layoutByEngine(current?.frame.layout ?? {}),
    failed,
    refresh: () => refresh.current(),
  };
}
export type FleetStatus = ReturnType<typeof useFleetFrame>;

export function EngineStatus({
  fleet,
  id,
  source,
}: {
  fleet: FleetStatus;
  id: string;
  source?: "layout" | "bench";
}) {
  const r = fleet.layout.get(id);
  const d = fleet.snapshot?.frame.decoders[id];
  return (
    <>
      {source !== "bench" &&
        r &&
        (r.owner || r.emergency || !r.connected || r.speed > 0) && (
          <div className="text-sm text-slate-600">
            Layout · {layoutSummary(r)}
          </div>
        )}
      {source !== "layout" && d && (
        <div
          className={
            decoderFault(d) ? "text-sm text-red-800" : "text-sm text-slate-600"
          }
        >
          Bench · {decoderSummary(d)}
        </div>
      )}
    </>
  );
}
