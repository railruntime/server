# Rehearse an RFID passage

This is a local simulation. Use synthetic tags. Each window records observations supplied by a signed-in user via file or live simulation. Physical readers are still experimental.

1. Sign in as an administrator. Create a roster item and a location in Track layout if needed.
2. Open **Railroad → RFID**. Register checkpoint `west-yard` with reader `reader-1` at that location. Select the roster item and assign `00A1`. Leave `FFFF` unassigned.
3. From the sibling [RFID repository](https://github.com/railruntime/rfid), run the following with Python 3 after setup. Use the same clock as the server.

```sh
python3 -B simulate.py --reader reader-1 --checkpoint west-yard --repeat 2 --miss 2 00A1 B202 FFFF > passage.json
```

4. As an operator or administrator, choose `passage.json` under **Import passage**. Expand the entry. Expect four reads, two distinct tags and one unknown. The second input was deliberately missed. The roster location displayed alongside a match is current and may differ from the sighting.
5. Replace `00A1` with `00A2`. Import the original file again. It should say “Already recorded.” Generate another file with the old tag. The new observation should be unknown unless that tag has since been assigned again.

The page shows the latest 50 imports by receipt time. Refresh to see other operators’ imports. PostgreSQL keeps older entries. There is no automatic pruning yet. The observation time selects the assignment interval. The server snapshots the equipment ID and import-time label, location and operator. Deleted equipment with a historical match may appear as removed.

Checkpoint IDs are unique across the railroad. A checkpoint has one fixed reader and location in this iteration. Deleting the location detaches the checkpoint and blocks new imports there. Use a fresh checkpoint ID for a replacement. Tag assignments are one per item, one item per tag at a time. Removing or replacing a tag closes the previous interval.

## Place a checkpoint on track

1. Register a checkpoint under **Railroad → RFID**. Its logical location determines which layout can use it.
2. Open **Track layout** on that layout and select the **RFID** tool. Choose the checkpoint and tap the rail where the reader belongs. Alternatively choose a track segment and adjust the position slider.
3. Choose **Save plan**. Select the purple marker to inspect up to five matching passages from the latest 50 receipts across the railroad. Each entry shows observation time, distinct tags and the equipment labels saved at import. The panel refreshes as simulated reads arrive.

The marker follows changes to the segment. Splitting the track preserves its position. A marker exactly on a split belongs to the end of the first segment. **Remove marker** and track deletion affect the drawing only. If a location has been deleted, remove its detached marker before saving. The registry and stored observations remain separate from plan edits.

The plan stores each marker as a checkpoint ID and curve parameter from A (0) to B (1). On flex track this parameter need not equal the fraction of physical length. Markers and sightings do not affect block detection, route locking, movement history or equipment positions.

## Run a train past a reader

The server generates simulated passages directly from train motion. This scenario runs without a Python reader or an open browser tab.

1. On the Pine Ridge & River demo, assign `00A1` to PRR 81 and leave PRR 82 untagged. Register `west-yard` and place its marker on track 2, the straight segment through West Yard. Save the plan.
2. Set the simulated North block’s Curve, West and East sections to clear in the block simulator. In **Dispatcher**, select **North main** and choose **Align and lock** once the route is available.
3. Select **Twin Peaks** under **RFID consist**, then **Run test train**. The selection supplies the test’s simulated equipment identities only. Choose **No tags** to rehearse an empty window.
4. Check the marker in **Track layout** or expand the new **Layout train · North main** entry in **Railroad → RFID**. Compare it with Twin Peaks. Expect one observed unit, PRR 81, and one unobserved unit, PRR 82.

For a throttle rehearsal, place a stopped forward cab on a locked simulated route and drive past a checkpoint. A single cab supplies its locomotive ID. A consist cab supplies the whole roster consist including unpowered cars. The server takes that membership snapshot at placement. It resolves tag assignments at crossing time and attributes the window to the placing operator.

One window represents the train midpoint crossing one marker. Stopping over the reader does not repeat the window. Backing across it produces a new window with reversed tag order. This approximation does not model antenna range, spacing or individual car passage times. Tag order alone cannot establish direction. The separate virtual reader remains available for missed reads, duplicates and outages.

The server writes observations in the background. Its 256-window in-memory queue can lose observations during overload, database failures or shutdown. Queue overflow and write failures appear in the server log. At most the first 128 tagged units in travel order are included per window. These observations do not drive block detection, route release, throttle ownership, roster positions or freight updates.

## Watch a live rehearsal

Use the [virtual reader](https://github.com/railruntime/rfid#run-a-live-virtual-reader) from the RFID repository after registering the reader and checkpoint. Substitute a local operator username and enter the password when prompted.

```sh
python3 -B live.py --username casey --reader reader-1 --checkpoint west-yard --count 6 --interval 2 --offline-every 4 --offline-for 2 00A1 FFFF
```

Watch **Railroad → RFID** without refreshing. Windows four and five should arrive together after the simulated outage. The summary shows the reader and elapsed seconds between observation and receipt. This delay includes clock differences. A quiet reader sends no heartbeat, so the page cannot establish reader connectivity.

**Pause updates** holds back automatic RFID refreshes in this tab while you inspect a passage. Manual refreshes and edits can still reload data. **Resume updates** fetches the latest 50 receipts. Pausing does not stop readers, writes or layout changes. Each window uses the existing simulated passage API and the importing operator’s permissions. Replaying a stored window does not emit a new notification.

Use a disposable database for continuous runs. Stop the reader with Ctrl+C. Its pending queue is in memory only.


## Compare a passage with a consist

Open **Railroad → RFID** and expand a passage under **Last 50 passages**. Suggestions also appear in the recent sightings for a selected checkpoint in **Track layout**.

The comparison uses saved equipment IDs against **current** consist membership, including locomotives. Historical membership is not reconstructed. Each distinct identified unit counts once, even if the reader reports it repeatedly. Unknown tags and equipment outside a consist contribute no votes.

| Evidence | Review behavior |
| --- | --- |
| One consist has the most matches | Its comparison opens automatically. The count shows how many of its expected units were observed. |
| Just one member matches | The suggestion is labeled tentative, even for a one-unit consist. |
| Several consists tie for the lead | The tied names appear together. Select a consist manually. |
| Empty window or no matching members | No suggestion. You can still compare with any current consist. |

A lead measures the number of shared identities. It is not a probability or proof of coupling. Two matches out of five outrank one out of one. Check the unobserved members, unexpected units and unknown tags before drawing conclusions.

Use **Compare with current consist** to override a suggestion. Live updates leave an open comparison on the selected revision. If that revision changes or the consist is disbanded, choose again. Closing and reopening the passage starts a fresh review. Suggestions and comparisons never record movements, change membership or select a cab.

For a demo, assign `00A1` to PRR 81 and `CC03` to hopper PRR 301. Leave `FFFF` unknown. Generate a fresh file and expand it. With the original demo roster, expect a tentative Twin Peaks suggestion.

```sh
python3 -B simulate.py --reader reader-1 --checkpoint west-yard --repeat 2 00A1 CC03 FFFF > review.json
```

| Result | Expected in this rehearsal |
| --- | --- |
| Observed | PRR 81, one of two expected units |
| Unobserved | PRR 82 could have been missed or untagged |
| Unexpected | PRR 301 has a saved match outside Twin Peaks |
| Unknown | FFFF has no saved match |

Repeated reads count once per equipment ID or unknown tag. An unknown tag might belong to an unobserved member. Check the train before making changes. No comparison writes to the roster, consist, movement log or passage.

## Review equipment sightings

In **Roster**, open the RFID entry beside a locomotive or car’s recorded location. **RFID discrepancies** filters the roster to items with differing recorded and observed locations or conflicting observations. It includes earlier sightings superseded by manual moves so you can inspect why the records differ.

The timeline follows the equipment UUID saved at import. It survives tag replacement and includes the original label, checkpoint, tag, repeated read count, reader, operator and any simulated route. Unknown reads remain in passage history. Assigning their tags later cannot identify them retroactively.

The latest sighting is selected by observation time, then receipt time and passage ID. Times are displayed in the browser’s local time zone. Use **Older sightings** for additional pages of 50. Refresh to include late arrivals.

1. Review the recorded location alongside the simulated evidence. Verify the item's actual location independently.
2. If the destination is correct, check the verification box and choose **Record verified move**. A new latest passage requires fresh verification.
3. Inspect **Movements** for the operator, destination and reference to the simulated passage. Recording a move leaves all sightings intact.

The shortcut is unavailable for a consist member, removed destination, matching location, simultaneous observations at different locations or a sighting at or before a recorded movement. The server rechecks the latest evidence and current equipment revision when recording. Use the usual **Movements** or **Consists** workflow for independent corrections.

**Demo rehearsal** — Tag PRR 301 at Pine Ridge and simulate a read at West Yard. Inspect the discrepancy before moving anything. In a disposable demo, manually verify the new position and record it. The recorded and observed locations should now agree. A later manual move takes precedence over this earlier observation.

## API

Use the normal session cookie and JSON. Viewers have no RFID access. Administration requires the administrator role. Operators may review and import.

- `GET /api/rfid/sightings` returns latest sightings by equipment UUID. Add `equipmentId` for one timeline and `before` with the last passage UUID for its next page.
- `POST /api/movements` accepts an optional `rfidPassageId` with the operator's verified destination, equipment ID and current revision. A stale or conflicting reference returns 409.
- `GET /api/rfid` returns current tags by equipment ID, checkpoints and recent passages.
- `POST /api/rfid/checkpoints` accepts `id`, `reader` and `locationId`.
- `PUT /api/rfid/tags` accepts `equipmentId`, `previous` and `tag`. Use the empty string for an unassigned value. Stale or duplicate assignments return 409.
- `POST /api/rfid/passages` accepts the [simulation v1 object](https://github.com/railruntime/protocol/blob/main/RFID.md) up to 16 KiB. A new window returns 201, identical retries return 200 and changed content with the same ID returns 409. Future times, unknown reader pairs and windows before registration are rejected.

No import changes movements, consists, location, freight or control state. Reads cannot establish continuous occupancy, direction or clearance. A missing tag may simply be a missed read.
