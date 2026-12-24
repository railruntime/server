# Operator guide

[Server home](../README.md) · [Setup and recovery](install.md)

Create one railroad, add locomotives and rolling stock, and search by type or road number. Use the pencil action to edit a record in place. The trash action permanently deletes only the selected equipment after confirmation. There is no undo. The Go server embeds the React interface and saves the roster in PostgreSQL. After installation it runs without internet access or connected hardware.

After setup, the root address opens **Overview**. Use the sidebar on desktop or **Menu** on smaller screens. Each screen has a bookmarkable address such as `/#/track-layout`. Back and Forward return to screens. Save edits before navigating away. Select **Roster** to manage equipment. Overview shows simulation time, equipment and named consists, manual location counts, open switching orders, enabled inventory balances, low stock and recent activity. Delivery times use the simulation clock. Movement times use the browser's local time. Recorded locations cannot establish occupancy.

**Live** means the browser is receiving change notifications from the local server. Other signed-in screens refresh after a saved change or a simulation tick. While **Reconnecting**, visible tabs check for changes every ten seconds. Returning to a tab also refreshes it. If Settings or Economy warns about a conflicting edit, copy any values you want to keep before discarding your draft.

Overview reads separate endpoints that can reflect slightly different moments. If a refresh fails, the previous snapshot stays visible with a warning. Select **Refresh** to retry.

## Simulated throttle

Open **Operations → Throttle** and choose an in-service locomotive. This is a software simulator. It never drives hardware, consumes inventory or moves roster markers. Viewers can watch. Operators and administrators can take control, apply a target speed or step by five percentage points, change direction at zero, switch lights and bell, and trigger a whistle (one second by default). Under **Simulator settings**, you can also simulate a link failure.

### Cab mode

Choose a locomotive or consist, then select **Cab mode**. The cab fills the window and requests browser fullscreen when supported. The orange arc shows simulated speed on a 0–100% scale. The white triangle marks the current target. Drag the slider and select **Apply** to change the target, or use **−5** and **+5** for immediate steps. The speed limit still applies.

The emergency stop stays at the top for operators. Scroll down for functions, ownership and consist details. Use **Exit cab** (the inward arrows on narrow screens) or Escape to return to the standard throttle. Switching views keeps the same controller and speed. Use **Approve transfer** to hand off directly, or **Release control** to make the cab available to anyone with driving permission. Hiding the tab still lets the control lease expire.

### Drive on the track plan

1. Save a named route with continuous section coverage. In **Track layout → Blocks**, set the simulated sections to clear.
2. In **Throttle**, choose a locomotive or consist and **Take control**. Stop in Forward with the emergency latch reset. Select the route and choose **Align and lock** or use an existing lock.
3. Enter the total train length and the speed at 100% throttle in drawing inches per second. Choose **Place on track**. The first section becomes occupied. The same route controls and map are available in **Cab mode**.
4. Drive with the normal speed controls. The map follows actual simulated speed including momentum. Stop before reversing. Backing up returns along the same path and disables automatic release for that run. The cab stops at the entrance when backing up, retaining occupancy. Forward travel stops when the rear clears the exit. Release a remaining lock when clear.

Emergency stop, simulated link loss or loss of control stops the train in place. Reclaim the same cab to resume. To abandon the run, stop and use **Remove train** in Dispatcher. This leaves affected readings unknown. Signals remain advisory for cab trains. The map supports one cab-driven or automatic test train per independently locked route. Recorded equipment positions do not change.

### Run multiple trains

1. Prepare separate detected routes. Routes cannot share segments, blocks, turnouts or a conflict group while locked. Assign a shared conflict group to crossings that must exclude each other.
2. Have each engineer take a different locomotive or consist in a separate visible Throttle or Cab Mode window. Choose an available route, lock it and place the train. A dispatcher can also launch automatic test trains on other locked routes.
3. In **Dispatcher → Layout and trains**, select a train below the map to highlight its route and inspect its switches. The train icon matches its map color. Use the route name to distinguish trains when colors repeat. Each train has independent detector progress, stop state and route release.

A stopped train still occupies its route. A locomotive already placed on the layout cannot be placed a second time, including through a consist. Remove a parked train before reassigning its locomotives. If a command conflicts with another change, check the refreshed state before retrying.

### Drive a consist

1. In **Consists**, add locomotives in front-to-rear order. Cars may be anywhere in the list. Choose **Front** or **Rear** for each locomotive and enter a speed trim from −20% to +20%. Save the consist.
2. Open **Throttle** and select the named consist. At least one locomotive is required and all locomotives must be in service. Release individual controls, reconnect disconnected engines and reset any latched stops first.
3. Select **Take control** to claim all locomotives together. Each row shows its simulated direction, speed and target. A rear-facing engine runs in reverse when the consist goes forward. At a group target of 50%, −10% trim gives a 45% target. The most restrictive adjusted speed limit applies. Each locomotive uses its own direction gain, curve, acceleration and braking. The route uses the rounded mean simulated speed and remains in motion until all units stop. This is a display model without coupler forces.
4. Use the function buttons for the first locomotive only. Stop and release the consist before editing individual performance or functions. Saving a consist edit or disbanding it stops and releases group control. Manual recorded movements remain separate.

An operator viewing an individual member can emergency-stop its active consist. Reset from the group throttle before releasing. If control ends while latched, reset the affected locomotives individually before taking the group again.

### Tune a locomotive

### Preset library

Open **Railroad → Preset library** as an operator or administrator. The page works without a connected device or throttle lease. Select **Locomotives**, **Functions** or **Performance**. Search by preset name or an enabled function label within that category. Shared entries appear before built-ins.

- **New preset** starts from the defaults. Choose a type and name. For a combined preset, use **Copy performance from** and **Copy functions from** independently. For example, combine Diesel functions with the Diesel switcher speed limit, then tune braking and choose **Create preset**.
- **Duplicate** starts an editable copy. You can change the copy’s type to extract just the functions or performance from a combined preset. Built-ins remain read-only.
- **Edit** changes a shared entry for future use. **Save as new** creates another entry under a different name. If another operator changed the original, save your draft as new or cancel and refresh before editing again.
- **Delete** asks for confirmation and removes only the shared entry. Existing locomotive copies keep their settings.

Use **Roster** to apply a saved preset to a locomotive. The library never sends commands, changes roster settings or applies edits to active controllers.

### Import and export JSON

Select a preset and choose **Export JSON** to download a single entry, including a built-in. **Export shared** downloads the shared library across all three categories. Files contain names and settings only. They omit database IDs, revisions, locomotive assignments and live state.

Choose **Import JSON** and open a file such as the [three-preset example](examples/railruntime-presets.json). The browser sends the file contents to your local server for validation. Review the proposed names, rename or deselect entries, then confirm. Cancel leaves the library unchanged.

Imports create shared copies. Function names are independent of driving names. Performance and combined locomotive presets share a name space. The review suggests new names for collisions, including built-ins. If any selected name becomes unavailable before the save completes, the whole import rolls back. Apply imported presets separately in the roster.

Version 1 uses UTF-8 JSON with `format` set to `railruntime.presets`, numeric `version` set to 1 and a `presets` array of 1–500 entries. The file limit is 2 MiB. Each entry has a `name` of up to 48 characters and either an eight-slot `profile`, a `performance` object or both. See the [API schemas](../api/openapi.yaml) for field ranges.

### Shared driving templates

1. In **Throttle → Layout simulator**, select a single locomotive, take control and open **Simulator settings**.
2. Adjust the performance and function editors. To start from a combination, preview one under **Locomotive presets and saved performance** and choose **Copy to editor**. Default, Steam, Diesel switcher, Road diesel and Passenger are built in. Both diesels use the Diesel function layout.
3. Open **Save or manage driving templates**. Choose **Performance only** to capture speed limit, momentum, acceleration and braking. Choose **Locomotive preset** to include all eight function slots too. Name the template and choose **Save new template**. The library captures the current editor values, including unsaved changes. Saving a template does not operate or reconfigure the locomotive.
4. To apply both editor drafts to this locomotive, stop and choose **Save functions and performance**. This clears function outputs. The individual save buttons still work separately. A performance-only copy leaves function edits intact.
5. In **Roster**, choose a **Locomotive preset** for a complete setup, or leave **Separate settings** selected and pick a shared entry under **Performance preset**. Review channel assignments before saving. Release the layout cab or consist first. Replacing functions also requires any bound simulator to be idle and connected.

For example, save a 35% limit and gradual braking as “Yard service” to reuse across engines with different lights. Combine those values with a diesel’s ditch lights and horn in “Yard diesel” for a one-selection setup.

Administrators and operators share the library. Select a custom entry, copy it into the editors, revise it, then choose **Replace with editor settings**. The name can change. To switch between performance-only and combined, save a new entry. Refresh after a revision conflict. Replacing or deleting a template leaves previously configured locomotives unchanged.

### Performance presets

In **Roster → Add equipment** or **Edit equipment**, choose **Locomotive** and select a performance preset independently of the function template. For example, pair Diesel lights and sounds with Diesel switcher handling for yard work. The preview estimates the time from rest to the limit and from that speed to a normal stop.

| Preset | Speed limit | Acceleration | Braking |
| --- | ---: | ---: | ---: |
| Default | 100% | Instant | Instant |
| Steam | 75% | 5%/s | 10%/s |
| Diesel switcher | 40% | 12%/s | 24%/s |
| Road diesel | 80% | 8%/s | 16%/s |
| Passenger | 100% | 10%/s | 15%/s |

Rates are percentage points per second. The four named train types enable momentum. These are illustrative layout simulator settings. They do not limit motor commands on the decoder bench or handheld.

Release the layout cab or consist before replacing settings in the roster. **Keep current performance** preserves existing tuning. Choosing **Default** explicitly restores instant response. Each save copies values for this locomotive only.

To change how a locomotive drives, take control while stopped and open **Simulator settings → Performance**. Pick a preset to load its values, then adjust any field before saving. Set a speed limit from 1 to 100%. Turn on **Simulate momentum** to ramp speed gradually. Acceleration and braking are percentage points per second. For example, a 60% limit with acceleration 10 and braking 20 takes six seconds to reach the limit and three to stop. Save the settings to PostgreSQL with **Save performance**. Saving switches all functions off. The default is a 100% limit and instant response.

The large reading shows simulated speed. The slider and step buttons change the target. **Stop** sets the target to zero and applies braking when momentum is on. Wait for both readings to reach zero before reversing, releasing control or saving settings. **Emergency stop** immediately clears both readings.

To customize a locomotive, take control, stop and open **Simulator settings → Function profile**. Check the buttons you want, give each enabled button a unique name and choose **Toggle** for an on/off switch or **Pulse** for a timed activation of 100–5000 ms. A [bound host bench](bench.md#locomotive-functions) also receives this profile when stopped. Headlight, bell, whistle and cab light start enabled. Smoke, engine sound and two accessory slots are optional. Select **Save profile** to switch off all functions and update other browsers. PostgreSQL keeps each locomotive’s profile across restarts. Live switches, speed and ownership reset. Buttons show simulated state only. They do not play audio or generate visual effects.

### Transfer control

1. Both operators select the same locomotive or named consist in **Throttle** or **Cab mode**. For a controlled consist, select the group instead of an individual member.
2. The incoming operator selects **Request control** and keeps the screen visible. Only one request can wait at a time. Select **Cancel request** to withdraw it.
3. The driver checks the requester’s username. **Decline** works while moving. To approve, select **Stop**, wait for actual and target speeds to reach zero, then select **Approve transfer**.
4. The requesting tab gets control directly. Functions switch off, direction is preserved and the new driver chooses a speed. No other tab can take the cab during the transfer.

Requests expire after 30 seconds or six seconds without a requester check-in. Expiry or cancellation leaves the driver in control. Emergency stop, driver release, loss of control or a consist edit ends a pending request without transferring control. Viewers can only watch.

### Stopping and link loss

Any operator or administrator can latch an emergency stop for the selected locomotive. The driver must reset it and select a speed again. A simulated link failure stops and releases immediately. Reconnect and take control again to continue. Closing or hiding the controlling tab stops renewals. Control expires six seconds after the last renewal.

In **Roster**, select **Add equipment**, enter the type and road number, then choose **Save equipment**. Combine the equipment type filter with text search to narrow the list. **Clear filters** restores the full roster. Saving an entry clears both filters. Canceling preserves them.

Expand **Equipment details & photo** to add optional reporting marks, manufacturers, locomotive classes or car subtypes, and notes. Search covers these fields. Existing records start with empty details.

Attach one JPEG or PNG per item (5 MiB and 16 megapixels maximum). Select a thumbnail to see the full image. Edit to replace or remove it. PostgreSQL stores the original file including its metadata. Deleting the equipment also removes its photo.

## Live operations

Open **Operations → Live operations** or bookmark `/#/live-operations`. All signed-in users can monitor simulated throttles. When driving, keep the controlling throttle visible in another window or on another device. A hidden throttle stops renewing its lease. Monitoring never renews a lease.

Operators and administrators see each bound simulator alongside its roster locomotive. The **Layout** reading comes from the server simulator. **Bench** shows the decoder's reported demand, simulated speed when available, active functions and controller label. Each simulator has its own control session and stop. The readings may arrive at different times. Neither source updates recorded equipment positions.

- **Active** includes rows held by either controller, even at zero speed. The totals distinguish owned layout cabs and owned benches. Moving and fault totals count each row once. A controlled consist groups its members and their benches together.
- **Faults** includes layout emergency stops and link loss, unavailable bench telemetry, trips, uncertain control and interrupted web supervision. Check the corresponding throttle or local bench. The monitor clears readings on refresh failure.
- **All** includes idle locomotives. **Not opened** refers only to the layout cab. An unknown bench reading gives no assurance of standstill. Function names require confirmed settings. Unmatched settings show slot numbers.
- Search by operator, controller label, bench, consist or locomotive. Roster shows the same observations beside each locomotive. Throttle shows the other simulator's activity for the selected equipment.

The read-only feed refreshes every second while visible and on layout changes. Viewer accounts use only the layout feed. Monitoring cannot issue commands or keep a decoder moving.

## Locomotive history

Select the clock icon on **Roster** or **Live operations**. Operators and administrators can review the latest 100 events for a locomotive. The dialog refreshes every five seconds while visible. The source filter applies to those 100 events. Times use the browser's local time zone.

| Source | Meaning |
| --- | --- |
| Layout | Accepted simulator commands, transfers, route stops and lease expiry. A consist records control changes for its members and function commands for its lead. |
| Gateway | A browser request reached the bench. A forwarded stop may still be lost on the simulated radio. |
| Decoder | Assignment changes and observed bench transitions, including ownership, link loss, trips, motion and watchdog stops. Polls can miss brief changes. |
| Journal | [Offline history](bench.md#offline-history) from the simulator, including completed motion intervals and local watchdog events. |
| Movement | Recorded origin and destination. |
| Service | A maintenance or service status entry at the time it was recorded. |
| Commissioning | A simulated report at the time it was imported. |

Use the throttle and decoder console for current state. The history cannot verify physical standstill. Recorded movement, service and commissioning data retain their existing storage rules. Migration 031 starts a separate PostgreSQL history for new control and device events with a target of 500 per locomotive. It preserves the locomotive ID across reassignment. Prior device events stay in Devices because their historical bindings are unknown. A delayed report older than the current binding is excluded. Keep the database and server clocks synchronized.

Layout and gateway events use a bounded queue so logging cannot hold up control. The server allows two seconds to drain during graceful shutdown. Overload, database failure, abrupt shutdown or disconnected operation can leave gaps. Heartbeats and routine telemetry samples are omitted. Use this history for troubleshooting.

## Dispatcher

Open **Operations → Dispatcher** or bookmark `/#/dispatcher`. All signed-in users can inspect the saved physical plan, the session crew and open freight work. **Focus mode** hides navigation until you exit or press Escape. Use **Fit** to bring the whole layout back into view.

- Select a location on the map or in the dropdown to see equipment recorded there and orders involving that stop, including pickups, deliveries and cars currently recorded there. **Unknown** finds equipment and orders without a recorded position.
- Search equipment by type, reporting mark, road number, consist or location. Select a crew member to filter by owner, or choose **Unclaimed**. The session totals cover the entire railroad.
- Select an order to mark its pickup, delivery and last recorded car position. The work list shows the next step or simulated handling time remaining. Operators and admins can use **Open order** to go directly to that job in Freight.
- Use **Refresh** to retry a failed update. The previous snapshot stays visible with its update time.

Select a named turnout on the map or in **Simulated turnout**. Operators and admins can choose **Normal** (through) or **Reverse** (branch). Viewers can inspect positions. Switching preserves detection readings and updates dependent signals on all shared maps and in **Track layout → Blocks**. A question mark indicates an unassigned junction or unavailable position. Other editor tools and path tracing preview plan positions. Saving the plan or restarting the server restores the saved starting positions and clears readings to unknown.

Map badges count individual equipment records, including consist members. The locations and order markers cannot establish track occupancy, route clearance or permission to move.

## Operating sessions

Open **Sessions** under Operations. An operator or admin can name and start one shared session for the railroad. Other operators can select **Join session**. Viewers can follow along and review past sessions.

Use **Include equipment** for in-service equipment taking part before its first move. Each recorded move or confirmed delivery automatically includes the person who recorded it and the equipment involved. A consist move counts once and includes all members. Participation is a historical record, so signing out or deleting equipment leaves the summary intact.

Choose **End session** to close it for everyone. Review totals, crew, equipment and the latest 50 moves and 50 deliveries from **Session history**. Only deliveries confirmed during the session count, even if the order began earlier. The elapsed timer includes breaks and server downtime until someone ends the session. Simulated minutes count advances of the economy clock. Starting or ending a session leaves that clock unchanged. Pause it in Economy if needed.

Sessions survive server restarts. You can still operate without an active session. Participation and elapsed time do not measure individual locomotive runtime.

## Equipment maintenance

Open **Roster** and select the wrench beside an item. Record an **Inspection**, **Repair**, routine **Service** or **Status change**. Choose the date of the work and the current service status. Add notes before saving. The newest entry appears first and includes the signed-in username. Records are append-only. Add another entry to correct a mistake.

An inspection sets the next due date using the work date plus 0–3650 real calendar days. Zero turns reminders off. The last inspection entered sets the schedule, even if you backdate it. Other work preserves that schedule. Use **Inspection due** to find items due today or earlier on your device, or **Out of service** to find unavailable equipment. A due reminder alone leaves availability unchanged.

Out-of-service equipment cannot receive new freight orders or join another consist. Review existing orders and memberships separately. The software keeps them in place and still accepts manual position records. These settings are for planning and provide no physical lockout.

Service history survives renumbering and equipment deletion. After deletion it is available through `GET /api/equipment/{id}/maintenance` using the original equipment UUID. The service notes are readable by signed-in users through the API. Activity shows the work type, equipment and status without the notes.

## Local accounts

Sign in as **admin** using the existing `RAILRUNTIME_PASSWORD`. Create the railroad, then open **Settings → Local accounts → Add account**. Choose a unique username and password for each person. Keep the HTTP service on loopback and use an SSH tunnel for remote access. The UI files and health check are public.

| Role | Access |
| --- | --- |
| Viewer | Read railroad data, including photos, through the API. The browser shows Overview, Dispatcher, Live operations, the read-only throttle, the full-screen board, Sessions and movement history. |
| Operator | Also create, edit and delete equipment, consists, locations and industries, record moves and manage operating sessions, freight, inventory and simulation time. |
| Admin | Also create the railroad, edit its name and defaults, manage accounts and inspect the activity log. |

Usernames are stored in lowercase. Editing an account signs out its active sessions. Leave the password blank to keep it, or enter a replacement to reset it. Disable an account to remove access while preserving its name in the journal. Individual and consist moves record the signed-in username. Earlier moves have no attribution. Browser tabs in one profile share a login. Use separate profiles or devices for different people.

## Activity

As admin, open **System → Activity**. Search for part of a username, action or item, or choose an area such as Freight or Layout. Search ignores case. The latest page refreshes automatically. Use **Older changes** to inspect earlier entries in groups of 50. **Back to latest** returns to the live list.

Times use the browser's local time. Automatic worker assignments appear under `@system`. A consist move records one entry per member. Account changes show the affected username and role. Passwords, notes and photo contents stay out of the log.

History starts when migration 012 is installed. The log includes saved changes, excludes sign-in attempts and routine clock ticks, and has no automatic expiry. Database backups include this history. Protect the archive accordingly.

## Sites and layouts

A site represents a physical space. A layout has its own plan and simulated infrastructure. The initial **Home / Main layout** holds your existing drawing, tracing image, locations and assignments.

1. As administrator, open **Track layout → Manage sites**. Choose **+ New site**, enter a name such as Basement and select **Create site**. You can also rename Home.
2. Select **+ New layout** and create an Outer Mainline. Set its offsets to zero. Set its table size in the plan editor and save.
3. Create an Inner Railway at the same site. For a 56 × 24 inch table centered on a 96 × 48 inch table, use a left offset of 20 inches and a top offset of 12 inches. Offsets position the entire layout in the site without changing its drawing coordinates.
4. Open **Site view** to compare saved drawings. Toggle each layer and choose a saved layout image as the common backdrop if available. This view uses saved geometry and recorded positions. Use **Dispatcher** on the individual layout to check simulated indications.
5. To move a layout, select the destination site under **Manage sites**, choose the existing layout from its original group, check both offsets and confirm the move. Sites and layouts support creation and editing. Deletion is unavailable.

The browser remembers the selected layout across Overview, Dispatcher, Throttle and Track layout. Other open tabs keep their own selections. Switching views does not stop trains, release locked routes or hand off a cab. Return to the original layout to manage a train placed there. A shared site or visual overlap creates no track connections.

Location names remain unique across the railroad for movement history. The roster and manual movement journal remain railroad-wide. Each layout can join one [economy](#manage-economies) or run without one. A manual movement between layouts records your observation. It does not simulate transit.

## Define the layout

Open **Track layout** to draw a physical plan. A new railroad starts with an empty 96 × 48 inch table. The editor does not import older schematic links.

1. Under **Plan**, set the width, depth and grid spacing in inches. Choose **Apply dimensions**. **Snap grid** toggles both the grid and alignment. Nearby track endpoints still snap together.
2. Under **Image**, choose a local JPEG or PNG up to 5 MiB and 16 megapixels. The image fits the table with its aspect ratio preserved. Adjust scale, horizontal and vertical offsets, and opacity to align it for tracing. The saved image is visible to signed-in users. Only upload images you want them to see.
3. Choose **Straight** and tap both endpoints. For **Arc**, tap the two endpoints and a third point on the curve. For **Flex**, the third point is a control handle. Repeat for each section. Close a loop by snapping to the starting endpoint.
4. In **Select**, tap a segment to see its length. Drag endpoints to move shared joints. Drag the orange handle to reshape curves. For a circular arc, enter a radius in inches, optionally flip sides or choose the longer arc, then select **Apply radius**. Radius must be at least half the distance between the endpoints. Flex lengths are approximate.
5. Under **Locations**, create a location or choose an existing one, then tap the plan to pin it. Drag the marker in Select mode to move it. **Unpin** keeps the location. Location records save immediately. Track and pin edits stay local until **Save plan**.
6. Use **Pan**, **+**, **−** and **Fit** to inspect the drawing. Escape cancels the current tool. Undo and redo cover drawing changes. Save before navigating away. If another editor saved first, review your local changes before **Reload**, which discards them.

**Full screen**, **Overview** and **Dispatcher** show the saved plan. Select a pin to inspect recorded equipment on the full-screen board. Pins and track geometry are independent. Unpinned locations remain available for operations. Drawing a crossing or a branch does not establish turnout state, a route or occupancy. This editor does not check track clearances or manufacturing tolerances.

### Turnouts and path tracing

1. Select a track section. Move **Split point** to the desired branch point and choose **Split track**. The orange dot previews the split. On flex track the percentage is the curve parameter, so it may differ from distance along the rails.
2. Draw a siding from the new endpoint. The **?** marks a junction. Alternatively, draw three sections that share an endpoint. Lines that cross away from endpoints remain separate.
3. Choose **Turnouts** and select a marker or use **Junction**. Match the numbered track ends on the plan to the common and through legs. The remaining leg is the branch. Give the turnout a unique name.
4. **Normal** connects common to through. **Reverse** connects common to branch. Choose **Add turnout** or **Apply turnout**, then **Save plan** to share the simulated position. The green strokes show the connected pair. The board displays N or R.
5. In **Select**, pick a segment and choose **Trace A → B** or **Trace B → A**. The server highlights the path through the current draft until it reaches a track end, a closed loop, an unconfigured junction or the inactive side of a turnout. Tracing never switches a turnout or moves a train.

Use separate three-way joints for complex ladders. Removing a turnout leaves a disconnected junction. Deleting one of its legs also removes the assignment after confirmation. Simulated positions are saved drawing settings, not physical switch feedback or permission to move.

### Blocks and simulated detection

1. In **Track layout → Blocks**, select one or more track segments. Split a segment first if the boundary falls partway along it. Both halves inherit existing assignments.
2. Enter a block name and optionally a detection section, then choose **Assign**. Reuse the same names to extend coverage. A segment without a section counts as uncovered within its block.
3. **Save plan**, then set simulated section readings in the Blocks panel. Every plan save or server restart resets readings to unknown.
4. Open **Dispatcher** or **Overview** to show all blocks, focus on one or hide the overlay. Any occupied section turns the block red. Green requires full coverage and all sections clear. Otherwise the block stays purple (unknown).

These simulated readings grant no movement authority. Verify actual occupancy and clearance on the railroad.

### Virtual layout hubs

Administrators can use **Devices → Layout hubs** to group turnout outputs and detector inputs on the selected layout. Each hub has 32 numbered channels. Create up to 32 hubs per layout. These are simulator limits. Unassigned equipment keeps working independently.

1. On Pine Ridge & River, add **Mine tower**. Assign output **Summit** to channel 1 and input **North / Curve** to channel 2. Each turnout output includes its simulated position feedback. The same target cannot belong to two channels.
2. In Dispatcher, select North, set Curve clear and then occupied. Back in Devices, **Replay clear** tests the first saved input. The rejected count increases, and Curve stays occupied. Reports from previous sessions, reports five seconds old or older and repeated or lower sequence numbers are rejected. Sequence numbers apply to inputs before per-section delay and fault simulation.
3. Choose **Pause heartbeat**. The hub stays connected while silent until five seconds have elapsed since its last heartbeat. **Disconnect** and **Restart hub** take it offline immediately. Other hubs keep working. Check that Summit and Curve both show unknown, any pending throw or reading is cancelled and competing routes remain unavailable.
4. **Reconnect** opens a new session with the existing assignments. The simulated points are sampled again without repeating a command. Supply fresh section readings in Dispatcher. Trains in advisory mode can continue moving during an outage. Check the whole route, wait for the train to exit or remove it, then release and lock again before starting another train.
5. Release affected routes before changing assignments. Unassigning returns a target to independent simulation. Remove an empty hub with **Remove hub**.

### Local hub process

Use a native server and the sibling hub checkout on the same trusted computer. The simulator uses direct loopback HTTP. Keep the peer endpoint out of reverse proxies. Container networking and remote pairing are outside this trial.

1. Use the assignments above. Resolve any wiring reviews and reset channel faults and detector timers. As an administrator in **Devices → Layout hubs**, choose **Disconnect**, then **Pair local process**.
2. From the hub repository run `python3 -B peer.py` with Python 3.10 or newer. Append `--port PORT` if the server uses a different port from 8080. Paste the one-use code at the prompt within two minutes. Keep the terminal open. Only this process supplies readings for its assigned channels.
3. Check the printed assignments. Points start normal and sections start unknown. Enter `2 clear`, then request reverse for Summit in Dispatcher. Watch for acknowledgement followed by position feedback. Enter `1 stuck` and request normal. The points should still read reverse. Enter `1 free` and issue a new request.
4. Enter `2 occupied`, then `quit`. After five seconds without valid reports, both indications become unknown. A throw without a known result for ten seconds also ends the session. **Disconnect process** revokes it immediately. Inspect interrupted routes before manual release. Signal-enforced test trains hold on interrupted routes. Cab and advisory trains can keep moving.
5. Pair again with a fresh code and verify new readings. **Reconnect** switches to built-in simulation. A server restart or plan save also requires a fresh session.

Use the [hub failure rehearsal](alpha.md#hub-failure-rehearsal) to test delayed acknowledgements, a dropped reply and replacement while another hub continues reporting.

### Saved wiring and recovery

PostgreSQL stores the hub names, hub IDs, channel numbers and target identities per layout. After a plan save, server restart or database restore, open **Devices → Layout hubs** and inspect the saved wiring. **Restored** means disconnected. Choose **Reconnect** to start a fresh simulation session. Review the reported points and supply new detector readings in Dispatcher. Previous commands, motion, routes, test faults, telemetry and replay samples are discarded.

| Edit | Effect on wiring |
| --- | --- |
| Rename a saved turnout, move track endpoints or reorder segments | The channel follows the same equipment. |
| Rename a whole detector section | Select all of its segments together in **Blocks**, enter the new name and choose **Assign**. The channel follows the section. |
| Change turnout leg roles, split a detector segment or change section membership | The affected channel requires review and remains unavailable after reconnecting. Verify the layout, choose **Unassign**, then assign the intended target again. |
| Delete and replace a turnout or section, even under the same name | The old channel displays **Target removed**. Unassign it before reusing the channel. The new equipment starts as an independent simulation. |

When using the editor, apply a rename directly to the existing turnout. Removing it and adding it again creates a replacement. The ID shown under each channel distinguishes targets with similar names. The built-in rehearsal runs entirely inside the simulator.

### Occupancy sensor rehearsal

Select a block from the **Dispatcher** map filter and open **Sensor** below the map for the section you want to change. The same controls appear in **Track layout → Blocks**. Operators and admins share the settings for the saved layout. Saving a new plan revision or restarting the server restores instant reporting with no expiry or fault.

On Pine Ridge & River, choose **North**, then **Curve**. Set **Report delay** to **1 s** and **Expire after** to **5 s**. Set East and West clear, select **North main**, then send a clear input for Curve. With no other conflicts, alignment becomes available after one second. Four seconds later the indication expires, North home returns to Stop and the route is blocked. Use **Resend clear** to start another observation.

- **Report delay** leaves the indication unknown until delivery. A newer input replaces any pending report. An explicit unknown cancels a pending clear immediately.
- **Expire after** measures real time from input, including delay. A delay as long as the expiry prevents delivery. The economy clock has no effect. Simulated trains report section crossings without periodic heartbeats, so a stationary train can lose its indication.
- **Drop every second report** passes the first known input, drops the next and repeats. Dropped reports produce unknown. Resending counts as another input.
- **Stuck occupied** forces occupancy until reconfigured. It overrides delay and expiry. Removing the fault requires a fresh reading before the section can clear.

Changing settings discards previous evidence. While a train controls a block, operators can inject sensor faults but cannot manually supply readings. Keep the input separate from the indication used for signals and interlocking. An advisory train can continue through a sensor failure. Loss of evidence prevents automatic release for that lock cycle. After the train exits or is removed, verify all sections clear and release manually. RFID sightings never clear a section.

### Named routes

1. In **Track layout → Turnouts**, set the positions you want to trace. Select the first segment and choose **Trace A → B** or **Trace B → A**. The path must cross at least one configured turnout.
2. Enter a route name, choose **End route at**, then **Add route**. You can restore the starting positions before **Save plan**. The path keeps its original direction and track choices. Rename or remove routes in the Plan panel.
3. In **Plan → Named routes**, choose an occupancy rule. Full coverage requires every segment to belong to a clear block. **Allow unassigned track** skips segments without a block. Both rules reject occupied and unknown blocks, including incomplete detector coverage. Save the plan.
4. In **Dispatcher**, select a route. A dashed blue outline previews the path. A solid outline means the switches match. Both **Reserved** and **Locked** exclude conflicting routes. Wait for **Locked** and clear blocks before starting. Operators and admins can choose **Align and lock** even when the switches already match.
5. Use **Release route** after the blocks clear. Release leaves the switches in place. Closing the browser leaves the lock active. Any operator or admin can release it when the rule permits. Release all routes before saving plan changes.

Routes sharing a segment, block or turnout conflict automatically. For other conflicts such as a diamond crossing, give both routes the same **Conflict group**. The server does not infer conflicts from crossing lines alone.

Locks are shared during a server run. Restarting the server clears locks and detector readings. The route lock protects simulated turnout positions. It does not enforce signal aspects, control physical hardware or grant movement authority.

### Turnout feedback

Use **Dispatcher → Simulated turnout → Simulate** to change a switch for everyone viewing this layout. The default is **Instant** with no fault. Settings and requests reset on a plan revision or server restart. Travel uses elapsed time even when the economy is paused. Operators can change settings while the turnout is stationary and its route has no train.

Try this on Pine Ridge & River with no active trains.

1. In **Track layout → Blocks**, set all North and Mine sections clear. Return to **Dispatcher**. Choose **Mine spur**, then **Summit**. Start with the points normal.
2. Set **Throw delay** to **2 s**, select **Stuck points** and choose **Align and lock**. During travel, **Reported** reads unknown, the map shows a question mark and dependent signals show Stop. North main remains excluded.
3. After two seconds, compare **Requested reverse** with **Reported normal**. The route remains reserved and train placement is blocked. Select **None**, release the clear route and align it again. Clearing a fault never retries a throw.
4. Before launching a train, try **Sensor offline**. The points disappear from live indication and the route cannot be released. Restore **None** to read the last simulated position. An interrupted automatic release cycle requires manual release and a new lock.

The server models local feedback in memory. It does not connect to the desktop hub bench. Block readings continue to come from the existing simulated sections. This exercise cannot establish hardware timing, sensor freshness or authority to move physical equipment.

### Automatic route release

Under **Track layout → Plan → Named routes**, choose **Route release** for each saved path. Manual is the default. Automatic modes require full coverage and at least two distinct sections. Assign sections in **Blocks**. The editor lists them in the direction of the trace and combines adjacent segments with the same detector. Returning to an earlier section is ambiguous and prevents automatic release.

- **Automatic · in order** accepts gaps. For example, occupy West, clear West, occupy East, then clear East.
- **Automatic · overlap** requires the next section to become occupied before the current section clears. Occupy West, occupy East, clear West, then clear East.

After locking the route, change simulated readings in **Blocks** and follow progress in Dispatcher. All sections must enter and clear in order and every route block must be clear. A missing overlap, an unknown reading or an unexpected transition in a route block disables automatic release for that lock cycle. Once clear, use **Release route** manually. Lock again to start a new sequence.

These readings cannot identify a train or prove it traversed the route.

### Run a test train

1. Use a saved named route with a detector section on every segment. Adjacent segments can share one detector. The path cannot return to a previous detector. In **Track layout → Blocks**, initialize the route blocks to clear.
2. Open **Dispatcher**, select the route and choose **Align and lock**. Set the train length in inches and speed in inches per second. Choose **Run test train**.
3. Watch the train in Dispatcher, Overview or Blocks. Its front occupies each section and its rear clears it. Signals respond to the resulting block states. By default, signals are advisory. Choose **Enforce** before launch to apply them to this run. Automatic routes release after the rear leaves. Manual routes stay locked.

Operators and admins can pause, resume or remove each test train from its own row below the map. Closing a browser leaves it running. Manual detector edits on its blocks are disabled during the run. **Remove train** changes its occupied sections to unknown and leaves the lock in place. Restore simulated readings in Blocks before manual release.

The test train uses wall-clock time, independent of the economy clock, cab throttle and roster positions. Restarting the server discards the run.

### Signal enforcement

In Dispatcher, lock a clear route and set **Signals** to **Enforce**. Choose an approach speed from 0.5 in/s up to the train speed. This setting lasts for one automatic test train. Cab and handheld driving stay under operator control.

Try North main in the fresh Pine Ridge & River demo. Set all North and South detectors clear. Lock North main only. Run at 6 in/s with Approach set to 2 in/s. South home is at Stop, so the train starts at 2 in/s. Lock South main while the train runs. Watch the train row return to 6 in/s. **Pause** overrides automatic recovery until you choose **Resume**.

- The simulator uses the first track of each block along the route as its boundary. Signal icon placement is visual. A train observes the most restrictive automatic signal and any signal assigned to its own route. Occupied or unknown blocks are protected even without a signal.
- An entrance Stop prevents launch. A Stop on the current block holds immediately. A Stop ahead caps speed at Approach and holds the front 0.25 drawing inches before the boundary, or immediately if closer. The train resumes on fresh clearance. The simulation applies limits instantly and checks at most one new block per tick. It does not model physical braking distance.
- Dispatcher shows occupied track behind the train's front. Only the train's own motion check discounts its simulated footprint. External readings, stuck detectors and missing feedback still count. An interrupted route stays held after hub reconnection. Remove the train, verify the track, restore readings, then release and lock again.
- For a two-block exercise, use a manual-release route with the second block monitored by a local hub process. After launch, report the downstream section occupied. Watch for Approach and then Held. Report clear to continue. Manual browser readings remain disabled on the train's blocks.

### Simulated signals

In **Track layout → Signals**, choose **New signal** and tap beside the track. Select its protected block. Save the plan and set readings in **Blocks**. Expand **Signals** below the Dispatcher map for the current aspects and reasons.

- For a two-aspect automatic block signal, leave **Following block** empty.
- For three aspects, choose a distinct following block. Optionally select a **Following signal** that protects that block. Links are explicit so you can choose the relevant direction at a junction. Only Stop propagates back one signal. Circular links are supported.
- Choose **Required turnout** and a position to check the actual simulated points. A throw acknowledgement alone leaves the position unknown.
- Choose **Required route** for a signal that must wait for a lock. The route must traverse the protected block. Its derived turnout settings must agree with any explicit turnout requirement. Review links after deleting routes or signals. Missing references prevent saving.

| Aspect | First applicable rule |
| --- | --- |
| Stop | The protected block is occupied or unknown, or required points are moving, unavailable or misaligned. |
| Stop | A required route is unlocked, has an interlocking warning or has a release fault. |
| Approach | Local checks pass. The following block is occupied or unknown, or its linked signal shows Stop. |
| Clear | All configured checks pass. |

Try a fresh Pine Ridge & River demo. Set all three sections in each of North and South clear and leave Summit and Junction normal. South home stays at Stop until **South main** is locked. North home shows Approach. Align and lock South main to see both signals clear. Release the route to restore Stop and Approach. Existing saved plans retain their original settings.

The server calculates aspects from the same snapshot as interlocking. Saved signals use live readings even when the editor previews the drawing's initial turnout positions. Unsaved drafts and views without a current snapshot show Stop. Hiding block colors leaves signals visible. Only [signal-enforced test trains](#signal-enforcement) respond automatically. These indications grant no physical movement authority.

## Record a move

Select the location under **Last recorded / actions** in a roster row or open **Movements** and choose equipment. Record its destination and an optional note. Choose **Unknown** to clear an unreliable position. Roster search includes the last recorded location. Use **Refresh** if another operator has recorded a newer move.

The journal shows up to 50 entries at a time, with older pages available. Filter by equipment or choose **All equipment**. The journal retains the original equipment label, locations, time and notes after renames or deletions. Record a correction as a new entry. These manual records never command hardware or establish continuous occupancy.

## Assemble a consist

Open **Consists** and choose **New consist**. Name the train and select equipment in order from front to rear. Use the arrows to reorder it. Cars can form a group without a locomotive. Each member must be unassigned and share the same recorded location, including when all positions are unknown. Check the physical train separately.

Choose a destination and select **Record consist move** once. Every member gets the same location and a journal entry under the train name. If the consist has changed in another browser, refresh to see its current membership before retrying.

Use **Edit consist** to rename, detach or add members. Detach equipment before moving it individually or deleting it. **Disband** releases the whole train and preserves all positions, records and movement history.

## Define industries and commodities

Open **Industries** and add a commodity such as Coal. In **Track layout**, create the locations where cars will be spotted. Return to **Industries**, add Summit Mine at its siding and select Coal under **Produces**. Add Valley Power at its own service point and select Coal under **Consumes**.

**Potential shipments** now pairs Summit Mine with Valley Power. Each pair connects different service points in the same economy with matching commodities. This list does not evaluate connectivity or availability. The optional Economy screen calculates inventory and low-stock demand separately. Automatic assignments are optional and start disabled.

Use the pencil to change names, service points or commodity lists. Several industries may use one location. Remove industry links before deleting a commodity or location. Deleting an industry retains its service point and the commodity catalog.

## Configure the railroad

Open **Settings** to rename the railroad or set shared defaults. **Save defaults** stores the name and three whole-minute values in PostgreSQL. Manual advances start at 60 minutes and accept 1–525600. New car capacities start at 15 minutes for loading and 10 for unloading. Each accepts 0–525600, with zero allowing immediate confirmation. Operators can override these values for each advance or capacity. Changes leave existing capacities, orders and balances intact.

The server checks the railroad revision when saving defaults. The freight planning switch saves immediately and uses the same planner as **Freight**. Clock settings save separately and use the same simulation as **Economy**. Pause before editing the clock.

## Manage economies

An economy gives a group of layouts one clock and one freight planner. Sites describe physical spaces and do not determine economic membership. Upgrading keeps existing layouts, stock, orders, deadlines and receipts in **Main economy**. New layouts start with **No economy**.

1. As administrator, open **Economy → Manage economies**. Use **New economy**, enter a name and choose **Create economy**. The new clock starts paused. To rename the selected economy, edit its name and choose **Rename economy**.
2. Under **Layout assignments**, choose an economy beside a layout and select **Apply**. The outer mainline and inner railway can share a regional economy with a garage layout at another site. Assign a holiday layout to a different economy for its own date and speed.
3. Pause both affected economies before reassigning a layout. Finish or cancel active orders involving its industries or cars recorded there. Inventory stays with its industries. Choose **No economy** to freeze those balances and exclude them from planning. Completed receipts stay in the original economy.
4. Select the desired economy at the top of **Economy**, **Freight** or **Settings**. These pages remember that selection together. Overview and Dispatcher follow the selected layout instead. The simulation can keep running while you view a different economy.

Clocks, inventories, order generation and handling timers run independently. Cars with recorded locations are eligible for planning only in the economy containing that location. Unlocated cars are available to any planner, with at most one assignment per car. Commodity definitions, capacities, the roster and operating sessions remain shared. Session duration in simulated minutes follows the original economy even if renamed.

The freight planner can match industries on disconnected layouts in the same economy. Set up a [virtual connection](#transfer-freight-between-layouts) for cargo, or record a manual movement if you physically transfer the same car.

## Run an optional economy

Leave **Economy** untouched for a roster-only railroad. The simulation starts paused with no configured inventories. Existing industries continue to work.

1. In **Industries**, set a measurement unit for Coal, such as tons. Choose it before adding inventory. Changing units does not convert quantities.
2. In **Economy**, configure the mine's output with a capacity of 500, starting stock of 100 and production of 10 per simulated hour.
3. Configure the plant's input with a capacity of 250, starting stock of 54 and consumption of 4 per hour. Set the reorder threshold to 50 and target to 200.
4. Advance 60 minutes. The mine should show 110 tons and the plant 50. The plant needs 150 tons to reach its target. This is a suggestion. Enable planning in Freight or generate orders manually to allocate cars. Inventory moves only on confirmation.

**Clock settings** lets you set the calendar and a whole-number multiplier from 1× through 1440×. Changing the displayed date does not recalculate stock. Use **Advance** for manual operation or **Resume** for real-time or accelerated operation. Advance processes whole simulated minutes. Inventory stops at zero or capacity. Inputs and outputs run independently unless linked in a recipe. Amounts and rates accept up to three decimal places.

While running, the clock continues after the browser closes. Pause at the end of an operating session. By default the server restarts paused at the last saved tick. Enable offline progression to count downtime and resume a previously running clock on startup. The simulated calendar has no time zone or daylight saving adjustments.

Pause before editing inventory. Leave **Set stock** blank to keep the exact balance. Disable an inventory to preserve its settings without processing it. To remove an industry link or change a commodity's unit, first remove the affected inventories. Removal permanently discards those balances and settings. No simulation setting affects hardware controls.

## Crew switching lists

During an active operating session, open **Freight** and select **Claim job** beside an unclaimed order. Claiming adds you and the car to the session. **My jobs** filters the board to your open claims. **Unclaimed** shows work available for pickup. The highlighted step follows the recorded car location, handling time and order stage. Check the actual track before moving equipment.

Only the claimant can advance or cancel a claimed order. The claimant or admin can **Release job** for a handoff. This preserves the load, handling deadline and reservations. If someone signs out or loses access, admin can release their jobs. Claims coordinate freight work only. Other operators can still record manual car and consist positions.

**Sessions → Switching assignments** shows who claimed each order and whether it is active, released, cancelled, delivered or unfinished. A handoff creates separate entries for each claim. Ending a session releases unfinished claims and keeps the freight orders available. Solo operation can continue without claims or a session.

## Customer contracts

Pause **Economy**, find a consuming inventory and choose **Edit inventory**. Enable **Recurring customer contract** and set the quantity per cycle, simulated minutes per cycle and optional late discount. Keep the input enabled and the quantity within storage capacity. The contract replaces threshold replenishment for that input. Uncheck the box and save to restore its threshold and target.

For example, set River Power to 70 tons of coal every 60 minutes. A supplier price of 4 credits per ton yields a sale of 280 credits. With a 25% late discount, a late car earns 210 credits. Leave the discount at zero to use deadlines without a financial penalty.

- **Dispatch.** Choose **Generate orders** in Freight or enable generation on clock advances. Each cycle opens with the full delivery quantity, even if stock is above the reorder threshold. The planner deducts quantities already delivered and booked, including transfers, and limits new orders to available storage and siding space. A full customer must consume stock or free space before more can be booked. Earlier contract deadlines take precedence over later ones and regular demand. Existing assignments and crew switch lists keep their place.
- **Timing.** The first cycle opens when saved. A cycle of 60 minutes is due 60 simulated minutes later. Pausing freezes the countdown. Changing the displayed calendar leaves it intact. Freight, Workspace, manifests and Supply chain show the time remaining. In transit, the customer deadline is separate from the transfer arrival timer.
- **Settlement.** Confirm delivery by the due minute for full price. Each late car receives its own percentage discount on the rounded sale, rounded to cents. Production and transfer costs stay unchanged. **Freight → Recent deliveries** shows lateness and the credit reduction. Supplier sales and customer purchases both use the reduced price.
- **Renewal.** Early completion waits for the original deadline before opening the next cycle. Late completion opens the next cycle at confirmation. Only one cycle can be outstanding, even across long clock advances. Cancelling an unfilled load returns its quantity to the same cycle without extending its deadline.
- **Changes.** Finish or cancel open orders before editing inventory. Saving unchanged terms preserves progress. Changing quantity, period or discount starts a fresh cycle and clears partial progress. End contracts before moving the layout between economies.

## Dispatch suggestions

Open **Economy → Dispatch suggestions** for the selected economy. The panel appears when there are booked loads or unbooked demand. It shows up to three entries in each list initially. Choose **Show all suggestions** to expand it.

- **Booked loads** lists each shipment once. Use **Review order** to inspect a car assignment in Freight. For a transfer, use **Review transfers** and match the order number. A load in transit or being handled may still have time remaining.
- **Still to book** shows only the quantity left after reservations. **Check suppliers** opens the customer's supply chain. Verify available stock, connections, car capacity and siding space before generating orders.

Each list uses the earliest of the contract deadline, a linked recipe's first constraint in the next simulated hour, or a projected stockout within the hour for an independent consumer. Overdue contracts come first. For equal urgency, booked loads without a remaining timer come first, then the lower order number. Routine loads follow timed needs.

For example, an ore load for a mill that stops in 10 minutes ranks ahead of a routine load due in 25 minutes. If coal runs out at the same time, both inputs matter. Loading a supplier's output can free storage until the load is confirmed. A disabled recipe needs an inventory change before it can run.

Suggestions use current stock and consumption rates. They do not estimate travel time, reserve track, check route safety or authorize movement. A warning appears when the current stage alone would exceed a pending deadline. Reviewing suggestions never creates orders, changes crew claims or commands equipment.

## Industry performance

Open **Economy → Industry performance** and select an industry name to follow its supply chain. The list covers industries with commodity flows on layouts in the selected economy. It combines current inventory with cumulative results across operating sessions and solo operations.

- **Unbooked demand** shows the remaining quantities to book after reservations. A booked load can still be in transit. Check the production constraints to see whether the plant can run until it arrives.
- **Production constraints** shows the first input or output that would stop a linked recipe within the next simulated hour, including ties. This projection uses current stock and free space, assuming no deliveries or pickups. A disabled flow stops the recipe.
- **Late or overdue contracts** includes customers with an overdue obligation or a late receipt, ordered by late load count. Compare this count with the total number of contract loads. Each confirmed car counts once, including split orders. A car delivered on the due minute is on time. The longest delay uses simulated minutes. Independent orders only contribute to received and sent counts.
- **Lowest utilization first** ranks measured industries by productive minutes divided by enabled recipe minutes. For example, a mill that runs for 30 minutes and then lacks ore for 30 minutes records 50% utilization. Each minute counts once regardless of the number of inputs or outputs. Check current constraints to investigate possible causes. Past causes are not recorded.

Migration 041 starts measuring linked recipes on the next clock advance. The clock records the same whole minutes used for production, including offline catch-up. Time with a disabled recipe or independent flows is excluded. Totals stay with the industry and economy across recipe edits. Moving a layout to another economy keeps the prior measurements separate. No measured runtime means there is no sample yet. Delivery counts use all available receipts with recorded industry identifiers.

## Follow a supply chain

In **Economy → Supply chain**, choose an industry or select a supplier or customer to follow its connections. On small screens the diagram runs from top to bottom. Each industry shows its site, layout and location.

Partners produce or consume the same commodity at another location in this economy. A match does not establish a physical route, a transfer service or an available car. Only numbered loads are booked. Choose **Open freight** to arrange work, confirm arrivals or collect a shipment.

- **Available** excludes assigned and loading quantities. Loaded cargo has already left the supplier’s stock.
- **Needed** shows unbooked demand under the threshold or contract rule after accounting for all inbound loads, including transfers. For example, a 140-ton shortfall with 70 tons in transit still needs 70 tons.
- **Needs attention** flags low stock, full storage or a blocked recipe. Check the highlighted input or output. A missing partner may require a new industry flow or a layout in the same economy.

**Next simulated hour** appears for industries with a recipe. **On hand** shows how many whole minutes the recipe can run with current materials and storage, plus the output for that time. The shortest input supply or output storage limit sets the pace for every linked flow. A disabled flow stops the recipe. The forecast assumes no outbound pickups.

**With booked inputs** appears when receiving every booked input before the hour begins would increase production. It includes cargo between layouts and caps each input at storage capacity. Orders alone never increase inventory. Use **Open order** on a numbered carload to work it in Freight. For cargo between layouts use **Open freight** to manage the transfer.

## Run the steel mill demo

After server startup, choose an initialized database with no railroad. Run `scripts/railroad demo steel` from the repository root for Docker Compose or `scripts/railroad --native demo steel` with the PostgreSQL client variables set for a native install. Refresh the browser. This optional Pine Ridge & River scenario has one batch of materials, zero-minute handling and automatic planning on clock advances. The quantities are illustrative.

| From | Load | To |
| --- | --- | --- |
| Summit Mine at Pine Ridge | 12 tons of coal | River Steel at River Bend |
| Ridge Quarry at Pine Ridge | 18 tons of ore | River Steel at River Bend |
| River Steel at River Bend | 24 tons of steel | Valley Works at West Yard |
| Valley Works at West Yard | 12 crates of parts | Summit Warehouse at Pine Ridge |

1. In **Freight**, select **Generate orders**. In **Economy → Supply chain**, follow River Steel. Its current runtime is zero. The two booked loads would allow a full hour.
2. Open either order. Start and confirm loading, record the loaded car at River Bend, then start unloading and confirm delivery. Advance 60 simulated minutes. The mill waits for its other input and keeps the first delivery intact.
3. Deliver the second input. Advance 60 minutes. River Steel consumes both materials and the planner assigns the steel to gondola 401.
4. Deliver the steel to West Yard. Follow Valley Works and advance 60 minutes. The planner assigns 12 crates of parts to boxcar 501.
5. Deliver the parts to Pine Ridge. Confirm the warehouse holds 12 crates and Freight shows four receipts.

To run a chain on your own railroad, configure compatible cars for each commodity, customer reorder thresholds and targets, and a recipe at each converting industry. Enable **Generate on clock advances** in Freight for automatic assignments. The planner checks demand, available stock, cars and siding space each time the clock advances.

## Production recipes

1. In **Industries**, give the same industry both inputs and outputs. For a steel mill, add coal and ore as inputs and steel as an output.
2. Pause **Economy**. Configure and enable all three inventories. For example, set hourly rates of 12 tons of coal, 6 tons of ore and 9 tons of steel. Provide starting stock or arrange deliveries and leave space for the steel.
3. Under **Production recipes**, expand the mill, select all three commodities and choose **Save recipe**. Each industry supports one linked group. Leave unrelated inventories unchecked.
4. Advance or resume the clock. With only 3 tons of ore, the mill can run for 30 minutes, consuming 6 tons of coal and producing 4.5 tons of steel.

The recipe stops if a member is disabled or there is too little material or storage for another whole minute. The status identifies the limiting inventory. Replenish inputs or ship outputs through Freight. Production resumes on the next clock advance once conditions allow. Missed production does not accumulate.

Edit hourly rates in the inventory forms. To restore independent operation, clear every recipe checkbox and save. For freight margins, use production cost for processing expenses only if purchased materials are already recorded as purchases.

## Compare sessions

In **Sessions**, review a completed session and select **Pin for comparison**. Choose **Review** on another completed session, including one on an older history page. The pin lasts while you stay on Sessions. **Clear comparison** removes it. History bars show deliveries relative to the highest count on the visible page.

The table always shows the earlier session first. Change is the later value minus the earlier one. Moves and deliveries cover the whole railroad. Deliveries per hour uses elapsed wall time, including breaks, so short runs can give high rates.

Financial rows compare each economy separately. Profit per delivery divides operating profit, including extra expenses, by tracked deliveries. Rates are rounded to two places before comparing. A dash indicates missing records or an undefined rate. An expense-only shift can show a loss with no profit per delivery. Check the recorded rates and tracking coverage before attributing a change in profit to crew performance.

## Railroad finances

Tracking starts off. In **Economy → Railroad finances**, pause the selected economy and choose **Edit railroad rates**. Check **Track railroad finances**, set a freight fee and operating cost per delivery, then save. Use simulated credits with up to two decimal places. Enter zero for either rate if appropriate.

- **Confirm delivery** records one freight fee and one delivery cost using the rates then in effect. A multi-car order split into separate assignments earns one fee per confirmed receipt. Empty moves, transfers and order generation alone earn nothing. Check **Freight → Recent deliveries** for the recorded amounts.
- **Sessions** shows operating profit by economy. During an active session enter an expense description and amount under the relevant economy. Use **Void** to correct an entry, then record the replacement. Both the entry and its correction remain visible with the crew names. Closing a session locks its expenses.
- **Economy** shows lifetime totals for the selected economy, including deliveries outside sessions. Each delivery belongs to the session active at confirmation, even if loading began earlier. All tracked receipts count, including those beyond the recent history list. Changes to rates or disabling tracking preserve historical totals. Untracked deliveries stay unpriced.

Operating profit equals freight revenue less delivery costs and additional expenses. For example, two deliveries at 25.50 credits earn 51.00. At 4.25 per delivery plus 7.20 for fuel, operating profit is 35.30 credits. Avoid counting the same fuel in both the per-delivery rate and session expenses.

These simulated railroad accounts are independent of industry sales, contract discounts, production costs and transfer fees. No customer balance is debited for the railroad fee. A loss never stops dispatch or control.

## Industry accounts

Pause the simulation in **Economy** and edit a producing inventory. Set the sale price and production cost per unit in credits. Both default to zero. Finish outstanding orders for that inventory before changing its rates.

**Industry accounts** shows cumulative figures for the selected economy. A confirmed delivery records a supplier sale and an equal customer purchase. The supplier pays production costs on the delivered quantity. The customer also pays any transfer fee. For example, 70 tons sold at 2.25 credits per ton with a unit cost of 1.10 earns the supplier 80.50 credits after costs. With a 7.25 transfer fee the customer spends 164.75.

Freight margin equals sales less production costs, purchases and transfer fees. An industry that only consumes goods will show a negative margin because the simulation does not model its outside revenue. Balances do not limit orders. Old receipts without pricing remain in history and are excluded from accounts.

## Transfer freight between layouts

For example, a barge can take 70 tons of coal from an outer loop to an inner railway. Each railway uses its own cars, even if the models run on different gauges.

1. As an operator or administrator, select the shared economy in **Freight**. Open **Connections → New connection**. Choose an existing location on each layout as a terminal. Create a separate connection for the reverse direction.
2. Set travel time in simulated minutes, simultaneous loads, credits per departure and automatic or manual arrival. Check that a compatible car at the other end can hold the entire load.
3. Load an order for a customer on the receiving layout. Record the loaded car at the departure terminal and choose **Send cargo**. The car and crew are free for other work. The trip keeps its original settings if the connection changes.
4. Run or advance the economy clock. For manual arrivals, confirm arrival once the countdown reaches zero. Arrival frees a slot even if the cargo waits at the terminal.
5. Record an available, in-service car at the receiving terminal. Select it and choose **Confirm pickup**. Take it to the customer and complete normal unloading and delivery.

Each order supports one transfer without splitting. Check physical gauge compatibility yourself. Freight shows transfer fees at departure. Industry accounts include them on delivery. It never moves either car. Collect pending cargo before removing a connection. Remove attached connections before changing a layout’s economy.

## Operating workspace

Open **Operations → Workspace** or choose **Open workspace** on a Freight order. Operators and administrators can work a [train manifest](#train-manifests) or an individual order. The job sheet focuses on one car at a time. The tab remembers the selected order separately for each user and economy. Refreshing the page does not reclaim a throttle. Use **Return to freight** to focus an active order in the full switching list.

1. During a session, choose **Claim job**. A freight claim coordinates the order. Taking the layout cab is a separate action. To hand off work, stop and release the cab, choose **Release job**, then have the next operator claim it. Solo work can proceed without a claim.
2. If the car already belongs to a consist, review that lineup. Otherwise choose an existing powered consist or record individual car moves. To assemble a pickup, verify the train has arrived and record it at the car’s location. Then add the car to the consist. This appends the car without changing the locomotives’ orientation or trim. Use **Consists** to create or reorder trains.
3. Use **Take control** for the layout simulator. On narrow screens use **Jump to cab** and **Job sheet**. The emergency stop stays visible during normal workspace driving. Stop and release before switching jobs or recording a move. This page never commands decoder hardware. A movement entry records the entire selected consist at the stated location. Verify the location before submitting.
4. Follow the highlighted switching step. Start loading or unloading at the correct location. When the clock is paused, advance by the remaining handling time or resume the clock. Clock changes affect the entire selected economy. Confirm loading or delivery separately when handling finishes.
5. After delivery, choose another order. The workspace never automatically selects the next train. Use **Freight** to generate orders or arrange transfers between layouts. Use **Sessions** for the crew summary and closeout.

The workspace uses the existing freight, movement, clock, consist and layout throttle APIs. Its controls reflect the latest observed state. A job claim does not reserve track or prevent manual movement entries from other screens. Check the actual layout before moving equipment.

## Train manifests

A manifest lists the active orders in the selected economy for cars coupled to a named consist. The server already saves consist membership, locations, orders and claims. Reopen any attached order after a restart or use **View train** with no job selected. No separate copy of the freight ledger is needed.

The switch list groups cars by their next handling location, with work at the current stop first. Other stops follow the first occurrence in the lineup. Each row shows the car, cargo, supplier, customer, owner and next action. Select a row to work that order. The list does not calculate track access or reserve a route.

### Siding capacity and handling spots

In **Track layout → Locations**, edit a location. **Car limit** controls new orders and warns crews about crowded arrivals. Leave it blank or use zero for no limit. Counts include all cars with a recorded location, including passenger cars and cabooses, and exclude locomotives. Allow room for power when choosing your limit. The count cannot establish track clearance or occupancy.

Enter comma-separated names under **Loading spots** and **Unloading spots**. Industries at the same location share these spots. Use the same spelling in both lists for a dock that can serve either direction, one car at a time. A blank list allows unrestricted handling in that direction.

In **Freight** or **Workspace**, position the car and select the actual spot before starting handling. The server holds it until the crew confirms loading or delivery, or cancels the loading order. An expired timer alone does not free the spot. A busy spot cannot be removed or renamed. Spot use tracks handling only. A car stays at its recorded location after handling until a crew records a move.

**Read the two forecasts**

- **Freight** counts distinct cars already at a location plus active orders requiring a pickup or delivery there in the selected economy. This assumes no departures. For example, one parked car and two incoming orders need three spaces if they overlap.
- **Local switch list** follows the selected train in step order, including cars that ride through, pickups and empty setouts. Other trains stay at their recorded positions. Reordering steps recalculates the estimate.

**How order generation uses space**

**Generate orders** and **Generate on clock advances** check the Freight forecast before each assignment. A full supplier can serve a car already there. A new delivery requires a free customer space, even if the proposed car is currently at the customer. The planner assumes no departures. A shipment between layouts still counts at the customer while its cargo is in transit without a car.

For example, River Bend has one parked hopper. A limit of two allows one incoming order. Record the parked hopper leaving, then generate again or wait for the next automatic planning cycle. Cancelling a job removes its planned arrival. A delivered car still counts until it leaves.

Lowering a limit keeps existing orders. The planner checks the assigned freight car at the endpoints only. The local forecast also counts the rest of the train. Check it before moving. Crews can still record actual moves, and neither forecast grants track access.

### Empty car requests

When the planner assigns an empty car away from the supplier, **Freight → Empty car requests** shows the move needed to start that order. The same rule applies to **Generate orders** and **Generate on clock advances**. The planner prefers compatible cars at the supplier, then cars on the supplier’s layout. An unlocated car needs a recorded position before a local can collect it. Check the car is actually empty before coupling.

The request comes from the active order and the car’s recorded location. It follows the order’s crew claim and does not reserve more inventory or siding space. Cancelling the order removes the request. Moving the car to the supplier clears the request. If it leaves again before loading, the request returns.

1. Choose **Open request**. For an uncoupled car, select a train under **Consist for pickup**. Alternatively choose **View train** with no order selected to see requests for that train.
2. Expand **Local switch list** and choose **Supply empty for #…**. The train, car and supplier must be on the same layout. The server adds a pickup at the recorded position unless the car is already aboard, followed by a setout at the supplier. Only one train can plan the same order at a time.
3. Confirm pickup after coupling, record arrival after moving and confirm the empty setout after uncoupling. If the job or position changed, remove the stale steps and review the request again.
4. Use the original order to start loading or release the claim for another crew. A planned empty setout on the coupled train must be confirmed or removed before loading. No delivery receipt is issued for the empty move.

For a train that will keep the car through loading and delivery, add the full **Freight order** instead. **Reposition empty car** remains available for unassigned cars. Empty requests do not select a train, operate equipment or transfer cars between layouts.

### Local switch list

If a planned pickup moves or joins another train, the list flags the car and hides capacity estimates after that step. When that pickup is next, the list withholds its arrival and pickup buttons. Verify the car’s position. Record a return only if it actually happened, or remove and replan that car’s work. Removing planned work preserves the underlying order and location.

Use **View train** with no job selected or open an order already on the train. Expand **Local switch list** to plan pickups before coupling. Each named train with a serviceable locomotive has one shared list per economy. All stops must be on the train’s current layout.

- Add an order to schedule any pickup, loading and delivery still needed. The manifest shows the order once its car is coupled.
- Choose an empty car and destination to schedule a setout. An uncoupled car gets a pickup at its recorded location first. The server treats an unassigned freight car as empty. Check the actual car before moving it.
- Add a visit for a stop without car work. Move steps earlier or later to interleave cars while preserving each car’s sequence. Removing a car’s step drops its remaining work from the plan and leaves the order and train intact.

The server saves each edit and up to 128 remaining steps. Disbanding the train deletes its list. The switch list estimates arrival counts without reserving cars or track, setting routes or issuing throttle commands. Coordinate with the crew before moving. If another operator changes the plan, review the current first step. If a car moves elsewhere or its assignment changes, remove its remaining steps and plan again.

**Demo run**

1. Generate the demo coal orders. In **Workspace**, select **Twin Peaks** under **View train**. Add one coal order and then plan an empty move for hopper PRR 303 from River Bend to West Yard.
2. After reaching Pine Ridge, record arrival. Once coupled, choose **Confirm pickup**. Reopen the same train after a restart to resume here.
3. Open the order. Start loading, advance the demo clock 15 minutes and confirm loaded. Choose **Verify load** in the list.
4. Record arrival at River Bend after moving the train. Start unloading, advance 10 minutes and confirm delivery. **Verify delivery** checks the receipt. The delivered hopper stays on the train.
5. Confirm pickup of PRR 303 at River Bend. Return to West Yard, record arrival and confirm the empty setout after uncoupling. Check that 303 remains at the yard and that the run produced one receipt.

### Run the two-hopper coal extra

1. On a fresh Pine Ridge & River demo, start a session and generate both coal orders. Open one in Workspace. Choose **Twin Peaks**, record the train at Pine Ridge and add the hopper. Under **Available here**, pick up the other order and confirm **Add car to Twin Peaks**.
2. Choose **Claim manifest**. The action claims all remaining unclaimed orders on this train in the selected economy. If the lineup, active session or claim IDs changed, or someone else owns a job, the whole action fails. Refresh and review the list. A single order still has individual claim controls.
3. Start loading each car. With the clock paused, advance 15 minutes once, then confirm both loads individually. The workspace blocks driving and movement recording while another car is being handled. An order moves to River Bend on the switch list when its load is confirmed.
4. To hand over the train, stop and release the cab, then **Release manifest**. Have the other operator **Claim manifest** and take the cab separately. A release does not reserve the train for a particular successor. Individual job claims remain independent of control ownership.
5. Record Twin Peaks at River Bend once. Start unloading both cars, advance 10 minutes and confirm each delivery. Expect two receipts. Choose **Set out** on a selected hopper to uncouple it at the recorded location. This preserves locomotive trim and orientation and changes neither the car's position nor the ledger.

A setout removes a car's job from the train sheet. Its active order and any claim stay with the car. Adding another car brings its existing order onto the sheet without claiming it. Use **Consists** for other lineup changes. Transferred freight awaiting a receiving car remains in **Connections**.

## Dispatch a carload

If the assigned car belongs to a consist with in-service power, open its throttle from the order. The layout cab displays the job, recorded car position and switching steps. Opening it leaves control unclaimed. Choose **Take control** when ready. Stop, release and select **Return to freight** to focus the order in its original economy. Driving never records a move or completes a delivery.

1. Create a hopper and set up the mine and power plant example above at different locations. In **Freight**, select the hopper and Coal. Enter 70 tons, 15 loading minutes and 10 unloading minutes. Each car can have separate capacities for different commodities.
2. Select **Generate orders**. Alternatively enable **Generate on clock advances** for automatic planning. The planner assigns one order per available compatible car, splitting demand across cars and reserving supplier stock. It checks [siding space](#siding-capacity-and-handling-spots) and favors cars already at the pickup location. Route connectivity, turnout state and physical clearance remain the operator's responsibility.
3. Follow the switching list. Record the empty car at the pickup point using **Movements** or move its entire consist. Select **Start loading**. Advance or run the simulation for 15 minutes, then **Confirm loaded** to debit the source. This does not move the car.
4. Record the car at the customer, select **Start unloading**, and advance 10 simulated minutes. **Confirm delivery** credits the customer, archives a receipt and frees the car for another order.

You can cancel before confirming a load. With automatic generation enabled the next clock advance can assign the released car again. A car being loaded or unloaded blocks recorded movement of its consist. Finish pending orders before editing affected capacities, service points or inventory settings. The planner never issues physical commands. Recent deliveries shows up to 50 receipts.
