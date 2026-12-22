import { aspect, type Signal, type Drawing } from "./geometry";
import { Button } from "./ui";

const lamps = { Stop: "#ff5342", Approach: "#ffc442", Clear: "#43df9b" };
export function SignalLayer({
  drawing: d,
  readings,
  unit,
  interactive,
}: {
  drawing: Drawing;
  readings: ReadonlyMap<string, string>;
  unit: number;
  interactive: boolean;
}) {
  const positions = new Map(d.turnouts?.map((t) => [t.name, t.position]));
  return (d.signals ?? []).map((s, i) => {
    const state = aspect(s, positions, readings);
    const lenses = s.next
      ? (["Stop", "Approach", "Clear"] as const)
      : (["Stop", "Clear"] as const);
    const label = s.name + " · " + state;
    const left = s.at.x > d.width / 2;
    return (
      <g
        key={i}
        data-signal={i}
        data-aspect={state}
        role="img"
        aria-label={label + " (simulated)"}
        pointerEvents={interactive ? "all" : "none"}
        transform={`translate(${s.at.x} ${s.at.y}) scale(${unit})`}
      >
        <rect
          x="-10"
          y={s.next ? -21 : -15}
          width="20"
          height={s.next ? 42 : 30}
          rx="9"
          fill="#172f33"
          stroke="white"
          strokeWidth="2"
        />
        {lenses.map((a, j) => (
          <circle
            key={a}
            cy={(j - (lenses.length - 1) / 2) * 12}
            r="5"
            fill={a === state ? lamps[a] : "#485959"}
          />
        ))}
        <text
          x={left ? -14 : 14}
          y="5"
          textAnchor={left ? "end" : "start"}
          fontSize="15"
          fontWeight="700"
          stroke="#faf9f2"
          strokeWidth="5"
          paintOrder="stroke"
          fill="#172f33"
        >
          {label}
        </text>
      </g>
    );
  });
}

export function SignalPanel({
  drawing: d,
  index,
  select,
  update,
}: {
  drawing: Drawing;
  index: number;
  select: (i: number) => void;
  update: (signals: Signal[]) => void;
}) {
  const items = d.signals ?? [],
    s = items[index];
  const blocks = [
    ...new Set(d.segments.flatMap((seg) => (seg.block ? [seg.block] : []))),
  ];
  const switches = d.turnouts ?? [];
  function patch(fields: Partial<Signal>) {
    update(items.map((v, i) => (i === index ? { ...v, ...fields } : v)));
  }
  return (
    <>
      <h2>Signals</h2>
      <p>
        {blocks.length
          ? "Choose New signal and tap the plan to place it. Tap a signal to edit it, then tap empty space to move it."
          : "Assign a block to track before placing a signal."}
      </p>
      <label>
        Selected signal
        <select
          value={s ? index : -1}
          onChange={(e) => select(Number(e.target.value))}
        >
          <option value={-1}>New signal</option>
          {items.map((v, i) => (
            <option value={i} key={i}>
              {v.name}
            </option>
          ))}
        </select>
      </label>
      {s && (
        <>
          <label>
            Signal name
            <input
              maxLength={48}
              value={s.name}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            Protected block
            <select
              value={s.block}
              onChange={(e) =>
                patch({
                  block: e.target.value,
                  next: s.next === e.target.value ? undefined : s.next,
                })
              }
            >
              {!blocks.includes(s.block) && (
                <option disabled value={s.block}>
                  Missing · {s.block}
                </option>
              )}
              {blocks.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </select>
          </label>
          <label>
            Following block
            <select
              value={s.next ?? ""}
              onChange={(e) => patch({ next: e.target.value || undefined })}
            >
              <option value="">None · two aspects</option>
              {s.next && !blocks.includes(s.next) && (
                <option disabled value={s.next}>
                  Missing · {s.next}
                </option>
              )}
              {blocks
                .filter((b) => b !== s.block)
                .map((b) => (
                  <option key={b}>{b}</option>
                ))}
            </select>
          </label>
          <label>
            Required turnout
            <select
              value={s.turnout ?? ""}
              onChange={(e) =>
                patch({
                  turnout: e.target.value || undefined,
                  position: e.target.value ? "normal" : undefined,
                })
              }
            >
              <option value="">None</option>
              {s.turnout && !switches.some((t) => t.name === s.turnout) && (
                <option disabled value={s.turnout}>
                  Missing · {s.turnout}
                </option>
              )}
              {switches.map((t) => (
                <option key={t.name}>{t.name}</option>
              ))}
            </select>
          </label>
          {s.turnout && (
            <label>
              Required position
              <select
                value={s.position}
                onChange={(e) =>
                  patch({
                    position:
                      e.target.value === "normal" ? "normal" : "reverse",
                  })
                }
              >
                <option value="normal">Normal</option>
                <option value="reverse">Reverse</option>
              </select>
            </label>
          )}
          <Button
            onClick={() => {
              update(items.filter((_, i) => i !== index));
              select(-1);
            }}
          >
            Remove signal
          </Button>
        </>
      )}
      <p>
        Simulation only. Unsaved plans show Stop. Save and set readings in
        Blocks. A following block adds Approach when only the protected block is
        confirmed clear.
      </p>
    </>
  );
}
