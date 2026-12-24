// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useState, useRef } from "react";
import { assess, states, type Evidence, type Status } from "./readiness";
import { today } from "./maintenance";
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
  const [reports, setReports] = useState<Evidence[]>();
  const [reportError, setReportError] = useState("");
  const [revision, recheck] = useState(0);
  useChanges(["railroad"], () => recheck((n) => n + 1));
  useEffect(() => {
    setReports(undefined);
    setReportError("");
    if (!enabled || viewer) return;
    let active = true;
    let timer: number;
    const controller = new AbortController();
    async function load() {
      try {
        const rows = await request<Evidence[]>(
          "commissioning",
          undefined,
          "GET",
          undefined,
          AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]),
        );
        if (active) {
          setReports(rows);
          setReportError("");
        }
      } catch {
        if (active) {
          setReports(undefined);
          setReportError("Commissioning status unavailable. Retrying…");
        }
      } finally {
        if (active) timer = window.setTimeout(load, 30000);
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [enabled, viewer, revision]);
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
  const layout = layoutByEngine(current?.frame.layout ?? {});
  const evidence = enabled && !viewer ? reports : undefined;
  const date = today();
  const assessment = new Map(
    evidence?.map((u) => [
      u.id,
      assess(
        u,
        !!current,
        current?.frame.decoders[u.id],
        layout.get(u.id),
        date,
      ),
    ]),
  );
  return {
    snapshot: current,
    layout,
    assessment,
    evidence,
    reportError,
    recheck: () => {
      refresh.current();
      recheck((n) => n + 1);
    },
    failed,
    refresh: () => refresh.current(),
  };
}
export type FleetStatus = ReturnType<typeof useFleetFrame>;

const colors: Record<Status, string> = {
  attention: "text-red-800",
  review: "text-amber-800",
  unbound: "text-slate-600",
  unknown: "text-slate-600",
  active: "text-sky-800",
  ready: "text-emerald-800",
};
export function ReadinessLabel({
  fleet,
  id,
  details = false,
}: {
  fleet: FleetStatus;
  id: string;
  details?: boolean;
}) {
  const result = fleet.assessment.get(id);
  if (!result)
    return fleet.reportError ? (
      <div className="text-sm text-slate-600">Readiness unavailable</div>
    ) : null;
  return (
    <div className="text-sm wrap-anywhere">
      <strong className={colors[result.status]}>{states[result.status]}</strong>
      {details
        ? result.reasons.map((reason) => (
            <div className="text-slate-700" key={reason}>
              {reason}
            </div>
          ))
        : result.reasons.length > 0 &&
          result.status !== "active" &&
          result.status !== "unbound" && (
            <span className="text-slate-600"> · {result.reasons[0]}</span>
          )}
    </div>
  );
}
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
      <ReadinessLabel fleet={fleet} id={id} />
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
