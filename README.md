# RailRuntime local server

Run a model railroad from a browser on your local network. Catalog equipment, draw the track plan over a reference image, dispatch freight and drive simulated trains. The Go server embeds a React and TypeScript interface built with Vite and Tailwind. PostgreSQL stores one railroad per database.

**0.1.0-alpha candidate.** This is a simulator. The cab, emergency stop, signals and turnout controls have no connection to physical equipment. Installation requires dependencies or images. Normal operation needs no cloud account or internet connection.

[Run the readiness checks](docs/readiness.md) for route decisions, host firmware, changed pickups and offline recovery.

With a matching protocol checkout, [try a decoder handoff](docs/bench.md#drive-from-the-web-throttle) between a browser and a simulated handheld.

Configure [handheld inputs over USB](docs/bench.md#handheld-inputs-over-usb) with the throttle simulation image.
[Link a virtual handheld](docs/bench.md#link-a-virtual-handheld) to the same simulated locomotives as the web throttle.

Run a [two-hopper coal extra](docs/operations.md#train-manifests) with a shared switch list and crew handoff, or [plan a multi-stop local](docs/operations.md#local-switch-list) before coupling the first car.

Track [railroad revenue, costs and profit](docs/operations.md#railroad-finances) per economy and operating session.
[Compare completed sessions](docs/operations.md#compare-sessions) by delivery pace and operating profit.

Set [recurring customer contracts](docs/operations.md#customer-contracts) with simulated deadlines and optional late discounts.

Work [empty car requests](docs/operations.md#empty-car-requests) to supply industries before loading.

Set [siding capacity and handling spots](docs/operations.md#siding-capacity-and-handling-spots) to limit new freight assignments and share industry tracks.

Try [signal enforcement](docs/operations.md#signal-enforcement) on a test train to rehearse restricted speed, stops and clearance recovery.

Configure [automatic block signals](docs/operations.md#simulated-signals) and inspect the reason for each aspect in Dispatcher.

Connect a [local hub process](docs/operations.md#local-hub-process) to simulate point feedback and section readings from another terminal. Run the [hub failure rehearsal](docs/alpha.md#hub-failure-rehearsal) to check two hubs during a connection loss.

See [Live operations](docs/operations.md#live-operations) to compare layout cabs and bound decoder benches by roster locomotive.

Open **History** on a locomotive in Roster or Live operations to review [control changes, decoder reports and recorded movements](docs/operations.md#locomotive-history).

Check [Fleet readiness](docs/bench.md#fleet-readiness) in Roster to compare service restrictions, commissioning evidence and current simulator conditions.

Set up [virtual layout hubs](docs/operations.md#virtual-layout-hubs) in Devices to rehearse outages and recovery. [Saved wiring](docs/operations.md#saved-wiring-and-recovery) survives plan edits and server restarts. Review and reconnect the hubs before operation.

Try [occupancy sensor faults](docs/operations.md#occupancy-sensor-rehearsal) and [turnout delays](docs/operations.md#turnout-feedback) in Dispatcher with the Pine Ridge & River demo.

## Start locally

From the repository root with Docker Compose v2 and OpenSSL, generate private credentials once and start the services.

```sh
test -f .env || (umask 077 && printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env)
grep -q '^RAILRUNTIME_PASSWORD=' .env || (umask 077 && printf 'RAILRUNTIME_PASSWORD=%s\n' "$(openssl rand -hex 24)" >> .env)
docker compose up --build -d
```

Open [localhost:8080](http://localhost:8080) and sign in as **admin** with the private `RAILRUNTIME_PASSWORD` from `.env`. Create your own railroad or try the demo below. Keep the database volume and credentials together when restarting. For a remote host use the [SSH and native installation guide](docs/install.md).

## Try Pine Ridge & River

After the first successful startup, **before creating a railroad**, run `scripts/railroad demo` and refresh the browser. For native installs set the PostgreSQL client variables including `PGDATABASE` and run `scripts/railroad --native demo`. The transaction refuses an existing railroad. Use a separate database for experiments. There is no reset button.

1. In **Overview**, find the Twin Peaks consist. In **Freight**, select **Generate orders** and try sending coal from Summit Mine to River Power using hopper 301. The economy starts paused on a fresh install.
2. In **Track layout → Blocks**, set the simulated sections to Clear. In a second browser session open **Dispatcher**.
3. In **Throttle**, select Locomotive PRR 77, take control, select North main, align and lock, then place the train. Apply speed and watch it move in Dispatcher. Mine spur conflicts with North main. South main is independent.
4. Try **Emergency stop**. Restarting clears simulated trains and locks and returns readings to Unknown. Recorded equipment locations and the plan persist.

For a [steel mill operating session](docs/operations.md#run-the-steel-mill-demo), choose `scripts/railroad demo steel` on an empty installation. Deliver coal and ore, then follow steel and finished parts through two factories and a warehouse.

[Locomotive profiles](docs/bench.md#locomotive-functions) customize eight button labels, visibility, toggles, timed pulses, simulated output assignments, brightness and lighting behaviors. Every installation includes Default, Steam, Diesel and Passenger presets. Choose a preset or shared template when adding or editing a locomotive in **Roster**. Select a separate [performance preset](docs/operations.md#performance-presets) to set speed limits and momentum for the layout simulator and exported handheld fleets. Open **Railroad → [Preset library](docs/operations.md#preset-library)** to search, create, combine, duplicate or manage all three types without claiming a locomotive. [Transfer presets as JSON](docs/operations.md#import-and-export-json) between installations. You can also save [custom performance templates and combined locomotive presets](docs/operations.md#shared-driving-templates) in the layout throttle. Apply a combined preset from the roster to copy both settings at once. Decoder function states are synchronized between the web throttle and the simulated handheld through authenticated telemetry.

## Guides

- [Use the operating workspace](docs/operations.md#operating-workspace) for pickup, switching instructions, layout throttle, crew handoff and delivery on one screen.

- [Run a two-operator freight rehearsal](docs/alpha.md#operating-session-rehearsal) with Chrome and a disposable database.

- [Follow a freight assignment](docs/operations.md#dispatch-a-carload) from the order to the layout cab and back.

- [Compare firmware reports and prepare USB updates](docs/bench.md#firmware-checks-and-usb-updates) on an isolated bench.
- [Rehearse board setup and compare wired identities](docs/bench.md#board-setup) from Devices.
- [Rehearse RFID sightings](docs/rfid.md) with a [live virtual reader](docs/rfid.md#watch-a-live-rehearsal) and compare each passage with a current consist.
- [Review automatic consist suggestions](docs/rfid.md#compare-a-passage-with-a-consist) in the RFID feed and at layout checkpoints.
- [Place RFID checkpoints on track](docs/rfid.md#place-a-checkpoint-on-track) and inspect recent sightings in the layout editor.
- [Run a simulated train past a reader](docs/rfid.md#run-a-train-past-a-reader) with Dispatcher or a layout cab.
- [Review equipment sightings](docs/rfid.md#review-equipment-sightings) in Roster and record a verified move.
- [Recover simulator history](docs/bench.md#offline-history) after a server outage.
- [Check fleet readiness](docs/bench.md#fleet-readiness) from the roster before a simulated operating session.
- [Review commissioning history](docs/bench.md#commissioning-history) under Roster → Maintenance to compare past simulated runs with current locomotive settings. New imports require the v2 bench. Existing v1 results remain in history.
- [Export a handheld fleet](docs/bench.md#offline-handheld-fleet) to run one to four roster locomotives offline and review simulated commissioning checks. Enable [automatic refresh](docs/bench.md#automatic-handheld-refresh) to cache roster edits.
- [Drive two to four simulated decoders together](docs/bench.md#web-decoder-consists) from the web throttle and check readiness for each locomotive.
- [Drive a saved consist](docs/bench.md#handheld-consists) with individual trim, reversal and radio fault controls.
- [Compare speed curves](docs/bench.md#speed-matching) and save per-locomotive calibration for individual layout cabs, the handheld simulator and web-controlled host decoders.
- [Pair, assign and monitor simulated locomotives](docs/bench.md) on the Devices page. [Enable browser driving and handheld handoff](docs/bench.md#drive-from-the-web-throttle) for selected host simulators.
- [Run the two-decoder handoff test](docs/bench.md#two-decoder-handoff-test) with a disposable PostgreSQL cluster.

- [Sites and layouts](docs/operations.md#sites-and-layouts) groups independent track plans by physical space. Overlay nested layouts in Site view.
- [Follow a supply chain](docs/operations.md#follow-a-supply-chain) across layouts and inspect shortages and active loads.
- [Set up a production recipe](docs/operations.md#production-recipes) to turn inbound materials into outbound freight.
- [Review industry accounts](docs/operations.md#industry-accounts) and set per-unit prices and production costs.
- [Review industry performance](docs/operations.md#industry-performance) for unbooked demand, production constraints, contract delays and recipe utilization.
- [Review dispatch suggestions](docs/operations.md#dispatch-suggestions) to prioritize booked loads and find unfilled demand.
- [Transfer freight between layouts](docs/operations.md#transfer-freight-between-layouts) with timed connections and local cars at each end.
- [Manage economies](docs/operations.md#manage-economies) to share industry demand between layouts, run independent clocks or leave a layout outside the simulation.
- [Operator guide](docs/operations.md) covers layout editing, cab controls, sessions, accounts and freight.
- [Installation and recovery](docs/install.md) includes native builds, upgrades, backups and rollback.
- [Verification](docs/verification.md) describes automated checks and [manual scenarios](docs/checklist.md).
- [Architecture](ARCHITECTURE.md), [HTTP API](api/openapi.yaml) and [device boundary proposal](docs/device-boundary.md) describe integration points.
- [Roadmap](ROADMAP.md) and [alpha review](docs/alpha.md) cover scope, limitations and remaining checks.

See the [contribution guide](https://github.com/railruntime/.github/blob/main/CONTRIBUTING.md).

## License

[![License: AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-blue.svg)](LICENSE)

The Go server, web client, server API description, migrations, scripts and tests are licensed under [GNU AGPL version 3 only](LICENSE) (`AGPL-3.0-only`). If you modify the program and let users interact with it remotely, prominently offer them the corresponding source for that version over the network at no charge. See [distribution notes](docs/licensing.md).

General documentation, including this README, is [CC BY-SA 4.0](LICENSES/CC-BY-SA-4.0.txt). Third-party materials retain their own terms. See the [brand policy](https://github.com/railruntime/branding/blob/main/BRAND_USAGE.md) for names and marks.
