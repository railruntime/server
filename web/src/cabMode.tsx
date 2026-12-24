import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Minimize2 } from "lucide-react";
import { Button } from "./ui";
import type { ThrottleState } from "./throttle";
import "./cabMode.css";

type Props = {
  name: string;
  state: ThrottleState;
  offline: boolean;
  close: () => void;
  owner: ReactNode;
  emergency: ReactNode;
  notice: ReactNode;
  drive: ReactNode;
  functions: ReactNode;
  track: ReactNode;
  units: ReactNode;
};

// The scale is always 0–100. A reduced speed limit shortens the usable arc.
function Instrument({
  state,
  offline,
}: {
  state: ThrottleState;
  offline: boolean;
}) {
  const {
    speed,
    target,
    performance: { maximum, momentum },
  } = state;
  const angle = (v: number) => -120 + 2.4 * v;
  const status = offline
    ? "Last known"
    : state.emergency
      ? "E-stop"
      : !state.connected
        ? "Link down"
        : state.speedGoal > speed
          ? "Accelerating"
          : state.speedGoal < speed
            ? "Braking"
            : state.reverse
              ? "Reverse"
              : "Forward";
  return (
    <div className="instrument">
      <svg viewBox="-155 -149 310 230" aria-hidden="true">
        <g transform="rotate(150)">
          {(
            [
              [100, "#384d51"],
              [maximum, "#789397"],
              [speed, "#ffac57"],
            ] as const
          ).map(([v, color], i) => (
            <circle
              key={i}
              r="120"
              fill="none"
              stroke={color}
              strokeWidth="8"
              pathLength="150"
              strokeDasharray={v + " 150"}
            />
          ))}
        </g>
        {Array.from({ length: 51 }, (_, i) => {
          const a = angle(i * 2);
          return (
            <g
              key={i}
              transform={"rotate(" + a + ")"}
              fill={i * 2 > maximum ? "#789397" : "#e2edeb"}
            >
              <rect x="-1" y="-110" width="2" height={i % 5 === 0 ? 10 : 4} />
              {i % 5 === 0 && (
                <text
                  y="-83"
                  transform={"rotate(" + -a + " 0 -87)"}
                  fontSize="11"
                  textAnchor="middle"
                >
                  {i * 2}
                </text>
              )}
            </g>
          );
        })}
        <path
          d="M-6 -139 H6 L0 -126 Z"
          fill="#fff"
          transform={"rotate(" + angle(target) + ")"}
        />
      </svg>
      <div className="dialValue">
        <span>{status}</span>
        <output
          className={speed === 100 ? "fullSpeed" : undefined}
          aria-label="Simulated speed"
        >
          {speed}%
        </output>
      </div>
      <div className="dialLegend">
        <span>
          ▼ Demand {target}% · Goal {state.speedGoal}%
        </span>
        <span>Limit {maximum}%</span>
      </div>
      {momentum && (
        <small>Momentum on · {state.reverse ? "Reverse" : "Forward"}</small>
      )}
    </div>
  );
}

export function CabMode({
  track,
  name,
  state,
  offline,
  close,
  owner,
  notice,
  emergency,
  drive,
  units,
  functions,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const root = document.documentElement;
    let active = true;
    let entered = false;
    function changed() {
      if (document.fullscreenElement === root) entered = true;
      else if (entered) dialog.close();
    }
    const request = document.fullscreenEnabled && !document.fullscreenElement;
    if (request) {
      document.addEventListener("fullscreenchange", changed);
      void root
        .requestFullscreen()
        .then(() => {
          if (!active && document.fullscreenElement === root)
            void document.exitFullscreen().catch(() => {});
        })
        .catch(() => {}); // The viewport dialog also works without browser fullscreen.
    }
    dialog.showModal();
    return () => {
      active = false;
      document.removeEventListener("fullscreenchange", changed);
      if (request && document.fullscreenElement === root)
        void document.exitFullscreen().catch(() => {});
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="cabMode"
      aria-label="Cab mode"
      onClose={(e) => {
        if (!e.currentTarget.open) close();
      }}
    >
      <div className="cabBar">
        <div className="cabIdentity">
          <small>RailRuntime · Simulator</small>
          <strong>{name}</strong>
        </div>
        <Button aria-label="Exit cab mode" onClick={() => ref.current?.close()}>
          <Minimize2 size={20} />
          <span>Exit cab</span>
        </Button>
        {emergency}
      </div>
      <div className="cabDesk">
        {notice}
        {state.blocked && <p role="status">{state.blocked}</p>}
        {state.emergency && (
          <div role="alert" className="cabLatch">
            Emergency stop latched
          </div>
        )}
        {!state.mine && <div className="mb-3">{owner}</div>}
        <div className="cabInstruments">
          <Instrument state={state} offline={offline} />
          <div className="cabDrive">{drive}</div>
        </div>
        {track}
        {functions}
        {state.mine && <div className="cabOwnership">{owner}</div>}
        {units}
      </div>
    </dialog>
  );
}
