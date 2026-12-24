# Local railroad, layout and operations

## Implemented features
- [x] Run multiple engineers and test trains on independent routes with shared Dispatcher monitoring.
- [x] Place a simulated locomotive or consist on a locked route and drive it from Throttle or Cab Mode.
- [x] Run a finite-length test train on a locked route to exercise simulated detection, signals and route release.
- [x] Optionally release simulated routes after ordered or overlapping section occupancy and clearance.
- [x] Lock simulated routes with conflict groups, detector coverage rules and guarded release.
- [x] Name traced paths and align multiple simulated turnouts from Dispatcher.
- [x] Throw simulated turnouts in Dispatcher without editing the plan or resetting block readings.
- [x] Place simulated two- and three-aspect signals with block and turnout rules.
- [x] Assign track blocks and detection sections and display simulated coverage on shared maps.
- [x] Split physical track, configure three-leg simulated turnouts and trace connected paths in either direction.
- [x] Request, approve, decline or cancel a direct handoff of a simulated locomotive or consist from Throttle or Cab Mode.
- [x] Monitor active simulator throttles, operators, consist members and link faults on the read-only Live operations screen.
- [x] Operate a locomotive or consist in full-screen Cab Mode with a speed dial, touch controls and a pinned emergency stop.
- [x] Drive a saved consist with one control lease, per-engine facing and speed trim, and synchronized member displays.
- [x] Tune speed limits, acceleration and braking per locomotive and observe shared simulated speed and target.
- [x] Save per-locomotive simulator function names, visibility and toggle or pulse behavior.
- [x] Drive simulated locomotives from a shared browser throttle with exclusive control, stop-and-release handoff, link loss and emergency stop.
- [x] Exercise two independent host decoders through repeated handoffs, lost stop commands and replies, watchdog expiry and server restart with [scripts/test-handoff](bench.md#two-decoder-handoff-test).
- [x] Inspect the live Dispatcher view, filter by location and crew, and follow order markers to the switching list.
- [x] Claim and hand off switching jobs, follow pickup and delivery steps and review crew work by session.
- [x] Start, join and close a shared operating session and review elapsed time, crew, equipment, moves and deliveries.
- [x] Record inspections, repairs and service history. Filter due and out-of-service equipment and exclude unavailable stock from new assignments.
- [x] Search saved changes by actor, action or subject and filter by area from the admin Activity screen.
- [x] Manage named local operators and viewers, revoke sessions and attribute individual and consist moves.
- [x] Refresh signed-in browsers after local changes and simulation ticks, including recovery after disconnects.
- [x] Create sites, position independent layouts in inches and toggle saved layers in Site view.
- [x] Share a physical track drawing across Track layout, Dispatcher, Overview and the full-screen board.
- [x] Trace raster images with straight, circular and flexible track, grid snapping and independent location pins.
- [x] Share page headings and action controls across the screens and combine roster type filtering with search.
- [x] Group the screens in persistent desktop navigation and a mobile menu with bookmarkable routes.
- [x] Back up the local database and recover into a separate copy with all clocks paused.
- [x] Manage railroad identity, operating defaults, freight planning and clock preferences in Settings.
- [x] Open on a railroad overview with recorded positions, simulation time, freight, inventory and recent activity.
- [x] Configure car compatibility and follow a switching list through confirmed delivery.
- [x] Reserve carloads against demand, time loading and unloading, and post confirmed transfers.
- [x] Configure commodity units, clocks, enabled balances, rates and reorder thresholds through the browser.
- [x] Persist independent simulation clocks, bounded inventory balances and reorder demand.
- [x] Follow commodity matches between industries and distinguish open demand from booked loads.
- [x] Stop linked production together on material shortages, disabled inventories and output storage limits.
- [x] Calculate freight margins from completed deliveries in the selected economy.
- [x] Send freight between layouts, confirm arrival and collect with another car while preserving both recorded positions.
- [x] Assign layouts across sites to shared economies and isolate freight orders and receipts by economy.
- [x] Manage industry definitions and see potential shipments by commodity.
- [x] Persist industries, service points and their commodity inputs and outputs.
- [x] Assemble, reorder, move and disband named consists from the browser.
- [x] Store ordered consists and record all member movements atomically.
- [x] Record moves from the roster, clear unknown positions and review the journal.
- [x] Configure table dimensions in inches and measure track sections independently of locations.
- [x] Store layout connectivity, manual locations and a persistent movement journal.

- [x] Record and search marks, manufacturers, locomotive classes, car subtypes and notes.
- [x] Attach, view, replace and remove one local equipment photo.

- [x] Require local operator sign-in for roster access.
- [x] Edit equipment type and road number without changing its ID.

- [x] Confirm individual equipment deletions and preserve unrelated records.
- [x] Choose the [server stack](../ARCHITECTURE.md).
- [x] Build the Go server and React UI with PostgreSQL and document how to install, start and restart it on a home server.
- [x] Open a browser to an empty installation, name a railroad and save it locally.
- [x] Add a locomotive and a freight car to that railroad. Show both in a roster with their equipment type and road number.
- [x] Persist the railroad and equipment with stable IDs. Test that reloading and restarting preserve the records.


## Manual checks on a separate empty installation

Start with empty storage. After installation, disconnect internet access while keeping the LAN available. In a browser create North Valley Railroad, add locomotive 2026 and hopper 0204, then refresh the page. Restart the application and reopen it in a fresh browser session and sign in again.

Sign in from two browsers. Move a car in one and watch the other browser's full-screen board. Repeat with the movement journal open. Edit defaults in both browsers and save one draft. Check the other warns before discarding edits. Disconnect one browser, change the roster and reconnect. Confirm the missing change appears without a reload.

In separate browser profiles open Dispatcher and Freight during an operating session. Claim an order, select the claimant in Dispatcher and inspect the order pins. Record the pickup and delivery positions, confirm delivery and check the order leaves the list. Try the Unknown filter, search for a consist and verify that a viewer cannot open the freight editor.

Open each destination from the sidebar and from the mobile menu. Check the active link, page title and heading. Reload Track layout, then use Back and Forward. Check that Escape dismisses the mobile menu and restores focus. From Roster choose a car's position and verify Movements selects that car.

In Roster, filter for Hopper and search for 2026. Verify the empty result, then clear both filters. Open Add equipment and cancel. Verify focus returns to Add equipment and the roster is unchanged.

Expect the same railroad with exactly two entries, each retaining its original identity and details. Verify IDs in a persistence test. No RFID tags or connected devices should be needed.

After trying the demo, choose the next improvement from operator feedback. See the [ecosystem roadmap](https://github.com/railruntime/architecture/blob/main/ROADMAP.md) for possibilities.

Draw an oval without locations. Use a JPEG or PNG as a tracing guide, set a circular radius, move a shared endpoint and undo. Save and reload. Add two operational locations, pin one and move it without changing the track. Check that Overview, Dispatcher and Full screen display the saved drawing. Try saving from a second editor with an older revision and verify the saved drawing remains intact.

For a manual operating session, create North Yard and Coal Mine and place them on the drawing. Record hopper 0204 at North Yard, then at Coal Mine. Refresh and check its location, the schematic counts and both history entries. Mark the position unknown and verify that the previous entries remain visible.
