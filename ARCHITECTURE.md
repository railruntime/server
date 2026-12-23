# Local server architecture

The [stack decision](https://github.com/railruntime/architecture/blob/main/adr/0002-local-server.md) is accepted. The roster is the first implementation. Docker Compose deployment remains to be verified.

The [device boundary](docs/device-boundary.md) includes the [bench monitor and optional web throttle](docs/bench.md). Each configured simulator has a dedicated Go worker that verifies signed loopback observations independently of the economic clock. Bench observations never feed layout interlocking or occupancy. A separate decoder cab endpoint authorizes signed-in operators and administrators, checks the in-service binding under a database row lock and forwards one signed command at a time per request. It never renews in the background.

Administrator pairing records local approval for a configured simulator fingerprint after a fresh signed observation. A foreign key requires each roster binding to reference a pairing. Assignment and unpairing lock the pairing row to serialize concurrent changes. Existing bindings acquire a pairing at upgrade. Monitoring continues before pairing and after unpairing. A pairing grants no control lease and exchanges no credentials.

The host C++ simulator arbitrates both interfaces to a single paired cab. A browser actor is derived from the authenticated session, tab ID, device and equipment. An explicit offer and claim establish authority. Handoff needs a confirmed zero and a confirmed stop before a fresh offer. The simulator independently checks the actor and revision, runs the watchdog and retains local stop authority. The layout simulator's leases, functions, momentum and consist controls stay separate. See the [host command contract](https://github.com/railruntime/protocol/blob/main/reference/bench/README.md#browser-control-and-handoff).

## Runtime

    Browser — React and TypeScript
        │ Same origin, static assets, REST and WebSocket
        ▼
    Go server — HTTP handlers → roster operations → PostgreSQL
                                                     │
                                               Persistent volume

The UI uses React, TypeScript and Lucide icons. Tailwind CSS 4 runs at build time through Vite. The navigation and shared controls use its theme and utilities alongside feature CSS. Preflight is omitted to preserve native controls and existing form styles. Keep screen names and fragment links together in `web/src/navigation.tsx`. Hash routes work with the embedded file server without server-side URL rewriting.

Shared React controls live in `web/src/ui.tsx`. Use `PageHeading` for the screen title and optional actions, `Button` for primary, secondary and destructive actions, and `RefreshButton` for reloads. Buttons default to `type="button"`. Set `type="submit"` explicitly for form submissions. `MinutesField` shares the simulated-minute limits across the clock, freight and settings forms. Enable zero only for handling times. Keep domain-specific interactions such as schematic nodes in their feature modules.

Vite builds the browser assets. Go embeds and serves them locally, including styles and fonts. Docker Compose starts the server and PostgreSQL. Keep the database internal to the Compose network. Keep the server on loopback. The built-in admin signs in with the environment password. The Go process holds revocable session tokens in memory. No session survives a restart.

## One request through the application

1. The operator adds hopper 0204. React sends a JSON request following the OpenAPI contract.
2. The Go roster operation validates the fields, checks the railroad, assigns an ID and saves the record in a PostgreSQL transaction.
3. After commit the API returns the saved record. React prepends the returned record to the roster. Reloading the page repeats only the read.
4. Invalid input returns a field error and leaves the form populated. Failed writes roll back.

## Data to keep

| Record | Proposed fields | Reason |
|---|---|---|
| Railroad | UUID, name | The first screen manages one railroad. An explicit owner keeps its roster together. |
| Equipment | UUID, railroad ID, type, road number, reporting mark, manufacturer, classification and notes | One roster can show locomotives and freight cars together. Keep road numbers as text so 0204 stays intact. |

Start with a required type such as locomotive or hopper. Allow the road number to recur on different equipment. Use the UUID in links and references. Enforce ownership with a PostgreSQL foreign key. Leave tags, positions and assignments out of the first schema.

## Code organization

- `cmd/railruntime/` starts the server and coordinates shutdown.
- `internal/roster/` owns railroad and equipment operations and persistence.
- `internal/httpapi/` maps requests and responses to the contract in `api/openapi.yaml`.
- `migrations/` tracks PostgreSQL schema changes.
- `web/` holds the React and TypeScript project.

The demo uses Go’s standard HTTP library, pgx and an embedded idempotent SQL schema. Roster bindings use a transaction that locks the target locomotive and checks ownership across configured devices. Other operations can use single atomic SQL statements. Apply numbered, idempotent SQL scripts in order on startup. Existing records keep their UUIDs. Keep the handler layer thin so future device events can reuse operations without calling the web API.

## Local authorization

Migration 011 stores named accounts with a random 16-byte salt and PBKDF2-HMAC-SHA256 verifier per password (600,000 iterations). The reserved admin identity stays outside PostgreSQL. Older password-only requests select admin. Role and username come from the server session. The API permits only admin to manage accounts or write the railroad resource. Operators can write the remaining railroad data. Viewers can read operational data. These roles confer no hardware authority.

Credential checks and account edits serialize within one process. An edit invalidates that account's sessions and WebSockets. Requests already admitted can finish. Usernames cannot be renamed or reused through the API. Each manual movement stores the username in the same transaction as its position change. All members of a consist move receive the same attribution. A blank value preserves unattributed history. See Activity for the wider change history.

## Dispatcher

Dispatcher and Overview share the browser snapshot reader in `web/src/snapshot.ts`. The freight board returns session participants with the orders in one repeatable-read transaction. Its crew list reflects participation, including operators without active claims. The roster, layout, simulation and movement reads can represent slightly different moments. A failed refresh preserves the last complete snapshot. Simulation and freight notifications refresh only the economy and board unless a full retry is pending.

The dispatcher reuses the saved layout renderer and zoom controls. The step index is shared with Freight so handling deadlines and recorded positions drive the same next step. Order pins identify endpoints and recorded car positions. Freight endpoints do not infer routes or operate the simulated interlocking. The operator link opens the current freight record by order ID and the server still checks ownership on every action.

## Operating sessions

Migration 014 adds one shared active session and a history of closed sessions. The operating session ID is independent of each browser login. Operators and admins can start, join, include equipment and end sessions. Commands after start must target the current ID. Viewers have read access.

Session commands lock simulation for a consistent elapsed-minute reading, then lock the operating state row exclusively. Movement and delivery inserts acquire a shared lock on operating state through a trigger. The event, crew membership and equipment label snapshot commit together. A boundary waits for pending events, so a consist batch stays in one session. The session tables preserve equipment UUIDs and labels after roster deletion. Renaming an item leaves its first participation label intact.

The summary reads a repeatable snapshot. Distinct consist batch IDs count as single moves. Simulated duration uses the cumulative minute counter so calendar edits cannot rewrite elapsed time. Wall time includes downtime and depends on the host clock. Restoring a backup with an active session restores its original start time. Starting and ending sessions send the existing railroad notification. Clock, movement and freight updates refresh open summaries.

## Equipment maintenance

Migration 013 adds a separate service revision and current inspection schedule to equipment. Each service write locks simulation rows in ID order before the equipment row to serialize changes against freight generation. The current state, immutable service snapshot and admin activity entry commit together. Movement revisions and simulated time remain independent. A stale service revision returns 409. Dates use calendar arithmetic without timestamp conversion.

New consist members must be in service. Assembly locks equipment before checking membership, allowing out-of-service members to remain in an existing consist or be removed. Freight generation excludes unavailable cars for both manual and automatic planning. Recording existing operations remains possible. No hardware commands are involved.

## Activity

Migration 012 adds an admin-only activity feed. The Go activity package sets a transaction-local actor before a write, so pooled connections cannot pass the previous username to another request. Background processing uses the reserved `@system` label. Database triggers copy specific display fields on inserts, updates and deletes. Manual clock commands add an explicit entry in their transaction. If recording fails, the change rolls back. This includes worker-generated freight assignments.

Movement inserts cover position changes. Equipment updates limited to position and revision skip the roster trigger. Routine stock accrual and handling transfers skip the quantity-only inventory update path in the log. Freight stages capture handling instead. Account changes notify admin subscribers only. Other changes use the existing WebSocket topics.

Entries sort by descending sequence with an exclusive cursor. Concurrent transactions may commit out of sequence. Refresh the first page to see newly committed changes. This is a local change history, with no tamper protection against database administrators. Direct SQL outside application transactions is outside its scope. Retention remains open.

## Browser updates

One signed-in tab opens one read-only WebSocket at `/api/updates`. The Go process signals successful API mutations and committed simulation ticks to its own subscribers. Other server processes and direct database writes do not publish to this channel. Each subscriber has one pending message. Different topics coalesce into `all`. The messages carry no records, commands or occupancy guarantees. HTTP reads and revision checks remain authoritative.

The first message requests a full refresh. Visible tabs merge notifications over 100 ms, refetch on return to the tab and reconcile every minute. During an outage they poll every ten seconds and retry the connection with a delay growing from one to thirty seconds. No event log or replay is required.

The handshake compares Origin with the scheme and Host received by Go. A proxy must support WebSocket upgrades and preserve the host and scheme. TLS termination with plain HTTP upstream fails this check and uses polling. Session expiry and logout close the subscription.

## Firmware identification

The Firmware view requests only `RR VERSION` from a user-selected serial port or accepts a pasted boot report. The browser compares two snapshots locally. Protocol equality is a conservative source compatibility check independent of application revisions and chip models. The reports are self-declared and have no effect on pairing, authorization or roster configuration.

The update guide uses a fixed set of roles, targets and image profiles. The developer builds against the firmware repository’s protocol pin and writes the application manually from a local terminal. The server receives no binaries or serial data and never initiates a firmware write.

## Wired board inspection

Devices uses optional Web Serial access on the browser computer. The pairing diagnostic adapter sends only `RR INFO` and compares role, logical ID, station address and reciprocal peer reports. It ignores boot messages before querying both consoles. The optional identity file is compatible with the local pairing utility. Only the user can select ports and import or save a file. No serial data or identity file is sent to the server.

The local utility retains responsibility for pairing and revocation. The browser has no key provisioning path. Wired identities are separate from the server's simulator fingerprints, and a successful check creates no roster binding or control lease.

## Browser throttle simulator

The Go server keeps one virtual cab per selected locomotive in memory. PostgreSQL supplies roster eligibility and an optional eight-slot JSONB profile on the equipment row. A null profile loads the original four buttons plus four disabled slots. Slot order is part of the browser API and does not assign decoder outputs. Active bits and independent pulse deadlines stay in memory. Commands and renewals check locomotive type and service status. A failed eligibility check releases the cab. Database outages prevent renewal. Emergency stop on an existing cab bypasses the roster query. There is no hardware transport, physical feedback, position update or persisted throttle history.

A driver is identified by a signed-in session and a random ID generated each time the browser mounts a cab. The ID separates tabs sharing a cookie. Authorization still comes from the session. The simulator serializes changes under a mutex and checks the last observed revision. Driver heartbeats, requester check-ins, a driver’s stop and an operator’s emergency stop can bypass revision checks. Open release makes a stopped cab available to any eligible operator.

A directed handoff reserves a single pending request per cab for up to 30 seconds. A visible requester sends `wait` every two seconds. Six seconds without a check-in or a revoked session expires the request. Check-ins never extend the driver lease. Requests and cancellations tolerate unrelated speed or function changes within the same handoff revision. Approval and decline require the current cab revision, so an old approval cannot accept a replacement request.

Approval checks the current driver, the requesting session and tab, both speeds, link status and emergency state under the simulator mutex. It clears function outputs and switches the driver and lease without detaching consist members. Only the driver sees the requester name. The requesting tab can see the last outcome until another decision or claim replaces it. Requests are process-local and never appear in the public monitor feed.

Only a stopped driver with the emergency latch cleared can save a validated profile. The server reserves the cab during the write, dropping the simulator mutex so other cabs, emergency stops and lease expiry continue. A successful save clears all active bits and publishes a throttle notification. The single server process owns the live profile after first use. Direct database edits require a restart.

The optional equipment column `throttle_performance` stores a percentage ceiling and separate linear acceleration and braking rates in percentage points per second. Momentum is opt-in. Without a saved profile the maximum is 100, acceleration 10 and braking 20. The Go simulator advances whole speed points from elapsed real time on reads, commands and the 200 ms timer. A target change in the same ramp direction preserves fractional progress. A normal stop targets zero. Emergency stop, loss of control and link failure clear both readings immediately. These numbers do not model physical speed or stopping distances.

Command revisions stay stable during a ramp. A separate increasing frame counter orders speed snapshots within one revision so an older HTTP response cannot rewind the display. Only the current driver can configure performance while actual and requested speeds are both zero. Saving either profile writes both settings together. Live targets and speed are never restored on startup.

A visible driver renews every two seconds. A six-second wall-clock lease expires independently of the economy clock. The server checks deadlines and session revocation on access and every 200 ms. Loss clears speed, functions and ownership. A latched emergency survives release and link restoration within this process. WebSocket notifications prompt fresh reads. Observers also refresh every five seconds. No commands are replayed on reconnect.

Cab Mode is a modal view within the existing throttle component. Selection, controller ID, lease renewal, draft target and command handling stay in the parent. The browser can decline native fullscreen without disabling the viewport-sized dialog. The dial displays server snapshots and never runs a separate speed simulation.

## Live operations

A signed-in GET to `/api/throttle/live` copies one frame under the simulator mutex. It never creates a cab, renews control or queries the database. The server timer advances motion and expires leases. Active groups include projected members in roster order. Idle groups appear only for faults. The browser matches these process-local readings to the current roster and consist list, ignoring deleted IDs and suppressing duplicate member rows. Roster and simulator updates are separate reads.

Throttle and railroad notifications trigger refreshes. A visible monitor also reconciles every five seconds. Concurrent requests coalesce to one pending refresh, and failed reads retain the last successful frame with a warning. Browser connectivity is separate from simulated link status.

## Simulated consist control

The consist record keeps facing and trim keyed by equipment UUID. Unspecified members face front with zero trim. The throttle reads ordered locomotive members from PostgreSQL, skipping cars. It checks availability and claims every member under the simulator mutex. Each member points to the group cab while claimed. Individual reads project the group state, and individual drive commands are rejected. Emergency stop from a member reaches the group without a database lookup. Group functions use only the first locomotive's profile.

A single speed ramp keeps the group together. Each unit scales the group percentage by (100 + trim) / 100, rounded to the nearest percentage point with a minimum moving output of one. Its direction combines group direction and facing. The group limit is the largest setting up to 100 that respects every unit's ceiling. The slowest adjusted acceleration and braking among momentum-enabled units govern the shared ramp. This is a simulator convention, with no claim of physical speed matching.

A successful consist edit or disband invalidates the group lease. Normal commands and renewals recheck locomotive eligibility and composition. Release, simulated link loss and timeout clear all member outputs. Emergency state transfers to members on detach. A disconnected group must reconnect before another claim. Throttle activity never changes recorded positions or sends hardware packets. Only an explicitly placed cab generates simulated detector transitions.

## Future device operation

Browser and handheld control of the same physical engine remains proposed. Agree on command authority, explicit handoff, acknowledgement and loss behavior with the protocol, hub and decoder projects before introducing a device adapter. A standalone handheld must work without the server. Embedded emergency stopping and link-loss protection must remain independent of this simulator.

Give device sessions their own lifecycle. Bound telemetry queues and define how overload is reported before accepting live traffic. A browser disconnect should only remove its subscription.

Keep simulation time independent of wall time and embedded watchdogs. Persist simulated progress alongside economic changes in one transaction so a restart cannot apply a completed tick twice. Test pause, resume and interrupted updates when that workflow is introduced.

## First implementation check

Create a railroad, add a locomotive and a hopper, reject a blank road number, refresh and restart. Verify the same two IDs, names and road numbers in a fresh browser session and a database test. Run the test against a newly migrated database. Check that no page fetches assets from the internet.

## Equipment photos

The equipment write accepts an optional base64 image and saves it in the same statement as the other fields. A missing photo field preserves the stored bytes. An empty string clears them. Roster responses include a photo version, and authenticated browsers fetch the original bytes separately on demand. Database backups include the images.

## Layout and recorded movements

Migration 024 moves the existing plan into the main layout at the Home site, retaining its revision and assigning all legacy locations to that layout. A site groups layouts with independent origins in inches. The site composite reuses the saved plans and one optional tracing image without merging their topology. Site and layout metadata have separate optimistic revisions from drawing changes.

The railroad-wide `GET /api/layout` snapshot contains sites, layouts and location membership. The browser binds plan, location, track and simulation requests to an explicit `layoutId`. Older requests default to `main`. The server checks pin ownership, track endpoints and location mutations against the selected layout. Movement history and location names remain railroad-wide.

Each layout has its own in-memory detector state, interlocking and simulated trains. The server ticks all active layouts, even when no browser is viewing them. Cab placement serializes checks across layouts so the same locomotive cannot be placed twice. Switching a view sends no throttle command.

Each layout stores one physical drawing as JSONB, a separate raster background as bytea and a revision counter. GET and PUT at `/api/layout/plan` exchange the full drawing and base64 image. Saving validates image data, bounds, segment shapes and referenced locations, then compares the revision in the same update. A conflict keeps the local draft. The `plan` topic refreshes read-only maps. An open editor loads changes explicitly to protect drafts.

The physical coordinate system uses inches from the upper left. Equal endpoints define shared drawing joints. Straight lines, circular arcs through three points and quadratic Bézier curves use the same geometry module and SVG renderer on every screen. Flex length uses 64 chords. Pin positions are keyed by operational location UUID. Removing a pin or drawing segment never moves equipment. The renderer ignores deleted location IDs and the editor removes their pins on the next save.

Operational locations no longer require grid coordinates. Legacy grid fields and track-link endpoints remain in the API, independent of the physical drawing. There is no automatic conversion from old diagrams. The physical drawing supports a simulated path trace only. It cannot establish electrical connectivity, occupancy, route clearance or turnout authority.

Turnouts live inside the revisioned physical plan. Within one drawing, segment index i has endpoints 2i and 2i+1. The UI shows one-based track numbers with A and B suffixes. The editor remaps endpoint references when splitting or deleting segments. Port numbers are local to the drawing and unsuitable as hardware identifiers.

A named route stores ordered entry ports in the physical drawing. The editor remaps these ports on split and removes affected routes on confirmed track deletion. The server validates consecutive exit and entry ports against direct connections and configured common-to-leg connections. It rejects repeated segments, invalid junctions and paths without a turnout. GET /api/layout/detection includes derived route settings. PUT /api/layout/route checks the revision and shared simulation version before applying the whole set under one lock. Alignment is derived from the current positions. The same operation locks the route even when the required positions already match. A release request retains those positions.

The in-memory interlocking derives route conflicts from shared segments, assigned blocks, turnouts and optional case-insensitive conflict groups. Crossings by geometry alone do not conflict. Acquisition and release both require clear assigned blocks. Unassigned track is rejected unless the route explicitly allows it. Detector updates remain possible while locked. Direct commands cannot move a locked turnout. Plan saves share the simulation mutex and reject active locks. After a save the revision advances before the mutex is released, invalidating pending requests against the previous drawing. Locks belong to the simulated railroad, survive browser disconnects and end on manual release, configured automatic release or process restart.

Automatic release uses the route's directed entry ports to derive an ordered list of (block, section) pairs. Adjacent repeats collapse. The server rejects noncontiguous repeats, incomplete coverage on the path and fewer than two sections. Each lock starts independent entry and clearance counters. Only changed detector readings advance them. Overlap mode additionally requires the next entry before a nonfinal clearance. Unexpected transitions or unknown readings within a protected block latch a fault until guarded manual release. Other blocks are ignored. The final clear event checks every protected block and drops the lock under the same mutex and snapshot version as the detector update. Positions are retained. No timer, RFID observation or equipment record advances the sequence.

POST /api/throttle/place binds a layout train to a stopped, owned forward cab on a clear locked route. Placement checks the controller tab and session without extending its lease. The layout worker samples the signed actual speed of the cab or consist, scaled by the configured inches per second at 100%. Member trims affect individual simulated outputs. Movement follows the group speed. Emergency, disconnected, expired and unowned cabs yield zero. The placement stays with the cab ID across driver changes.

Reverse travel unwinds the ordered detector events and faults automatic release. The backward boundary retains the first section and the forward boundary removes the train once its tail exits. Both boundaries zero the throttle speed and target. The layout mutex may call into the throttle simulator, but throttle commands release their mutex before acquiring the layout mutex. The controller heartbeat and emergency endpoint never wait on layout I/O.

The server indexes active trains by route name within a plan revision. The detector snapshot exposes a trains array ordered by the saved routes, replacing the singular train field. Automatic runs and cab placements share the same interlocking. Each placement reserves its cab ID and locomotive IDs until removal or completion, including when its control lease lapses. A changed consist membership or order stops movement of the original placement. One simulation mutex protects the shared version, detector transitions, locks and all train commands. Each tick advances every train independently. Pause, resume and removal address one route. There is no general collision detection for arbitrary geometry.

The worker shares one cached drawing across active runs and measures straight chords, circular arc lengths and quadratic flex lengths using the same 64 subdivisions as the editor. The leading end starts at the route entrance. Each detector entry is scheduled at its distance along the path and each clearance at its exit distance plus the train length. A dedicated 100 ms worker processes all crossed boundaries in distance order under the simulation mutex. These transitions use the same detector and release logic as manual changes. Pausing retains occupancy. Removing a train invalidates its occupied readings.

The detection snapshot carries distance to the front and total track length in inches. Detector transitions and commands increment the version. While moving, position updates also invalidate the snapshot roughly once per second without changing its command version. Browsers interpolate the directed SVG path between updates and use discrete positions for reduced motion. The visual car divisions are schematic. The independent test train runs at constant speed. Neither mode enforces signals or drives hardware.

The physical plan stores signal coordinates and references to named blocks and turnouts. The server rejects dangling references when saving. Reassign signals after renaming or deleting dependencies. Operators choose the protected and following blocks explicitly. Neither drawing proximity nor path tracing establishes a signal route. Shared maps and the Blocks panel derive aspects from matching-revision readings and live simulated positions. Other editor tools and path tracing preview the drawing's starting positions.

PUT /api/layout/turnout changes one named simulated position. It shares the detection snapshot's lock, version and invalidation topic, so a concurrent stale turnout or section write returns 409. The simulation initializes positions from the saved drawing at startup or on a plan revision change. Switching does not write PostgreSQL or reset readings. No aspect is persisted or sent to a device. Signal indications are independent of route locks and grant no movement authority.

Each segment in the PostgreSQL plan can reference one named block and one optional section within that block. Names group segments independently of connectivity, location pins and turnout positions. GET /api/layout/detection returns a snapshot. Operator PUT requests must match both plan revision and snapshot version. A mutex protects the single server's in-memory readings. Plan revision changes and restarts invalidate the readings. Clients refresh on detection events. An occupied section takes precedence over gaps. Clear requires complete coverage and every section clear. Equipment records and RFID observations never supply detector state.

The server groups endpoints by exact coordinate equality. Two ports connect directly. At three ports a named turnout pairs common with through (normal) or branch (reverse), blocking the other leg in both directions. Larger or unassigned junctions stop the trace. Crossings between endpoints create no joint. POST `/api/layout/trace` checks a draft drawing without its background image, walks directed ports until a stop or repeat and returns segment indices and the reason. This preview makes no database changes or live notifications. The simulator throttle and recorded equipment positions remain independent.

Each manual move locks the equipment row, checks its position revision, increments it and appends an observation in one PostgreSQL transaction. The empty location ID means unknown. The log keeps a snapshot of equipment and location names even after deletion. Corrections are new observations. Manual transfers can cross disconnected tracks. Neither the layout nor the journal proves occupancy, grants routes or sends hardware commands.

## Consists

A consist has a stable ID, a revision and an ordered list of equipment IDs. An equipment ID can appear in at most one consist. Assembly requires matching recorded positions, including an all-unknown group. It does not change any position. Disbanding deletes only membership and the consist definition.

The server serializes edits and group moves on the consist revision. One transaction updates all member positions and appends a row per member with a shared batch UUID, timestamp and snapshot of the consist name. A failed write rolls back the entire move. Individual moves and roster deletion require detaching the member first. No locomotive or minimum train length is required to record a group of cars.

## Industries and commodities

Each industry uses a layout location as its service point. Several industries can share a siding. A location named or typed as an industry is still just a location until an operator defines the business. Commodity UUIDs link producers and consumers independently of display names.

An industry edit replaces both commodity lists within one transaction. Revision checks reject stale changes. Deleting the industry removes its links while retaining its location and commodities. Referenced commodities and service points are protected. These definitions describe potential traffic without assigning cars, reserving routes or simulating inventory.

## Optional economy

Migration 025 converts the original singleton simulation into the default economy with ID `main`. Every existing layout initially points to that row. New layouts have nullable membership. The `industry_economy` view resolves membership through the service point and layout. Inventory remains attached to the industry. Orders and receipts store their originating economy explicitly. The API defaults to `main` when `economyId` is omitted.

Changing membership locks the layout and both clock rows in stable ID order. The operation requires paused clocks and checks for affected freight. A successful move invalidates inventory drafts in both economies. Railroad-wide operating sessions count time against the default clock and count work across economies. Shared roster maintenance, capacity and session changes coordinate with the planners by locking simulation rows in ID order.

One simulation row per economy serializes clock commands and inventory edits. A Go worker checks for completed simulated minutes while the server is running. The database wall clock supplies elapsed time. Pausing preserves partial minutes. A single transaction updates each enabled balance, the clock and its wall-time anchor. Default startup pauses at the last committed tick. With offline progression enabled, an already running clock catches up from that anchor. A paused clock never catches up.

Each industry input or output may have a separate inventory. Stock is kept in sixtieths of a unit so minute increments preserve three-decimal hourly rates exactly. Rates run independently by default. An industry may link selected inventories into one production recipe. A low consumer balance yields a suggested replenishment quantity. Automatic planning can reserve available cars on a clock advance. No hardware timing depends on simulation time.

## Freight assignments

A capacity represents compatibility between a specific car and commodity. The planner uses enabled flows at distinct service points within one economy. Cars recorded in other economies or unassigned layouts are excluded. Unlocated cars form a shared pool with a unique car reservation across economies. Each pass reserves one available car, bounded by capacity, unreserved supply and outstanding demand. Cars already spotted at the source take priority. Rechecking balances after each allocation prevents overbooking. This greedy policy makes no route or schedule guarantees.

Generation and transfers serialize on their economy row. Automatic planning defaults off. A monotonically increasing count of simulated minutes drives handling deadlines independently of calendar edits. The operator starts loading, confirms the load to debit the supplier, records movement, starts unloading and confirms delivery to credit the customer. Transactions couple each balance update to its stage change. Delivery archives a receipt and releases the car. A handling car blocks recorded moves for its entire consist. No freight action commands hardware.

## Supply chain view

The economy read transaction returns active orders, current transfer stages and net inventory quantities together. It applies the freight planner’s reservation rules before truncating to thousandths. Each order appears once, including while its cargo has no car. The web view matches opposite flows by commodity ID across distinct industries and locations. These are possible partners only. The view creates no assignments, paths or additional persistent graph.

## Production recipes

Membership belongs to inventory rows and follows their industry when its layout changes economy. Replacing the complete selection requires a paused clock and its current revision. A valid recipe includes at least one input and output with positive rates. Disabled members stop the group. Unlink a member before deleting it or setting a zero rate.

Within each clock transaction the server computes the whole minutes each input can supply and each output can store using exact numeric division of stock or headroom in sixtieths by its hourly rate. The smallest limit, capped by elapsed time, applies to all linked rows together. Blocked time is discarded. Manual advances, live ticks and startup catch-up use the same calculation before freight planning. Only inbound stock decreases and only outbound stock increases, preserving freight reservations. No materials teleport between industries.

## Industry accounting

The receipt is the accounting record. A delivery transaction updates inventory, removes the order and stores both industry IDs, the sale, production cost and the original transfer fee together. PostgreSQL rounds quantity times each producer rate to cents per order. The existing inventory reservation prevents repricing open orders. Historical amounts stay fixed across edits and layout reassignment.

The economy snapshot aggregates both sides by industry ID within the original economy. Decimal strings preserve exact totals in the browser. No balance is posted for clock ticks, stock corrections or incomplete orders. Transfer spending on the freight board includes departures still awaiting delivery.

## Virtual freight transfers

A directional connection joins two locations on different layouts within one economy. Dispatch locks the economy row, checks the connection revision and available slots, then snapshots the terms and terminal names in a trip. The loaded order releases its car and crew claim but continues to reserve customer demand. The freight board lists this order under trips until pickup. No transfer writes equipment positions.

Elapsed simulation minutes determine eligibility for arrival across restarts and calendar edits. Automatic arrival records the scheduled instant even when a clock advance spans the deadline. Manual arrival requires operator confirmation. Both release the slot. Pickup assigns the entire order to an eligible car at the receiving terminal. Only final delivery credits inventory. A unique order ID limits each shipment to one trip. Completed trips retain their history and cost after connection removal.

## Crew switching assignments

Migration 015 keeps a separate claim history with a partial unique index for one active claim per order. Each claim snapshots the operator, car and industry names. The session report retains these after orders close or equipment is removed. The server derives the claimant from the authenticated request and checks the current operating session ID. Advancing, cancelling or releasing claimed work requires its claim ID, so a stale browser cannot act on a replacement claim.

Claim changes serialize on the order’s economy row with freight transfers and operating session boundaries. Confirming delivery or cancelling closes the claim in the same transaction. Ending a session marks open claims unfinished without changing the orders. Released orders keep their stage and deadlines. A claim provides no physical movement authority. The six switching steps are derived from the existing freight stage and recorded position.

## Backup and recovery

A host-side Bash command runs PostgreSQL tools inside the Compose database container or against a native cluster. Database creation and archive execution stay outside the HTTP service. PostgreSQL custom archives capture a consistent online snapshot including schema, data, identity sequences and triggers. This avoids maintaining a second serialization format for each domain.

Backup publishes a SHA-256 checksum after reading the archive back. Restore checks that checksum and decodes the archive before creating a fresh database from template0. The import runs in one transaction. A separate transaction pauses the simulation and reports record counts before the operator explicitly selects the copy. The stored simulation date and elapsed minutes preserve remaining handling times. Neither command changes the active server configuration. Regular recovery drills remain necessary.

## Reusable function templates

The server supplies four read-only presets without database seeding. Migration 021 stores shared named snapshots in PostgreSQL with case-insensitive unique names and revision checks on replacement and deletion. Both editors copy all eight slots into a local draft. Roster selection resolves a built-in name or locks the exact shared template revision. The equipment row, photo and copied slots commit together. Replacing functions requires a matching version derived from both stored settings, a released layout cab and an idle bound decoder if present. The simulator updates its cache after commit. Metadata-only saves preserve the profile. Throttle saves notify roster clients to refresh profile versions. No template reference, active state, performance setting or controller identity is copied to the decoder. This keeps library edits independent of running locomotives and preserves the existing protocol.

## Layout performance presets

The server exposes five built-in presets through GET `/api/performance-presets`. Roster writes resolve a stable ID to concrete values in `equipment.throttle_performance`. The layout throttle offers the same values as editable drafts. Future preset adjustments leave existing copies unchanged. An omitted choice preserves that part of the configuration. The roster can update both settings in one transaction, with the same stale-write protection and idle layout check for either. A performance-only edit leaves the decoder profile and its fingerprint unchanged and requires no connected decoder. These values model layout movement only.

## Shared driving templates

Migration 022 stores named performance snapshots in `driving_template`, with a nullable eight-slot profile for combined presets. This keeps the existing function-only library and its clients independent. The driving library uses case-insensitive names, immutable template kinds and revision-checked replacement and deletion. Built-in combinations are derived from the two built-in catalogs and require no seed rows.

Roster saves lock the selected shared revision and copy concrete values. A combined preset excludes individual selectors and passes the same version, idle and binding checks as a function replacement. The layout throttle copies values into drafts and submits both in one configure command. The existing decoder bridge synchronizes only the function portion. Library edits have no live control effects.

## Preset library

The dedicated page combines the existing function template, performance preset and driving template APIs. It groups records by the settings they contain. The catalog identifies read-only entries separately from revisioned shared records, including built-ins with the same display name in different groups. Drafts use the same field controls as the throttle and submit only fields for the chosen type. Library edits use the existing revision checks. No new storage, device connection or cab lease is required.

The browser exports versioned snapshots containing only names and settings. Operators and administrators can preview a file on the local server without writing data. Import validates the selected entries again and inserts fresh records into both existing template tables in one PostgreSQL transaction. Unique indexes catch concurrent name conflicts. No import issues device commands or modifies roster bindings.

## Function profile synchronization

Both throttle editors share the existing PostgreSQL equipment profile. Editing through the decoder requires a stopped or unowned simulator, a matching binding and profile fingerprint, and an idle layout cab. The server updates its cached layout profile after the database commits. Each device worker compares the signed applied fingerprint with the roster identity and normalized settings, then sends an expiring signed profile if needed. The simulator checks the control revision and actual demand before installing the configuration. The handheld publishes labels only after C++ confirmation. Function commands require a matching profile and fresh telemetry. Profile installation changes no motion ticket or supervision deadline.

The optional per-slot output number participates in the profile fingerprint. Zero and absence select the slot’s one-based channel. Workers require the signed outputMapping capability before sending a non-default route. Commands, telemetry and the layout simulator retain logical slot indexes. The C++ decoder alone routes commands to simulated channels and projects channel state back to logical slots. Disabled slots reserve no channels. Independent timers require distinct channels for all enabled slots. Alternating pairs reserve two. Custom effects require the signed outputEffects capability. The decoder derives instantaneous levels from the active logical mask, last accepted direction and elapsed decoder time. Host-only level snapshots accompany fresh samples through the bench bridge. They are simulated diagnostics, never control inputs or measured electrical feedback.
