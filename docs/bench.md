# Monitor simulated locomotives

Use a native server and the protocol desktop simulator on the same trusted workstation. Each simulated locomotive has its own desktop bench process and key. The native Go server polls them independently. Monitoring is the default. Browser commands require an explicit opt-in on each host simulator. USB boards cannot use this mode. The layout simulator and its emergency stop remain separate.

## Handheld inputs over USB

Open **Devices → Handheld inputs** on localhost or HTTPS with Web Serial support. Use the throttle default simulation image on an isolated bench. Close any other monitor and use the primary console (normally a USB bridge to UART0 at 115200 baud). Opening the port can reset the board. Use a trusted computer and site. Anyone with console access can change the settings.

1. Choose **Read handheld** and select its port. Check the 12-digit board ID and saved revision. A read replaces preview edits.
2. Choose signed dial or an external switch. Set the step, limit, fast turn multiplier and reversal preference. Assign function slots to keys and a pulsed slot to the lever. Stop and standstill checks stay fixed.
3. Choose **Save and verify**. The browser rechecks the board and revision, writes the profile, then reads it back. If verification fails, read again before retrying. **Use standard settings** only changes the draft until saved.
4. Power cycle and read again to verify persistence on hardware. The startup simulation uses the stored profile. No physical inputs or wireless diagnostic controls are connected to this editor yet.

The browser talks directly to the selected board. Profiles remain in the handheld's nonvolatile storage. No PostgreSQL record or ongoing server connection is needed. This is separate from the offline fleet export and locomotive function definitions.

### Rehearse without a board

With sibling throttle and protocol checkouts, use the protocol revision required by throttle. Build a test console from the throttle directory.

```sh
cpp="${RAILRUNTIME_PROTOCOL:-../protocol}/reference/cpp"
export RAILRUNTIME_INPUT_CONSOLE="$(mktemp -d)/rr-input-console"
c++ -std=c++17 -Imain -I"$cpp" "$cpp/wire.cpp" "$cpp/control.cpp" \
    main/simulation.cpp test/console.cpp -o "$RAILRUNTIME_INPUT_CONSOLE"
```

From the server directory use the disposable PostgreSQL browser test environment and a fresh web build. Run `node tests/browser/session.mjs --inputs`. Chromium uses simulated serial streams and starts the host console with the previous record for each request. This checks the actual C++ parser and simulation without exercising flash or USB hardware.

## Link a virtual handheld

Use the updated protocol and throttle repositories on the same trusted computer as the server. Start [web-controlled simulators](#drive-from-the-web-throttle) and bind one per locomotive in Devices. The linked panel drives these running decoders, including their configured function slots, momentum and speed limits.

1. Open **Devices → Handheld**, select one to four individual locomotives and choose **Download linked-handheld.json**. Wait for confirmed settings and check handheld access if a binding is unavailable. A locomotive in an active group cannot be exported.
2. From the throttle repository run `python3 -B virtual/app.py --fleet /path/to/linked-handheld.json` and open the printed address. Use the locomotive list to choose a decoder. Choose **Offer to handheld**, then **Take control**. Operate the dial and functions. The linked bench expires control after ten seconds without a command. Renew explicitly.
3. Open **Throttle → Decoder bench** for the same locomotive. Request control from the receiving side. The current operator must request zero, wait for standstill and approve. Only the requester can take the resulting reserved offer. To transfer without a request, offer to the other side at standstill and take control there.
4. Confirm Stop before changing locomotives or ending the simulation. A missed reply requires checking the decoder console. Use local stop there if uncertain.

The linked file contains names, local ports, simulator identities and settings digests. It contains no pairing secrets. Re-export after simulator process restarts, rebinding or profile changes. The local bench remains independent of the server and cannot enforce subsequent changes in service status. Check the roster before driving. The separate **handheld.json** export below runs an isolated fleet.

To rehearse, use the disposable PostgreSQL setup for `scripts/test-handoff`, a fresh web build, Chrome and the browser test dependencies. Run `scripts/test-handoff --virtual` with sibling protocol and throttle repositories. This exports a test fleet in Chrome, exercises both transfer directions, checks function feedback and verifies stale input isolation.

## Offline handheld fleet

Open **Devices → Handheld**. Select one to four in-service locomotives in the order you want on the dial. Download **handheld.json**. From the protocol repository run `python3 -B reference/bench/app.py --roster /path/to/handheld.json`. No device binding, key or running server is needed after download.

Open **Commissioning** in the standalone bench, select a locomotive and choose **Run checks**. Review the simulated claim, function responses, direction, speed and stops. Save a JSON report before changing locomotives. To adjust the speed curve, return to **Devices → Speed matching**, save the changes and refresh the snapshot. This does not change equipment service status or certify hardware.

Select **Handheld → Menu → Locomotive**. Choose a locomotive, press **Offer control** and claim it. To switch, request **Zero**, wait for acknowledgement and simulated standstill, then select **Release** on the current locomotive. Choose another and claim a fresh offer. If release is unconfirmed, use **Local stop**.

The authenticated `GET /api/handheld-fleet` route takes repeated `id` parameters in slot order. One PostgreSQL query reads reporting marks, road numbers, classifications and saved profiles into a `railruntime.handheld.v1` snapshot. The roster bench applies function settings and the saved speed limit in both directions. With momentum enabled it ramps simulated speed at the selected acceleration and braking rates. Compare the orange demand trace with the teal local speed trace. Wait for zero speed before reversing or releasing. A delivered emergency stop, local stop, trip or watchdog expiry bypasses normal braking. The file contains no credentials or live state. Export and relaunch after edits or service changes unless automatic refresh is enabled. Keep using separate monitored simulators for live web control.

## Fleet readiness

Open **Roster → Fleet readiness** to see every locomotive, including those out of service. Search by reporting mark, number, model or bench. Combine the current readiness filter with the **Commissioning** dropdown. Counts cover the entire fleet. Use **Reports** for maintenance and commissioning, or the clock icon for event history.

The browser combines the latest saved report and service dates with independent layout and decoder observations. Operators and administrators see the same advisory status in Roster, Live operations and Throttle. The fleet view lists all applicable reasons. The first matching row below sets the headline.

| Readiness | What to check |
| --- | --- |
| Needs attention | Out of service, failed commissioning, layout emergency or link loss, offline bench, missing telemetry, radio loss, decoder trip, storage failure, uncertain control or unexpected motion. Check the affected simulator directly. |
| Unknown | Live readings are unavailable. Wait for a fresh observation. |
| Review | Inspection due today or earlier by the browser's calendar, missing or outdated evidence, unavailable web control, unknown speed or unconfirmed settings. Check **Reports** and the bench. |
| In use | A layout or bench controller holds the locomotive, or a transfer is reserved. Arrange a handoff. |
| No bench | No configured simulator is bound. Assign one in Devices to check bench readiness. |
| Bench ready | In service with no inspection due, a matching passing report, fresh stationary telemetry, zero simulated speed and demand, confirmed settings, inhibited control and no observed fault or owner. An explicit offer and claim are still required. |

The live feed refreshes every second while visible. Commissioning evidence refreshes on roster notifications and every 30 seconds. **Refresh** requests both again. A settings fingerprint links each report comparison to the live roster configuration, so differing snapshots cannot show ready. Losing a feed clears its positive indication. These checks never renew supervision, change permissions or issue commands. The two simulators retain independent control.

### Commissioning result

The dashboard uses the latest eligible bench timestamp, breaking ties by newest import. History lists imports in arrival order. The server rejects a run ahead of its clock at import. Check both clocks and rerun if necessary. Previously imported timestamps later than their original receipt remain flagged in history and are permanently excluded from readiness. A warning can appear alongside a valid result from a different run.

| Status | Meaning |
| --- | --- |
| Failed | At least one check failed. Any settings differences also appear in the row. |
| Settings changed | All checks passed, but the saved functions, performance or speed calibration differ from the run. |
| Needs review | Only excluded evidence exists, or the latest eligible run is a legacy pass. Rerun commissioning with the updated bench. Legacy failures still show Failed. |
| Untested | No simulated report has been imported for this equipment ID. |
| Passed | Every reported check passed and the compared settings match. |

Service restrictions remain independent. These unsigned reports cannot verify physical readiness or authorize movement.

## Commissioning history

In **Roster**, open the locomotive’s wrench icon and expand **Commissioning history · Simulation**. Choose **Import bench report** and select the JSON saved by the standalone bench. Operators and administrators can import. Use a run made with a server roster export. Synthetic locomotives lack the required equipment ID.

Expand a run to review its checks, tested settings and importer. Ten runs appear per page, newest import first. The run time comes from the bench clock. **Refresh** compares the stored function profile, performance settings and speed calibration with the current roster. For example, changing braking flags performance. Restoring the original value clears that difference. This comparison covers snapshots, not intervening edits. Consist orientation and trim do not affect the comparison.

New imports require `railruntime.simulated-commissioning.v2` from the updated protocol checkout. Existing v1 reports remain readable. Update the server and bench together and restart the launcher. Use a roster file from this server so the locomotive ID matches.

Expand **Test suite** to compare the simulator executable and tested configuration fingerprints. The server checks the supported suite and wire version, verifies the settings fingerprint and requires each named scenario exactly once. It independently recomputes speed expectations in signed tenths of a percentage point. An observed mismatch may be saved as a failure. A mismatch marked as passing is rejected.

Reports are unsigned operator records. Fingerprints help identify differences between runs. They do not establish authorship or verify which executable actually ran. A failed claim can be recorded without subsequent checks. Exact repeat imports are rejected. The server stores the report separately from maintenance and physical verification. It never applies the imported settings. Deleting a locomotive retains its archived reports in PostgreSQL but removes its roster view.

## Offline history

Add `--journal /private/path/yard.sqlite` to a keyed `--web-control` host launcher. Use a distinct file per simulator and keep it with its original key. Bind and confirm the locomotive settings before disconnecting the server. Run the handheld, then restart the server and open **Roster → History → Journal**. The simulator can report its controller type, settings installation, faults and completed motion intervals. An interrupted interval stays incomplete. No personal identity or automatic service adjustment is inferred.

The host keeps 4096 events. PostgreSQL commits each authenticated page and its device and stream cursor together. A replay after interruption skips committed sequences. **Devices** includes recent journal entries alongside live observations. A gap means earlier entries rolled off. Events before this assignment, from an unmatched profile or with an invalid or future timestamp stay in device history only. Check the clocks and binding before interpreting conflicts. Replayed events never update live telemetry, restore control or overwrite a profile.

The server retains the last 100 journal entries received per device and keeps its cursor after unpairing. The locomotive timeline retains up to 500 control and decoder events including journal rows and shows the newest 100 entries across sources. Live observations and device reports can independently describe the same incident.

To rehearse losing a handheld, stop the host and restart with the same journal, key and `--handheld-access revoke`. The web throttle shows the restriction and disables handoff. Use `--handheld-access restore` at a later startup to restore access. This local simulator policy requires the same journal on every launch and does not revoke physical credentials.

## Web decoder consists

Use this mode only with host simulators. The server coordinates independent grants over the existing signed bench interface. Commands can reach different units at different times or reach only part of the group.

1. Save a consist with two to four locomotives. Cars retain their place in the lineup and need no decoder. Review each locomotive in **Consists**. Commissioning and inspection reminders are advisory. Check orientation and trim before driving.
2. Follow [web throttle setup](#drive-from-the-web-throttle) for each simulator. Each locomotive must be in service, bound to its own bench and reporting fresh telemetry with matching settings. Stop every unit and choose **Offer to browser** on each bench.
3. In **Throttle → Decoder bench**, select the consist and choose **Claim all** while every offer is open. The claiming tab controls the group. Individual driving and handoff resume only after group control ends and a fresh claim succeeds.
4. Apply a small target and compare demand and speed on every unit. The server applies trim, rounds to the nearest tenth of a percent and flips the sign for a reversed unit. Every result must fit that locomotive’s limit. Choose **Zero all** and wait for every unit to reach zero before reversing. Use **Keep all alive** every few seconds. Supervision never renews control automatically.
5. Shared toggles require the same enabled slot and label on every locomotive. Each decoder retains its own output mapping. Brief pulses cannot be reliably confirmed across benches. The separate offline handheld simulator still controls functions on the lead unit.
6. Choose **Emergency stop all** to end the session. Any operator can request this from the group or a grouped decoder. **Verify every unit directly.** A forwarded stop can be lost. Use **Local stop** at each bench if uncertain.

The server checks for fresh confirmation from every unit after sending a command. Incomplete delivery, lost supervision, a changed binding or settings, and a saved consist revision change trigger a stop request for the whole group. The group disappears after forwarding stops even if delivery is uncertain. Each simulator retains its independent watchdog during server outages. Group ownership lives in memory and does not resume after a restart.

## Handheld consists

Save a consist with two to four in-service locomotives in **Consists**. Set each locomotive’s orientation and trim, then open **Devices → Handheld → Control mode** and select the saved consist. Check the powered-unit order and download **handheld.json**. Use the same `--roster` command as for individual locomotives.

Choose **Offer all** and **Claim all**. The dial controls the whole group. The first locomotive receives function commands. **Keep alive** renews all units. The group speed limit accounts for each unit’s maximum and trim. Individual momentum settings still apply. Request zero and wait for every unit to stop before reversing or releasing from the handheld menu.

Each simulator radio can lose messages independently. An incomplete claim, rejected drive, missing reply or expired telemetry triggers a stop request to all units. Check each simulated speed and use **Local stop all** if a radio stop cannot be confirmed. Each decoder has its own watchdog.

The fleet endpoint accepts a `consist` ID alongside the ordered locomotive IDs and returns `railruntime.consist.v1`. It checks the complete powered lineup in one query, skipping unpowered cars. Automatic refresh picks up orientation, trim and profile edits after release. Changes to powered membership or order require a fresh download. The handheld simulation is independent of layout throttle ownership.

## Speed matching

Use **Devices → Speed matching** to preview a single locomotive or a saved consist with two to four in-service locomotives. Move the throttle slider and switch between Forward and Reverse. The graph shows speed magnitude. The rows show signed unit speeds and the spread compares magnitudes, so a reversed mounting alone does not create a mismatch.

1. Select the locomotive to edit. Enter four nondecreasing output percentages from 1 to 100 at 25%, 50%, 75% and 100% demand. A straight line connects consecutive points, starting at zero.
2. Set a minimum starting target from 0 to 25% and relative forward and reverse adjustments from −20% to +20%. The preview accounts for consist trim and reversed mounting before selecting a direction. The performance maximum always caps the result. Zero demand always stops.
3. Compare the units at low, medium and high demand in each direction. **Save calibration** stores only the selected locomotive. **Reset to linear** prepares a default curve for review. Save to apply it. Discard to undo an unsaved edit.
4. Release the synced simulator to apply changes or export a new fleet. Use a current protocol checkout. Earlier launchers can ignore calibration.

Migration 029 adds locomotive-specific JSON and an independent revision to equipment. The server rejects stale saves. The handheld export and read-only refresh include saved calibration. Locomotives without a curve use linear response. Single-locomotive layout cabs load calibration on taking control and keep it through handoff. Release and reclaim to load an edit. The layout cab rounds the calibrated target to whole percentages, preserves a nonzero target above zero demand and then applies momentum. The host bench uses tenths. Layout consists evaluate each trimmed demand in tenths and round the calibrated goal to whole percentages before applying individual momentum. Shared templates and physical outputs remain unchanged. A steady-speed match does not predict transient differences during acceleration or braking.

## Automatic handheld refresh

1. Generate a separate key once with `openssl rand -hex 32`. Supply the same 64 lowercase hex characters as `RAILRUNTIME_HANDHELD_KEY` in the server and launcher environments. For Compose set it in the private `.env` and recreate the server container. Keep it out of source control and exports. Leave it unset to disable key access.
2. Export the initial lineup in **Devices → Handheld**. With both programs on the same machine run `python3 -B reference/bench/app.py --roster /path/to/handheld.json --sync http://127.0.0.1:8080` from the protocol repository. Adjust the port if needed. For LAN access provide a trusted HTTPS reverse proxy or tunnel the server to loopback. The native server listens on HTTP.
3. Edit a roster locomotive. The launcher checks every five seconds. Release control, let pending offers expire and clear faults to apply the complete batch. The simulator shows sync status and saves confirmed settings beside the original file for offline restarts. Changing membership or order requires a new export.

The key authorizes only `GET /api/handheld-fleet` with a bearer token. Anyone holding it can request one to four eligible locomotive IDs they know. It grants no roster listing, browser session, changes or driving authority. Replace the key on both sides and restart to rotate it. Rotation cannot revoke offline copies.

The launcher retains saved settings during outages. An explicit fleet conflict, including a removed or out-of-service locomotive, pauses new claims until a valid fleet returns. Existing sessions keep their local controls and watchdog. Offline copies cannot enforce service changes they have never received.

## Firmware checks and USB updates

Open **Devices → Firmware** as an administrator. **Try example** compares synthetic reports without USB. The two sides may use different chips and application commits. A match requires one decoder and one handheld with clean, known source revisions, a common image profile and the same full protocol commit. It does not confirm device identity, working radio communication or authenticity.

1. Stop both devices. Use isolated development boards with track power and motor hardware disconnected. Close other serial viewers. Opening a port can reset the device.
2. Read each board separately or paste the complete `RR VERSION` line from its 115200 baud console. The pairing and wireless profiles support this [report format](https://github.com/railruntime/protocol/blob/819f6bbe050d2446677bda41cb9f99baa2190efb/FIRMWARE.md). A startup failure may leave only the boot report. Older, discovery and default simulation images may not answer.
3. Before an update, save the pairing identities and verify the intended application, target, protocol checkout and storage format. Unknown and modified builds require manual review. An identity file cannot restore credentials or flash data.
4. In **USB update guide**, choose the repository role, actual chip and intended profile. Build from that repository using ESP-IDF and the sibling protocol checkout at the commit in `protocol.rev`. Inspect any local changes and stop on a failed build or pin check.
5. Use the application-only command only for an existing installation with a compatible bootloader, partition layout and storage. Replace PORT with the correct local serial path. The command overwrites the application. It runs only in your terminal. This workflow does not initialize a blank board.
6. After restarting, read both reports again and compare them with the intended commits. Verify identity retention and reciprocal peer reports on the pairing image. Test the wireless simulation separately.

**Storage transition.** The former firmware pin used a 103-byte pairing record with a separate epoch. The new pin requires a combined 111-byte record. Old records block startup. There is no automatic migration. Stop if the existing storage is unknown and review the [recovery notes](https://github.com/railruntime/protocol/blob/819f6bbe050d2446677bda41cb9f99baa2190efb/PAIRING.md#power-loss-and-recovery). Never restore old counters or erase flash to bypass the check.

## Board setup

Open **Devices → Board setup** as an administrator. Select **Rehearse without boards** to explore first setup, interrupted pairing, missing radio verification and a verified pair. These are fixed examples. Rehearsal opens no ports and cannot export identities.

For experimental hardware use the [pairing diagnostic and local utility](https://github.com/railruntime/protocol/blob/6884cbf/PAIRING.md#operator-workflow) with both boards isolated from motors and track power. The commands shown in the browser require a protocol checkout with the two-port check utility (commit `6884cbf` or compatible). Existing firmware pins are unchanged.

1. Use a trusted browser with Web Serial on localhost or HTTPS on the computer attached to both boards. Close other console viewers. Opening a serial port may reset a board. If USB access is unavailable, use the local Python commands in Board setup.
2. Select each pairing console and choose **Check boards**. The browser opens both at 115200 baud, waits for startup, requests identities and closes the ports. A reciprocal pair has up to ten additional seconds to report live verification. Results are timestamped snapshots.
3. Compare both roles, IDs and station addresses. **Save identities** downloads a local `pair.json` containing only these identifiers. Keep it in a trusted location. For two unpaired boards, use the local utility to bind them, comparing the prompts with the boards. Never enter radio keys in the web page.
4. Load the file with **Compare saved identities** and repeat the check after each restart. Port order may change. If an identity differs, confirm which boards are connected before replacing a record. For an interrupted write inspect both ports and follow the pairing guide's recovery steps.

A verified result records what both consoles reported during that check. It does not enroll boards in the server, grant motion authority or establish continued radio connectivity. Physical USB, reset behavior, persistent storage and radio verification still need on-board tests.

## Start two simulators

Follow [native setup](install.md#native-development) through the web build. Use matching server and protocol checkouts with the signed observation endpoint. The bench requires Python 3.10+, C++17 and OpenSSL development headers.

From the server directory, use Bash with the two repositories in sibling directories. Set the usual database and server password variables first. Choose unused loopback ports. Generate two private keys once and keep them in a private environment file outside the repositories to retain the same identities. The example keeps them in this shell.

```bash
yard_key=$(openssl rand -hex 32)
main_key=$(openssl rand -hex 32)
```

Start the processes below. Reuse the same keys on subsequent starts.

```bash
unset RAILRUNTIME_BENCH_KEY RAILRUNTIME_BENCH_PORT RAILRUNTIME_BENCHES
start_bench() {
  unset DATABASE_URL RAILRUNTIME_PASSWORD
  export RAILRUNTIME_BENCH_KEY="$1"
  exec python3 -B ../protocol/reference/bench/app.py --port "$2"
}
start_bench "$yard_key" 8771 &
yard_pid=$!
start_bench "$main_key" 8772 &
main_pid=$!
export RAILRUNTIME_BENCHES="[
  {\"name\":\"Yard switcher\",\"port\":8771,\"key\":\"$yard_key\"},
  {\"name\":\"North main\",\"port\":8772,\"key\":\"$main_key\"}
]"
go run -buildvcs=false ./cmd/railruntime
```

The server reads the JSON array at startup. Give every entry a distinct name, port and 64-character lowercase hexadecimal key. Add another bench process and array entry for each additional locomotive. Keep the entire array private. The browser receives only a fingerprint for each key.

For a single bench the original setup still works. Leave `RAILRUNTIME_BENCHES` unset, set the same `RAILRUNTIME_BENCH_KEY` in the simulator and server environments, and optionally set `RAILRUNTIME_BENCH_PORT` on the server to match the simulator's `--port` (default 8765). Mixing the two configuration methods blocks startup.

## Use the Devices page

1. Sign in as administrator at [Devices](http://127.0.0.1:8080/#/devices). Create a railroad and roster locomotives first. Pick a simulator marked **Ready to pair**. Verify the configured name and port, optionally enter a display name and select **Confirm pairing**. Select its locomotive and choose **Bind locomotive**. Repeat for the second simulator. The loopback port identifies the corresponding bench window.
2. In each bench offer control, claim it and apply different targets. Compare both demand readings in the list. Select a device for motion, counters and recent events. The direct console and telemetry can disagree while a radio sample is in flight.
3. Drop telemetry on one bench. Its readings become unknown after expiry. Confirm the other continues reporting. Trip one decoder and check its history. Restart it, then issue a new offer and claim to restore telemetry and authority.
4. Use **Local stop** in each bench and confirm inhibition. Stop Go with Ctrl+C. Close both simulators using `kill "$yard_pid" "$main_pid"` in the same shell if still running.

### Reconnect or replace a simulator

Devices lists only configured simulators. A recent signed response enables pairing, even if the simulated radio has no fresh sample. The optional name appears here and in the decoder cab. Existing assignments are paired automatically on upgrade.

To replace a simulator, stop it and confirm zero motion first. Remove its binding, then choose **Unpair…** and **Confirm unpair**. You can remove an offline registration, but that cannot stop the simulator. Pair the replacement and bind it to the original locomotive. Unpairing removes the display name and registration. It preserves history and monitoring. Remove the key from server configuration and restart to stop monitoring. Registration does not change radio credentials or reset the decoder.

A configured device retains its locomotive while offline. Select **Unassigned** and **Remove binding** to release it. A locomotive can be bound to only one configured device at a time. Removing a device from the configuration hides it and preserves its history. Explicitly binding its locomotive elsewhere retires the old binding. Changing a name or port preserves identity when the key stays the same. Changing a key creates a new identity. Removing a roster entry or changing its kind clears the binding. Never reuse a radio key or login password.

## Drive from the web throttle

Add `--web-control` after `--port "$2"` in the launcher above for benches you intend to drive. To enable just one, launch that process separately with the flag and its own private key. Only enable this on a trusted workstation. The local bench console can still perform stops, offers and fault injection without a server login.

Use matching server and protocol checkouts. The host advertises motion support, then confirms a fingerprint of the equipment ID, functions, performance and optional calibration. The browser requires a match for claim, nonzero demand, keepalive, function requests and handoff. Zero demand and emergency stop remain available under the normal ownership and connection rules. The handheld continues with the installed settings until the decoder accepts a replacement. For a motion edit, stop locally to inhibit the decoder, wait for confirmation, then make a new offer. An older launcher requires an update before web driving.

1. Bind an in-service locomotive in **Devices**. As an operator or administrator, open **Throttle → Decoder bench** and select the correct name and locomotive. The **Layout simulator** uses separate trains and controls.
2. At the desktop bench choose **Offer to browser**. In the server tab choose **Claim decoder** before the ten-second window closes. The first eligible browser tab to claim owns the simulated cab. Confirm **You have control** before applying a target.
3. Move the signed slider and press **Apply**. Compare acknowledged and reported demand. Use **Keep alive** every few seconds to maintain supervision. This is manual. A late renewal can have less than ten seconds remaining.
4. To reverse or hand off, choose **Zero target**, apply 0% and wait for acknowledgement and zero simulated speed. Choose **Pass to handheld**. At the bench choose **Claim**. To return, apply zero from the handheld, choose **Pass to browser** and claim in the server tab. The receiving side always starts at zero. This open offer is available to eligible operators.
5. **Emergency stop** in Decoder bench requests a wireless stop for that selected decoder, even when another operator owns it. It can be lost. **Local stop** in the bench acts directly. Check the decoder console if a command is uncertain. A lost stop acknowledgement blocks automatic handoff. Recover with Local stop, a fresh offer and a new claim.

### Request a specific transfer

The desktop and browser show the same decoder (D), handheld (T) and gateway (W) IDs. The suffix comes from the simulator fingerprint. Each browser tab gets a short label scoped to its login, tab, device and locomotive. Labels are for recognition only.

Choose **Request control** from the receiving tab or handheld. A single request can wait ten seconds. Cancel it from the requester or decline it from the owner. The owner can approve after applying zero and waiting for standstill. Once the decoder confirms inhibition, only the requester can claim the new offer within ten seconds. Other tabs cannot take it, even under the same account. Keep supervising the current session while deciding.

An interrupted server connection to a web-owned bench requires a stop and fresh claim. This includes server restart, a failed observation or a gap of two seconds. Handheld operation can continue independently. An out-of-service locomotive remains visible for emergency stop. Devices rejects binding edits when the latest observation shows active control, an offer, motion or uncertainty. Offline edits cannot establish that a decoder stopped.

Changing pages, losing the server, signing out or removing a binding can leave the last demand active until the local watchdog expires. Stop explicitly before leaving, editing bindings or marking equipment out of service. Reloading the page creates a new controller identity. There is no automatic claim, retry, renewal or recovery of movement. The independent layout simulator's stop cannot stop a decoder bench. No functionality here controls physical motors.

## Locomotive functions

Choose **Throttle → Decoder bench → Edit function profile**. Stop the decoder, release any layout throttle or consist using that locomotive and clear any trip. You can edit when there is no owner or when this browser owns a stopped decoder. If the handheld owns it, use Local stop first. The same editor is available to a stopped layout driver under **Simulator settings**.

### Function templates

Manage templates independently of a locomotive in **Railroad → [Preset library](operations.md#preset-library) → Functions**.

In **Roster → Add equipment**, choose **Locomotive** and enter the road number. Choose a [combined locomotive preset](operations.md#shared-driving-templates) or leave **Separate settings** selected and choose a **Function template**. Default uses the original four enabled buttons. Selecting another template previews its enabled functions and outputs. **Save equipment** stores an independent copy. Changing equipment type clears the draft selection.

When editing a locomotive, **Keep current functions** preserves custom settings. Choosing a template (including Default) replaces all eight slots when you save. Release any layout throttle, consist or bound controller first. A bound simulator must be connected, idle and clear of trips. If a library revision changed, choose **Refresh** and reselect it. If another editor changed the locomotive functions, reload the roster. A rejected replacement leaves roster details and functions unchanged.

In either throttle editor, choose **Function templates** to preview the enabled buttons and their channels. Every installation includes these read-only examples.

| Preset | Starting setup |
| --- | --- |
| Default | Headlight, bell, whistle and cab light |
| Steam | Directional lights, bell, whistle, dim cab, smoke, chuff and blowdown |
| Diesel | Directional lights, bell, horn, dim cab, engine sound and alternating ditch lights on OUT 5 and OUT 8 |
| Passenger | Directional lights, bell, horn, dim cab, engine sound, coach lights and door chime |

Choose **Copy to editor** to replace the draft, including disabled slots. Review all output assignments before choosing **Save profile**. The stopped locomotive receives its own copy. This preserves [layout performance settings](operations.md#performance-presets) unless you also select a performance preset in the roster. Existing profiles stay in place on upgrade.

Under **Save or manage shared templates**, enter a name and choose **Save as new template** to share the current editor settings, including unsaved changes. Operators and administrators on this server can use, replace or delete named templates. To rename or revise a template, copy it to the editor first, make changes, then choose **Replace with editor settings**. Refresh the list if another user edited it. Template changes never update previously configured locomotives.

### Individual functions

Each locomotive has eight numbered slots. Choose which to display, give enabled functions unique names (up to 24 characters) and select **Toggle** or **Pulse**. A pulse lasts 100–5000 ms. Older profiles without a duration use 1000 ms. For example, enable an accessory slot, name it “Coupler” and set a 400 ms pulse. Unconfigured roster locomotives use the layout defaults with the first four slots enabled.

Assign each enabled button a unique channel from **OUT 1** through **OUT 8**. A disabled function remembers its choice without reserving the channel. To move Cab light to OUT 8, leave Accessory 2 disabled or give it a different channel. Older profiles use OUT 1 for the first slot, OUT 2 for the second and so on. The numbers identify simulated decoder channels and have no GPIO assignment. Use a matching bench release for custom routes.

Expand **Lighting** under an enabled function. Brightness sets the simulated on level from 1 to 100%. A toggle keeps the effect enabled until switched off. A pulse limits the entire effect to the configured pulse duration.

| Behavior | While the button is on |
| --- | --- |
| Steady | Hold the chosen brightness. This is the default at 100%. |
| Forward only or Reverse only | Light in the selected direction. Zero drive remembers the last direction. A new session starts forward. |
| Flashing beacon | Alternate between lit and dark. |
| Alternating pair | Light the primary and second output in turn. Both must be free of other enabled functions. |

A phase lasts 100–5000 ms, initially 500 ms. For ditch lights, choose **Alternating pair**, assign OUT 1 and OUT 2, and try 65% brightness with 650 ms per phase. A full cycle takes 1300 ms. Both controllers show logical On even during a dark phase. Channel percentages are sampled every 500 ms and may miss changes. The layout editor saves the settings, while the host decoder bench runs the effects.

Select **Save profile**. PostgreSQL stores the profile. With `--web-control`, the server sends it to the bound desktop bench, including after a reconnect. Application waits for zero demand, no active trip and no uncertain request. Applying clears the functions and does not renew motion authority. The browser blocks function commands while the saved and confirmed profile IDs differ. The simulated handheld shows the last applied mapping until the decoder confirms the change.

Both interfaces read the same decoder telemetry. Only the owner can send a function command. Toggle stays on until cleared. Pulse times out locally, even if the server disconnects. Short pulses may finish between screen updates. Missing telemetry disables buttons. A successful stop, handoff, trip, watchdog expiry or restart clears outputs. Zero drive alone leaves them unchanged. The layout simulator shares the settings but runs its own independent live state.

These are simulated outputs. The running host bench retains its applied profile through simulated restarts. Relaunching the host process starts with standalone defaults until the server synchronizes. USB boards and observation-only benches retain their standalone mapping.

## What the readings mean

The server polls the numeric loopback address every 500 ms, verifies each response with a fresh challenge and rejects redirects. A failed poll drops the live view. The simulator process has a random instance ID and its decoder has a boot ID and increasing sample sequence. A repeated sample cannot extend its two-second lifetime. The browser refreshes separately, so changes can take another refresh to appear.

PostgreSQL stores the device fingerprint, pairing time, optional display name and roster binding and up to 100 recent device events per fingerprint. Devices shows the newest 20. These are sampled transitions. An event shorter than a poll interval or a database outage can leave gaps. A direct decoder trip can appear before the last radio sample expires. Live samples stay in memory.

Only use this on a trusted local workstation. The signed response lets the server verify the bench. The local bench itself has no user login. No server credentials are required by the simulator. Container loopback is isolated from the host, so the standard Compose configuration does not enable this integration.

## Two-decoder handoff test

From the server repository, build the web assets as in [native setup](install.md#native-development). Check out the matching protocol repository beside the server. Install the simulator prerequisites above and PostgreSQL client tools. Point the PostgreSQL client environment (PGHOST, PGPORT and PGUSER) at a disposable cluster where the test user can create databases. The script uses a randomly named database and drops it on exit.

```bash
RAILRUNTIME_TEST_CLUSTER=yes scripts/test-handoff --cycles 20
```

Use `--units 3` or `--units 4` to include extra locomotives. The test isolates the last helper from incoming commands, confirms the others stop and waits for the isolated decoder’s own watchdog. Every run checks offline journal replay across two server restarts.

The default is five round trips with two simulators. Increase the count for longer runs. The script builds a temporary native server, launches keyed host simulators on loopback, signs in and pairs new locomotives. It uses the same HTTP endpoints as the web throttle and desktop handheld console. No browser, USB connection or physical decoder is required.

- Yard alternates direction between rounds and transfers control in both directions at zero. The test checks three peer IDs per unit, active binding protection, a transfer reserved for a second browser, stale owner rejection and a non-owner stop. It also rejects moving handoffs and unauthorized drive commands.
- Main remains under handheld control at −25% demand. The test sends explicit keepalives and checks ownership, demand and the watchdog counter while Yard changes hands and during faults.
- Losing a stop reply during handoff must leave Yard inhibited without offering control. Recovery uses a local stop and a fresh offer.
- Losing the stop command during a radio outage leaves Yard at its last demand until the local watchdog expires. The test checks telemetry expiry, inhibited motion and cleared function state on reconnection.
- A server interruption lasts through a second watchdog stop. After restart the previous command and a new drive request without ownership must fail. Only a fresh offer and claim allow motion again.

The ten-second watchdog belongs to the desktop simulation. This exercise checks software state and API behavior. It cannot establish physical stopping time, radio performance or motor behavior. The separate [protocol stress test](https://github.com/railruntime/protocol/tree/main/reference/bench#randomized-radio-stress-test) exercises randomized link faults with a simulated clock.
