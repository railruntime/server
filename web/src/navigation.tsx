import { useEffect, useRef, useState } from "react";
import {
  PanelsTopLeft,
  RadioTower,
  Cpu,
  Radio,
  Gauge,
  History,
  BookOpen,
  Timer,
  Clock3,
  Container,
  Factory,
  ScanLine,
  LayoutDashboard,
  LogOut,
  Menu,
  ClipboardList,
  Library,
  Settings2,
  TrainFront,
  Waypoints,
  X,
} from "lucide-react";

const groups = [
  {
    title: "Operations",
    items: [
      ["Overview", LayoutDashboard],
      ["Workspace", PanelsTopLeft],
      ["Dispatcher", RadioTower],
      ["Live operations", Radio],
      ["Throttle", Gauge],
      ["Sessions", Timer],
      ["Movements", BookOpen],
      ["Consists", TrainFront],
      ["Freight", Container],
    ],
  },
  {
    title: "Railroad",
    items: [
      ["Roster", ClipboardList],
      ["Preset library", Library],
      ["Track layout", Waypoints],
      ["RFID", ScanLine],
      ["Industries", Factory],
      ["Economy", Clock3],
    ],
  },
  {
    title: "System",
    items: [
      ["Devices", Cpu],
      ["Activity", History],
      ["Settings", Settings2],
    ],
  },
] as const;
export type Page = (typeof groups)[number]["items"][number][0];
const href = (page: Page) => "#/" + page.toLowerCase().replaceAll(" ", "-");
function current(): Page {
  for (const group of groups)
    for (const [name] of group.items)
      if (location.hash === href(name)) return name;
  return "Overview";
}
export function navigate(page: Page) {
  location.hash = href(page);
}
export function usePage() {
  const [page, update] = useState(current);
  useEffect(() => {
    function changed() {
      update(current());
    }
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  return page;
}

type Identity = import("./accounts").Identity;
export function canVisit(role: Identity["role"], page: Page) {
  if (role === "viewer")
    return (
      page === "Dispatcher" ||
      page === "Live operations" ||
      page === "Throttle" ||
      page === "Overview" ||
      page === "Sessions" ||
      page === "Movements"
    );
  return (
    role === "admin" ||
    (page !== "Settings" && page !== "Activity" && page !== "Devices")
  );
}
type Props = {
  identity: Identity;
  connection: import("./live").Connection;
  railroad: string;
  page: Page;
  signOut: () => void;
  saving: boolean;
};
export function Navigation({
  identity,
  connection,
  railroad,
  page,
  signOut,
  saving,
}: Props) {
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => drawer.current?.close();
  useEffect(() => {
    const wide = matchMedia("(min-width: 64rem)");
    wide.addEventListener("change", close);
    return () => wide.removeEventListener("change", close);
  }, []);
  useEffect(() => {
    close();
    document.title = page + " · " + railroad + " · RailRuntime";
    return () => {
      document.title = "RailRuntime · Railroad operations";
    };
  }, [page, railroad]);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.getElementById("workspace")?.focus({ preventScroll: true });
  }, [page]);
  const brand = (
    <div className="flex items-center gap-2 text-xl font-bold tracking-tight">
      <img src="/mark.svg" width="31" alt="" />
      <div>
        Rail<span className="text-signal">Runtime</span>
      </div>
    </div>
  );
  const contents = (
    <div className="flex min-h-full flex-col">
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        {brand}
        <button
          className="lg:hidden"
          aria-label="Close navigation"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div className="mx-5 border-y border-white/15 py-4 text-[15px] font-semibold wrap-anywhere identity">
        {railroad}
        <div className="mt-1 text-xs font-normal text-mist">
          {identity.username} · {identity.role}
        </div>
      </div>
      <nav aria-label="Main" className="px-3 pb-5">
        {groups
          .filter((group) =>
            group.items.some(([name]) => canVisit(identity.role, name)),
          )
          .map((group) => (
            <div key={group.title}>
              <div className="mt-6 mb-2 px-3 font-mono text-[11px] font-semibold tracking-[.14em] text-mist uppercase">
                {group.title}
              </div>
              {group.items
                .filter(([name]) => canVisit(identity.role, name))
                .map(([name, Icon]) => (
                  <a
                    key={name}
                    href={href(name)}
                    aria-current={name === page ? "page" : undefined}
                    onClick={(event) => {
                      if (saving) {
                        event.preventDefault();
                        return;
                      }
                      close();
                      if (name === page) window.scrollTo(0, 0);
                    }}
                    className="flex min-h-11 items-center gap-3 rounded-sm border-l-3 border-transparent px-3 text-[15px] font-medium text-slate-200 no-underline hover:bg-white/8 aria-[current=page]:border-signal aria-[current=page]:bg-white/12 aria-[current=page]:font-semibold aria-[current=page]:text-white"
                  >
                    <Icon size={18} aria-hidden="true" />
                    {name}
                  </a>
                ))}
            </div>
          ))}
      </nav>
      <div className="mt-auto">
        <div
          className="h-16 bg-[url(/valley.svg)] bg-cover bg-center opacity-80"
          aria-hidden="true"
        />
        <div className="flex items-center justify-between px-4 py-2 text-xs text-mist">
          <div className="flex items-center gap-2" aria-live="polite">
            <div
              className={
                connection === "Live"
                  ? "size-2 rounded-full bg-emerald-400"
                  : "size-2 rounded-full bg-signal"
              }
            />
            {connection}
          </div>
          <button disabled={saving} onClick={signOut}>
            <LogOut size={16} />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
  return (
    <>
      <a
        className="skip"
        href="#workspace"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("workspace")?.focus();
        }}
      >
        Skip to content
      </a>
      <aside className="rail sticky top-0 hidden h-dvh overflow-y-auto lg:block">
        {contents}
      </aside>
      <header className="rail sticky top-0 z-20 flex items-center justify-between px-4 py-2 lg:hidden">
        {brand}
        <button
          aria-haspopup="dialog"
          onClick={() => drawer.current?.showModal()}
        >
          <Menu size={19} />
          Menu
        </button>
      </header>
      <dialog
        className="rail"
        aria-label="Navigation"
        ref={drawer}
        onClick={(e) => {
          if (e.clientX > e.currentTarget.getBoundingClientRect().right)
            close();
        }}
      >
        {contents}
      </dialog>
    </>
  );
}
