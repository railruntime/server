# RailRuntime — Local server

Create one railroad, add locomotives and rolling stock, and search by type or road number. Use the pencil action to edit a record in place. The trash action permanently deletes only the selected equipment after confirmation. There is no undo. The Go server embeds the React interface and saves the roster in PostgreSQL. After installation it runs without internet access or connected hardware.

After setup, the root address opens **Overview**. Use the sidebar on desktop or **Menu** on smaller screens. Each screen has a bookmarkable address such as `/#/track-layout`. Back and Forward return to screens. Save edits before navigating away. Select **Roster** to manage equipment. Overview shows simulation time, equipment and named consists, manual location counts, open switching orders, enabled inventory balances, low stock and recent activity. Delivery times use the simulation clock. Movement times use the browser's local time. Recorded locations cannot establish occupancy.

**Live** means the browser is receiving change notifications from the local server. Other signed-in screens refresh after a saved change or a simulation tick. While **Reconnecting**, visible tabs check for changes every ten seconds. Returning to a tab also refreshes it. If Settings or Economy warns about a conflicting edit, copy any values you want to keep before discarding your draft.

Overview reads separate endpoints that can reflect slightly different moments. If a refresh fails, the previous snapshot stays visible with a warning. Select **Refresh** to retry.

## Simulated throttle

Open **Operations → Throttle** and choose an in-service locomotive. This is a software simulator. It never drives hardware, consumes inventory or moves roster markers. Viewers can watch. Operators and administrators can take control, apply a target speed or step by five percentage points, change direction at zero, switch lights and bell, and sound a one-second whistle. Under **Simulator settings**, you can also simulate a link failure.

### Cab mode

Choose a locomotive or consist, then select **Cab mode**. The cab fills the window and requests browser fullscreen when supported. The orange arc shows simulated speed on a 0–100% scale. The white triangle marks the current target. Drag the slider and select **Apply** to change the target, or use **−5** and **+5** for immediate steps. The speed limit still applies.

The emergency stop stays at the top for operators. Scroll down for functions, ownership and consist details. Use **Exit cab** (the inward arrows on narrow screens) or Escape to return to the standard throttle. Switching views keeps the same controller and speed. Use **Approve transfer** to hand off directly, or **Release control** to make the cab available to anyone with driving permission. Hiding the tab still lets the control lease expire.

### Drive on the track plan

1. Save a named route with continuous section coverage. In **Track layout → Blocks**, set the simulated sections to clear.
2. In **Throttle**, choose a locomotive or consist and **Take control**. Stop in Forward with the emergency latch reset. Select the route and choose **Align and lock** or use an existing lock.
3. Enter the total train length and the speed at 100% throttle in drawing inches per second. Choose **Place on track**. The first section becomes occupied. The same route controls and map are available in **Cab mode**.
4. Drive with the normal speed controls. The map follows actual simulated speed including momentum. Stop before reversing. Backing up returns along the same path and disables automatic release for that run. The cab stops at the entrance when backing up, retaining occupancy. Forward travel stops when the rear clears the exit. Release a remaining lock when clear.

Emergency stop, simulated link loss or loss of control stops the train in place. Reclaim the same cab to resume. To abandon the run, stop and use **Remove train** in Dispatcher. This leaves affected readings unknown. Signals remain advisory. The map supports one cab-driven or automatic test train per independently locked route. Recorded equipment positions do not change.

### Run multiple trains

1. Prepare separate detected routes. Routes cannot share segments, blocks, turnouts or a conflict group while locked. Assign a shared conflict group to crossings that must exclude each other.
2. Have each engineer take a different locomotive or consist in a separate visible Throttle or Cab Mode window. Choose an available route, lock it and place the train. A dispatcher can also launch automatic test trains on other locked routes.
3. In **Dispatcher → Layout and trains**, select a train below the map to highlight its route and inspect its switches. The train icon matches its map color. Use the route name to distinguish trains when colors repeat. Each train has independent detector progress, stop state and route release.

A stopped train still occupies its route. A locomotive already placed on the layout cannot be placed a second time, including through a consist. Remove a parked train before reassigning its locomotives. If a command conflicts with another change, check the refreshed state before retrying.

### Drive a consist

1. In **Consists**, add locomotives in front-to-rear order. Cars may be anywhere in the list. Choose **Front** or **Rear** for each locomotive and enter a speed trim from −20% to +20%. Save the consist.
2. Open **Throttle** and select the named consist. At least one locomotive is required and all locomotives must be in service. Release individual controls, reconnect disconnected engines and reset any latched stops first.
3. Select **Take control** to claim all locomotives together. Each row shows its simulated direction, speed and target. A rear-facing engine runs in reverse when the consist goes forward. At a group target of 50%, −10% trim gives a 45% target. Controls respect the most restrictive adjusted speed limit and momentum rates.
4. Use the function buttons for the first locomotive only. Stop and release the consist before editing individual performance or functions. Saving a consist edit or disbanding it stops and releases group control. Manual recorded movements remain separate.

An operator viewing an individual member can emergency-stop its active consist. Reset from the group throttle before releasing. If control ends while latched, reset the affected locomotives individually before taking the group again.

### Tune a locomotive

To change how a locomotive drives, take control while stopped and open **Simulator settings → Performance**. Set a speed limit from 1 to 100%. Turn on **Simulate momentum** to ramp speed gradually. Acceleration and braking are percentage points per second. For example, a 60% limit with acceleration 10 and braking 20 takes six seconds to reach the limit and three to stop. Save the settings to PostgreSQL with **Save performance**. Saving switches all functions off. The default is a 100% limit and instant response.

The large reading shows simulated speed. The slider and step buttons change the target. **Stop** sets the target to zero and applies braking when momentum is on. Wait for both readings to reach zero before reversing, releasing control or saving settings. **Emergency stop** immediately clears both readings.

To customize a locomotive, take control, stop and open **Simulator settings → Function profile**. Check the buttons you want, give each enabled button a unique name and choose **Toggle** for an on/off switch or **Pulse** for a one-second activation. Headlight, bell, whistle and cab light start enabled. Smoke, engine sound and two accessory slots are optional. Select **Save profile** to switch off all functions and update other browsers. PostgreSQL keeps each locomotive’s profile across restarts. Live switches, speed and ownership reset. Buttons show simulated state only. They do not play audio or generate visual effects.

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

- **Active** shows throttles held by operators, including those stopped. The totals count each active consist once and each operator username once. Moving counts controlled throttles with nonzero simulated speed.
- **Faults** shows latched emergency stops and simulated link loss. Reconnect or reset from Throttle. A refresh warning means the browser may be showing older readings.
- **All** includes idle locomotives. **Not opened** means the server has no simulator reading for that locomotive since startup. Connected refers to the virtual link only.
- Search by operator, consist or locomotive. A member match shows the entire active consist, including the adjusted speed and direction of each engine.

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

## Docker Compose

From this directory with Docker Compose v2 and OpenSSL installed, create a local password once and build the containers. Keep the same password when reusing the database volume.

```sh
test -f .env || (umask 077 && printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env)
grep -q '^RAILRUNTIME_PASSWORD=' .env || (umask 077 && printf 'RAILRUNTIME_PASSWORD=%s\n' "$(openssl rand -hex 24)" >> .env)
docker compose up --build -d
```

Sign in as admin with the RAILRUNTIME_PASSWORD value in the private .env file. Keep it separate from the database password. Change it and recreate the server container to rotate the administrator password. Named accounts keep their own passwords. Login sessions expire after 12 hours or server restart.

Open [localhost:8080](http://localhost:8080). For a remote home server, run `ssh -L 8080:127.0.0.1:8080 user@server` from your workstation and open the same address there.

Use `docker compose logs server` for startup errors, `docker compose restart server` to restart the application, and `docker compose down` to stop both services. The named volume holds the roster. Removing the volume erases it. Start again with `docker compose up -d`.

## Native development

Use Node 22.24+, npm, Go 1.26.12 and a dedicated PostgreSQL database. Set `RAILRUNTIME_PASSWORD` to a private random password (16–512 bytes) and `DATABASE_URL` to a pgx connection string for a role that can create tables. The server applies the initial schema on startup.

```sh
npm --prefix web ci
npm --prefix web run build
go run -buildvcs=false ./cmd/railruntime
```

Rebuild the web assets before restarting Go after frontend changes. The default address is 127.0.0.1:8080. Check database connectivity with `GET /api/health`.

## Backup and recovery

Run `scripts/railroad` from this directory on the host with Bash, GNU coreutils and Docker Compose v2. After upgrading, run `docker compose up -d --build` once to apply the database service environment. Use a dedicated RailRuntime database. The archive includes **everything in that database**, including original photos, metadata and password verifiers for named accounts. Protect backups and review account access after restoring an older copy. It excludes environment passwords, PostgreSQL roles and browser sessions.

1. Pause the simulation if you want a specific stopping point. Online backups also work. Choose a new directory each time.

   ```sh
   mkdir -p backups
   scripts/railroad backup backups/before-session
   ```

2. Copy the entire directory to private storage off the server. The dump is compressed and unencrypted. Keep a separate secure record of configuration and credentials. Only restore trusted archives. PostgreSQL restores can execute code. The checksum detects accidental changes and cannot establish who made a backup.

3. Test recovery into a **new** database on the same cluster. For recovery on a new installation, initialize the database service first with `docker compose up -d --wait db`. Use a compatible PostgreSQL version and a role with permission to create databases.

   ```sh
   scripts/railroad restore backups/before-session railroad_recovered
   ```

4. Check the reported name and counts. If recovery fails, leave the server on the original database. A failed restore can leave a new database behind. Investigate and retry with another unused name. Never switch to a failed restore.

5. To switch, stop the server with `docker compose stop server`. Record the previous `RAILRUNTIME_DB` setting, then set `RAILRUNTIME_DB=railroad_recovered` in `.env` and run `docker compose up -d` for both services. Sign in again and inspect the roster, photos, layout, balances and open orders. The restored clock starts paused even when offline progression is enabled. Verify actual equipment positions before resuming.

6. To roll back, stop the server, restore the previous setting (unset defaults to `railruntime`) and run `docker compose up -d`. Edits on the two copies stay separate. Pause the original clock before switching to avoid offline progression on rollback.

For native operation install the PostgreSQL 19 client tools, set libpq variables such as `PGHOST`, `PGUSER` and `PGDATABASE` and use `scripts/railroad --native backup DIRECTORY` or `scripts/railroad --native restore DIRECTORY NEW_DATABASE`. The script does not read `DATABASE_URL`. Stop the server and update both its `DATABASE_URL` and your shell's `PGDATABASE` when switching. Use lowercase database names beginning with a letter, followed by letters, digits or underscores, up to 63 characters.

## Verification

Run `npm --prefix web test` for geometry and interface model checks. After building the UI, run `go test ./...` and `go vet ./...`. Set `TEST_DATABASE_URL` to a dedicated test database to enable the persistence test. It creates and drops an isolated schema and needs permission to create schemas. Without that variable the database test skips.

On a disposable local PostgreSQL cluster with native client tools and permission to create databases, run `RAILRUNTIME_TEST_CLUSTER=yes scripts/test-backup`. It creates and removes its own test databases.

The native demo was exercised with Chrome and PostgreSQL 19. Docker Compose deployment still needs a smoke test.

[Demo checklist](ROADMAP.md) · [Architecture](ARCHITECTURE.md) · [OpenAPI](api/openapi.yaml) · [Contributing](https://github.com/railruntime/.github/blob/main/CONTRIBUTING.md)

Licensing awaits founder approval.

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

### Named routes

1. In **Track layout → Turnouts**, set the positions you want to trace. Select the first segment and choose **Trace A → B** or **Trace B → A**. The path must cross at least one configured turnout.
2. Enter a route name, choose **End route at**, then **Add route**. You can restore the starting positions before **Save plan**. The path keeps its original direction and track choices. Rename or remove routes in the Plan panel.
3. In **Plan → Named routes**, choose an occupancy rule. Full coverage requires every segment to belong to a clear block. **Allow unassigned track** skips segments without a block. Both rules reject occupied and unknown blocks, including incomplete detector coverage. Save the plan.
4. In **Dispatcher**, select a route. A dashed blue outline previews the path. A solid outline means the switches match. Only **Locked** reserves those simulated switches. Operators and admins can choose **Align and lock** even when the switches already match.
5. Use **Release route** after the blocks clear. Release leaves the switches in place. Closing the browser leaves the lock active. Any operator or admin can release it when the rule permits. Release all routes before saving plan changes.

Routes sharing a segment, block or turnout conflict automatically. For other conflicts such as a diamond crossing, give both routes the same **Conflict group**. The server does not infer conflicts from crossing lines alone.

Locks are shared during a server run. Restarting the server clears locks and detector readings. The route lock protects simulated turnout positions. It does not enforce signal aspects, control physical hardware or grant movement authority.

### Automatic route release

Under **Track layout → Plan → Named routes**, choose **Route release** for each saved path. Manual is the default. Automatic modes require full coverage and at least two distinct sections. Assign sections in **Blocks**. The editor lists them in the direction of the trace and combines adjacent segments with the same detector. Returning to an earlier section is ambiguous and prevents automatic release.

- **Automatic · in order** accepts gaps. For example, occupy West, clear West, occupy East, then clear East.
- **Automatic · overlap** requires the next section to become occupied before the current section clears. Occupy West, occupy East, clear West, then clear East.

After locking the route, change simulated readings in **Blocks** and follow progress in Dispatcher. All sections must enter and clear in order and every route block must be clear. A missing overlap, an unknown reading or an unexpected transition in a route block disables automatic release for that lock cycle. Once clear, use **Release route** manually. Lock again to start a new sequence.

These readings cannot identify a train or prove it traversed the route.

### Run a test train

1. Use a saved named route with a detector section on every segment. Adjacent segments can share one detector. The path cannot return to a previous detector. In **Track layout → Blocks**, initialize the route blocks to clear.
2. Open **Dispatcher**, select the route and choose **Align and lock**. Set the train length in inches and speed in inches per second. Choose **Run test train**.
3. Watch the train in Dispatcher, Overview or Blocks. Its front occupies each section and its rear clears it. Signals respond to the resulting block states. The run follows the locked path regardless of signal aspect. Automatic routes release after the rear leaves. Manual routes stay locked.

Operators and admins can pause, resume or remove each test train from its own row below the map. Closing a browser leaves it running. Manual detector edits on its blocks are disabled during the run. **Remove train** changes its occupied sections to unknown and leaves the lock in place. Restore simulated readings in Blocks before manual release.

The test train uses wall-clock time, independent of the economy clock, cab throttle and roster positions. Restarting the server discards the run.

### Simulated signals

In **Track layout → Signals**, tap beside the track to place a signal. Choose its protected block, an optional following block and an optional turnout position. Select **New signal** to place another. Tap an existing signal to edit it, then tap empty space to move it. Save the plan and use **Blocks** to set simulated readings.

| Aspect | Rule |
| --- | --- |
| Stop | The protected block is occupied or unknown, or the required turnout is misaligned. |
| Approach | The protected block is clear and the turnout requirement is satisfied, but the configured following block is occupied or unknown. |
| Clear | The turnout requirement is satisfied and every configured block is clear. |

Draft plans show Stop. Signals remain visible on Overview and Dispatcher when block colors are hidden. These simplified rules do not enforce routes or control trains.

## Record a move

Select the location under **Last recorded / actions** in a roster row or open **Movements** and choose equipment. Record its destination and an optional note. Choose **Unknown** to clear an unreliable position. Roster search includes the last recorded location. Use **Refresh** if another operator has recorded a newer move.

The journal shows up to 50 entries at a time, with older pages available. Filter by equipment or choose **All equipment**. The journal retains the original equipment label, locations, time and notes after renames or deletions. Record a correction as a new entry. These manual records never command hardware or establish continuous occupancy.

## Assemble a consist

Open **Consists** and choose **New consist**. Name the train and select equipment in order from front to rear. Use the arrows to reorder it. Cars can form a group without a locomotive. Each member must be unassigned and share the same recorded location, including when all positions are unknown. Check the physical train separately.

Choose a destination and select **Record consist move** once. Every member gets the same location and a journal entry under the train name. If the consist has changed in another browser, refresh to see its current membership before retrying.

Use **Edit consist** to rename, detach or add members. Detach equipment before moving it individually or deleting it. **Disband** releases the whole train and preserves all positions, records and movement history.

## Define industries and commodities

Open **Industries** and add a commodity such as Coal. In **Track layout**, create the locations where cars will be spotted. Return to **Industries**, add Summit Mine at its siding and select Coal under **Produces**. Add Valley Power at its own service point and select Coal under **Consumes**.

**Potential shipments** now pairs Summit Mine with Valley Power. Each pair represents a possible shipment based on matching commodities. This list does not evaluate connectivity or availability. The optional Economy screen calculates inventory and low-stock demand separately. Automatic assignments are optional and start disabled.

Use the pencil to change names, service points or commodity lists. Several industries may use one location. Remove industry links before deleting a commodity or location. Deleting an industry retains its service point and the commodity catalog.

## Configure the railroad

Open **Settings** to rename the railroad or set shared defaults. **Save defaults** stores the name and three whole-minute values in PostgreSQL. Manual advances start at 60 minutes and accept 1–525600. New car capacities start at 15 minutes for loading and 10 for unloading. Each accepts 0–525600, with zero allowing immediate confirmation. Operators can override these values for each advance or capacity. Changes leave existing capacities, orders and balances intact.

The server checks the railroad revision when saving defaults. The freight planning switch saves immediately and uses the same planner as **Freight**. Clock settings save separately and use the same simulation as **Economy**. Pause before editing the clock.

## Run an optional economy

Leave **Economy** untouched for a roster-only railroad. The simulation starts paused with no configured inventories. Existing industries continue to work.

1. In **Industries**, set a measurement unit for Coal, such as tons. Choose it before adding inventory. Changing units does not convert quantities.
2. In **Economy**, configure the mine's output with a capacity of 500, starting stock of 100 and production of 10 per simulated hour.
3. Configure the plant's input with a capacity of 250, starting stock of 54 and consumption of 4 per hour. Set the reorder threshold to 50 and target to 200.
4. Advance 60 minutes. The mine should show 110 tons and the plant 50. The plant needs 150 tons to reach its target. This is a suggestion. Enable planning in Freight or generate orders manually to allocate cars. Inventory moves only on confirmation.

**Clock settings** lets you set the calendar and a whole-number multiplier from 1× through 1440×. Changing the displayed date does not recalculate stock. Use **Advance** for manual operation or **Resume** for real-time or accelerated operation. Advance processes whole simulated minutes. Inventory stops at zero or capacity. Each input and output runs independently. Amounts and rates accept up to three decimal places.

While running, the clock continues after the browser closes. Pause at the end of an operating session. By default the server restarts paused at the last saved tick. Enable offline progression to count downtime and resume a previously running clock on startup. The simulated calendar has no time zone or daylight saving adjustments.

Pause before editing inventory. Leave **Set stock** blank to keep the exact balance. Disable an inventory to preserve its settings without processing it. To remove an industry link or change a commodity's unit, first remove the affected inventories. Removal permanently discards those balances and settings. No simulation setting affects hardware controls.

## Crew switching lists

During an active operating session, open **Freight** and select **Claim job** beside an unclaimed order. Claiming adds you and the car to the session. **My jobs** filters the board to your open claims. **Unclaimed** shows work available for pickup. The highlighted step follows the recorded car location, handling time and order stage. Check the actual track before moving equipment.

Only the claimant can advance or cancel a claimed order. The claimant or admin can **Release job** for a handoff. This preserves the load, handling deadline and reservations. If someone signs out or loses access, admin can release their jobs. Claims coordinate freight work only. Other operators can still record manual car and consist positions.

**Sessions → Switching assignments** shows who claimed each order and whether it is active, released, cancelled, delivered or unfinished. A handoff creates separate entries for each claim. Ending a session releases unfinished claims and keeps the freight orders available. Solo operation can continue without claims or a session.

## Dispatch a carload

1. Create a hopper and set up the mine and power plant example above at different locations. In **Freight**, select the hopper and Coal. Enter 70 tons, 15 loading minutes and 10 unloading minutes. Each car can have separate capacities for different commodities.
2. Select **Generate orders**. Alternatively enable **Generate on clock advances** for automatic planning. The planner assigns one order per available compatible car, splitting demand across cars and reserving supplier stock. It favors cars already at the pickup location. Route connectivity, turnout state and physical clearance remain the operator's responsibility.
3. Follow the switching list. Record the empty car at the pickup point using **Movements** or move its entire consist. Select **Start loading**. Advance or run the simulation for 15 minutes, then **Confirm loaded** to debit the source. This does not move the car.
4. Record the car at the customer, select **Start unloading**, and advance 10 simulated minutes. **Confirm delivery** credits the customer, archives a receipt and frees the car for another order.

You can cancel before confirming a load. With automatic generation enabled the next clock advance can assign the released car again. A car being loaded or unloaded blocks recorded movement of its consist. Finish pending orders before editing affected capacities, service points or inventory settings. The planner never issues physical commands. Recent deliveries shows up to 50 receipts.
