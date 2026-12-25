# Server roadmap

## Current focus

- [x] Export a [linked virtual handheld fleet](docs/bench.md#link-a-virtual-handheld) for bidirectional control transfers.
- [x] Edit [handheld inputs over USB](docs/bench.md#handheld-inputs-over-usb) and verify the saved record with a simulated serial device.
- [ ] Verify USB resets and flash persistence on a real handheld.
- [x] Run a [multi-order train manifest](docs/operations.md#train-manifests) with grouped stops, parallel handling, crew handoff, setout and restart checks.
- [x] Save a [local switch list](docs/operations.md#local-switch-list) before coupling and rehearse mixed pickups, delivery and empty setout across a restart in the browser.
- [x] Show [car limits and named handling spots](docs/operations.md#siding-capacity-and-handling-spots) and warn when a local would exceed capacity.
- [x] Check pickup and delivery space when generating freight manually or on clock advances. Include shipments between layouts.
- [x] Generate [empty car requests](docs/operations.md#empty-car-requests) from off-site assignments and hand off loading after an empty setout.
- [x] Forecast linked production and [run a steel mill chain](docs/operations.md#run-the-steel-mill-demo) from raw materials through two recipes and four deliveries.
- [x] Schedule [recurring customer contracts](docs/operations.md#customer-contracts), dispatch earlier deadlines first and settle late discounts per car.
- [x] Track optional [railroad finances](docs/operations.md#railroad-finances) with delivery rates, session expenses and operating profit by economy.
- [x] Compare completed sessions across history pages by throughput and per-economy costs and profit.
- [x] Rehearse a changed pickup across restart with two accounts and suspend unreliable capacity estimates.
- [ ] Trial the mixed local with a crew on a physical layout and review siding capacity and recovery when a planned car moves.
- [x] Add optional [signal enforcement](docs/operations.md#signal-enforcement) to automatic test trains with configurable approach speed and recovery.
- [x] Calculate [automatic block and route signals](docs/operations.md#simulated-signals) on the server and explain live aspects in Dispatcher.
- [x] Rehearse [delayed throws, stuck points and sensor loss](docs/operations.md#turnout-feedback) in Dispatcher with separate requested and reported positions.
- [x] Exercise [delayed, intermittent, stuck and expired occupancy reports](docs/operations.md#occupancy-sensor-rehearsal) from operator inputs and simulated trains.
- [x] Assign [virtual hubs](docs/operations.md#virtual-layout-hubs) per layout and rehearse heartbeat loss, restart, report replay and manual route recovery.
- [x] Persist [virtual hub wiring](docs/operations.md#saved-wiring-and-recovery) by layout with stable turnout and detector identities. Require review when coverage or leg assignments change.
- [x] Pair a [local simulator process](docs/operations.md#local-hub-process) and verify separate acknowledgement, point feedback and session loss in Dispatcher.
- [x] [Exercise two external hubs](docs/alpha.md#hub-failure-rehearsal) through delayed acknowledgement, lost reply, isolated timeout and process replacement.
- [x] Compare seven [route decisions](docs/readiness.md#1-compare-turnout-decisions) against the standalone hub in a separate process.
- [ ] Review enrollment, hardware replacement and independent point feedback before connecting hardware.

- [x] Run a complete [workspace](docs/operations.md#operating-workspace) delivery with live crew handoff and compare results with the original multi-page rehearsal.

- [x] Open the assigned consist from Freight and follow live switching steps in its layout cab.

- [x] Show advisory bench readiness across Roster, Live operations and Throttle. Include maintenance, current commissioning evidence, confirmed settings and active faults.

- [x] Combine per-locomotive control, simulator, movement, maintenance and commissioning history.
- [x] Reconcile bounded host journal pages across outages and separate stale settings, assignments and clock conflicts.
- [x] Register checkpoints, replace roster tags and review [simulated RFID passages](docs/rfid.md) independently of movements.
- [x] Compare sightings with a selected consist revision and flag unobserved members, unexpected equipment and unknown tags for review.
- [x] Suggest current consists using distinct equipment matches, flag single matches as tentative and leave ties for manual review.
- [x] Show incoming virtual reader passages, receipt delays and pause controls on the RFID page.
- [x] Anchor RFID markers to the selected layout’s rails and inspect recent simulated reads without changing block occupancy.
- [x] Generate RFID windows from simulated cab and test train crossings in either direction, independently of detection and route release.
- [x] Show equipment sighting history, flag discrepancies and recheck RFID evidence before recording operator-verified moves.
- [ ] Evaluate storage wear, clock trust and retention before physical device trials.

- [x] Share read-only locomotive state across Roster, Live operations and Throttle while preserving independent layout and decoder control.

- [x] Identify simulated peers and browser controllers, reserve transfers for a requester and restrict interrupted web sessions to stop.
- [x] Rehearse persistent handheld revocation and restoration on a journaled host simulator.
- [ ] Review physical gateway enrollment and controller revocation with the protocol and firmware projects.

- [x] Validate named v2 commissioning checks, independently recompute speed expectations and exclude future-dated evidence.

- [x] Share single-locomotive limits, momentum and speed curves across layout cabs and host benches. Require confirmation before web motion.
- [x] Apply per-unit trim, direction, curves and braking in layout consists. Keep route speed nonzero until every member stops.

- [x] Summarize simulated commissioning across the fleet with status filters and direct access to reports.
- [x] Store simulated commissioning reports and compare settings per locomotive.
- [ ] Define separate physical verification records after isolated board tests.

- [x] Export a single locomotive for [simulated commissioning](docs/bench.md#offline-handheld-fleet).

Stabilize the [0.1.0-alpha candidate](docs/alpha.md) for local simulation. The [implemented feature checklist](docs/checklist.md) covers roster, operations, layout, economy and simulated control.

- [x] Exercise native startup, recovery and two-browser simulated operation on PostgreSQL 19.
- [x] Verify native installation and recovery on loopback only, including browser edits on the restored copy.
- [ ] Confirm clean installation and container replacement on a Docker host.
- [x] Rehearse a [two-operator coal delivery](docs/alpha.md#operating-session-rehearsal) with a claimed load, handoff and two server restarts.
- [ ] Collect feedback from a longer human operating session. Evaluate longer switching lists, multiple jobs on the same train and the mobile layout while switching.

## Sites and layouts

- [x] Group independent plans by physical site, overlay saved plans at real offsets and isolate simulated routes, trains and detectors.
- [x] Let layouts share an economy, join separate economies or remain unassigned. Each economy controls its clock, stock changes, freight planner, handling deadlines and receipts.
- [x] Model freight transfers explicitly between disconnected layouts. Keep simulated travel separate from confirmed physical placement.
- [x] Visualize suppliers, customers, available stock and active freight across layouts.
- [x] Link inputs and outputs at an industry with one configurable production recipe.
- [x] Record sales, production costs, purchases and transfer fees per industry on delivery.
- [x] Measure enabled recipe runtime and surface industry constraints, unbooked demand and contract delivery history.
- [x] Rank booked loads and unbooked demand by contract deadlines, production constraints and projected stockouts.

## Next integration

- [x] Compare installed diagnostic firmware reports and prepare manual application-only update commands for the two supported chip targets.
- [x] Run both firmware host simulations at their common protocol pin and exercise 20 desktop handoff cycles.
- [ ] Verify version reporting, board reset and storage retention on actual development boards before recommending an update procedure.

- [x] Export an ordered roster snapshot for the [offline handheld simulator](docs/bench.md#offline-handheld-fleet). Live multi-peer control remains open.
- [x] Refresh saved handheld settings over a read-only connection and support offline restart.
- [x] Apply speed limits and momentum in roster-based handheld simulations and graph local speed alongside demand.
- [x] Export and refresh saved [handheld consists](docs/bench.md#handheld-consists) with ordered powered units, orientation and trim.
- [x] Compare steady speeds for both directions and store per-locomotive calibration for simulated handheld fleets.
- [x] Add read-only two-console identity checks, local identity files and board-free rehearsal to [Devices](docs/bench.md#board-setup).
- [ ] Check both USB consoles on isolated boards, including port changes, persistence after restart and radio verification expiry.

- [x] Show per-unit readiness and coordinate [web decoder consists](docs/bench.md#web-decoder-consists) with trim, reversal, shared toggles and group stop requests.
- [x] Exercise two through four independent host simulators with asymmetric stop loss and offline journal replay.
- [ ] Measure uneven latency and longer concurrent sessions before hardware trials.
- [x] Exercise repeated browser and handheld handoffs on two simulated decoders. Drop a stop acknowledgement, interrupt the server and reconnect. Verify local watchdog behavior, require a fresh claim before motion resumes and check that the other locomotive retains its own control state. See the [decoder bench guide](docs/bench.md#two-decoder-handoff-test).

The web throttle and simulated handheld now share eight decoder-reported function states. Per-locomotive profiles synchronize labels, enabled slots, pulse durations, simulated output assignments, directional lighting, flashing and alternating pairs on web-enabled host benches. The roster and both throttle editors support built-in presets and reusable templates stored in PostgreSQL. Independent locomotive performance presets are available in the roster and layout throttle. The shared library supports custom performance templates and complete locomotive presets with independent copies. The dedicated Preset library lets operators and administrators manage all three types independently of throttle ownership. JSON export and reviewed, insert-only imports support all three types. Hardware provisioning remains open.

Administrator pairing records the identity and optional name of each authenticated simulator before roster assignment. Radio discovery, hardware key enrollment and factory reset remain open. The [Devices page](docs/bench.md) monitors multiple simulated locomotives with separate signed observations, roster bindings and per-device histories. The [web throttle](docs/bench.md#drive-from-the-web-throttle) can claim a host simulator and pass control back to its simulated handheld. Exercise longer sessions and review handoff policy before any physical control work.

## Later possibilities

- [ ] Revisit optional economic events after operating sessions reveal which disruptions would be useful. Candidates include temporary factory shutdowns, demand surges, seasonal production changes and transfer delays.

Use operating feedback to prioritize additional dispatch features. Measure physical reader reliability before considering live checkpoint ingestion. Keep dates and ordering flexible across the [ecosystem roadmap](https://github.com/railruntime/architecture/blob/main/ROADMAP.md).
