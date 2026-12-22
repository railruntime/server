import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { useChanges } from "./live";
import { request } from "./request";
import { Button, PageHeading, RefreshButton } from "./ui";

type Entry = {
  seq: number;
  at: string;
  actor: string;
  area: string;
  action: string;
  subject: string;
};
const areas = [
  "Accounts",
  "Economy",
  "Freight",
  "Layout",
  "Maintenance",
  "Movements",
  "Railroad",
  "Roster",
  "Sessions",
];
const date = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "medium",
});

export function Activity() {
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const [cursors, setCursors] = useState<number[]>([]);
  const [text, setText] = useState("");
  const before = cursors.at(-1);
  const query = new URLSearchParams({ area, q: search });
  if (before) query.set("before", String(before));
  function page(next: number[]) {
    setCursors(next);
    window.scrollTo(0, 0);
  }
  return (
    <>
      <PageHeading
        title="Activity"
        description="Saved changes across the railroad. Times are local to this device."
      />
      <section>
        <form
          className="grid items-end gap-3 sm:grid-cols-[1fr_10rem_auto]"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(text.trim());
            setCursors([]);
          }}
        >
          <label>
            Search activity
            <input
              type="search"
              placeholder="Username, action or item"
              value={text}
              maxLength={120}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <label>
            Area
            <select
              value={area}
              onChange={(e) => {
                setArea(e.target.value);
                setSearch(text.trim());
                setCursors([]);
              }}
            >
              <option value="">All areas</option>
              {areas.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <Button type="submit" variant="primary">
            <Search size={16} />
            Search
          </Button>
        </form>
        <Entries
          key={query.toString()}
          query={query.toString()}
          page={cursors.length + 1}
          older={(seq) => page([...cursors, seq])}
          newer={() => page(cursors.slice(0, -1))}
          latest={() => page([])}
        />
      </section>
    </>
  );
}

type Props = {
  query: string;
  page: number;
  older: (seq: number) => void;
  newer: () => void;
  latest: () => void;
};
function Entries({ query, page, older, newer, latest }: Props) {
  const [entries, setEntries] = useState<Entry[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const version = useRef(0);
  async function load() {
    const current = ++version.current;
    setBusy(true);
    try {
      const next = await request<Entry[]>("activity?" + query);
      if (version.current === current) {
        setEntries(next);
        setError("");
      }
    } catch (e) {
      if (version.current === current) setError((e as Error).message);
    } finally {
      if (version.current === current) setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, [query]);
  useChanges(
    ["activity", "simulation", "railroad", "freight"],
    () => {
      if (page === 1) void load();
    },
    busy,
  );
  return (
    <>
      <div className="my-4 flex flex-wrap items-center justify-between gap-2">
        <span className="meta">
          {page === 1 ? "Latest changes" : "Page " + page}
        </span>
        {page === 1 ? (
          <RefreshButton disabled={busy} onClick={() => void load()} />
        ) : (
          <Button onClick={latest}>Back to latest</Button>
        )}
      </div>
      {error && (
        <p role="alert">
          {error} <Button onClick={() => void load()}>Retry</Button>
        </p>
      )}
      {!entries && !error && <p>Loading activity…</p>}
      {entries?.length === 0 && (
        <p role="status">
          {page === 1 ? "No matching activity." : "No older activity."}
        </p>
      )}
      <ol aria-label="Activity log" className="m-0 list-none p-0">
        {entries?.map((row) => (
          <li
            key={row.seq}
            className="border-0 border-b border-solid border-slate-200 grid items-baseline gap-x-4 gap-y-1 py-3 text-sm wrap-anywhere md:grid-cols-[12rem_8rem_6rem_1fr]"
          >
            <time
              className="text-xs text-slate-600 tabular-nums"
              dateTime={row.at}
            >
              {date.format(new Date(row.at))}
            </time>
            <strong>{row.actor}</strong>
            <span className="text-xs font-semibold text-slate-600">
              {row.area}
            </span>
            <span>
              {row.action} {row.subject}
            </span>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        {page > 1 && <Button onClick={newer}>Newer changes</Button>}
        {entries?.length === 50 && (
          <Button
            className="ml-auto"
            onClick={() => older(entries[entries.length - 1].seq)}
          >
            Older changes
          </Button>
        )}
      </div>
    </>
  );
}
