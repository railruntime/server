# 0.1.0-alpha review

Unreleased candidate for local use with a single server process and PostgreSQL. No tag or published release. The API and database design may still change.

## Suggested pull request

**Title** — Establish the local railroad server and multi-operator simulator

The branch adds the Go server, embedded web UI and PostgreSQL storage. Operators can manage equipment, plan track independently of locations, move freight and run simulated trains across several browsers. It includes an optional demonstration railroad, recovery tools and repeatable installation checks.

Review account permissions, database migrations, recovery and simulated control ownership first. Then follow the [demo](../README.md#try-pine-ridge--river) in two browser profiles. Back up existing development data before switching branches. To roll back database changes, restore the matching backup into a separate database and run the matching binary.

## Evidence and limits

- Passed locally on PostgreSQL 19 with Chrome, including the native migration and restart scenario, demo refusal, two-browser operation and mobile roster check. Browser HTTP requests were restricted to the local origin.
- Passed frontend tests and production build, Go vet, database-backed race tests and backup recovery including geometry, background bytes, inventory and paused clock. Vite emitted nonfatal Lucide React module directive warnings.
- The [readiness trials](readiness.md) cover loopback-only recovery from a native backup, a moved pickup across restart, shared hub decisions and host firmware tests.
- The Compose job exercises container replacement on GitHub Actions. Verification on a target home server is pending. A fully disconnected host trial and extended operator session remain manual checks.
- Simulated readings and recorded locations provide no physical clearance guarantee. The [device boundary](device-boundary.md) is a proposal. No firmware, controller transport or hardware has been validated.
- Keep the deployment private. The default HTTP listener is local. Use an SSH tunnel for remote access. Backups contain private data. See the [distribution checklist](licensing.md).

## Operating session rehearsal

The [session test](../tests/browser/session.mjs) runs Pine Ridge & River with a desktop administrator and a phone-width operator in separate Chrome contexts. It seeds the demo and test prices, signs in and creates the crew account through the API, then operates through the browser. It reads back the server records to check the results.

Use Node 22, Go, Chrome and PostgreSQL client tools. Set PGHOST, PGPORT, PGUSER and any required PostgreSQL credentials for an isolated test cluster with database creation privileges. Set CHROME_BIN if Chrome is outside /usr/bin/google-chrome. Run from the server repository root.

```sh
npm --prefix web ci
npm --prefix web run build
npm --prefix tests/browser ci
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --workspace
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --manifest
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --local
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --empties
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --steel
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --contracts
```

The test creates a random database and builds a temporary server. It drops that database on exit. It uses no decoder or physical interfaces.

1. Start a session, generate two orders and claim one. Bring Twin Peaks from West Yard to Pine Ridge and add the assigned hopper. Try to move the train during loading and verify the rejection.
2. Advance the paused clock 15 minutes and confirm loading. Restart the server. The claim and load must survive. Release the job and have the second operator claim it.
3. Open the assigned throttle, take control and apply 5%. Stop and release before returning to Freight. Verify that driving alone has not moved the recorded train.
4. Record the move to River Bend, start unloading, advance 10 minutes and deliver. Close the session and restart again. Check the two crew members, three equipment records, two moves, one receipt and the outstanding second order.

The 70-ton load earns Summit Mine 280 credits at four credits per ton. Production costs 70 credits. River Power pays 280. Over 25 simulated minutes the mine produces five tons and the plant consumes five. Expected closing stocks are 115 and 85 tons respectively.

The second run repeats the delivery in [Operating workspace](operations.md#operating-workspace). It checks order retention on reload, live handoff, cab controls, phone-width emergency stop visibility, delivery and selection of another order. Both paths must produce the same inventory, accounting and session totals. A longer human session and physical train handling remain untested.

### Customer contract variant

The `--contracts` run sets up a [contract](operations.md#customer-contracts) for 70 tons every 15 simulated minutes with a 25% discount. It checks that reviewing suppliers and a suggested order leaves assignments unchanged, confirms a delivery ten minutes late, checks the 70-credit reduction against the sale, generates the next cycle and checks the late count and longest delay in Industry performance.

### Steel mill variant

The `--steel` run installs the [steel mill demo](operations.md#run-the-steel-mill-demo) through the native script. It verifies dispatch suggestions for both missing inputs, checks the forecast against booked loads, advances the clock with a missing input and confirms four deliveries through two factories to the warehouse. It also checks that River Steel ran for 60 of 120 enabled minutes while Valley Works remained idle.

### Empty supply variant

The `--empties` run starts with the hoppers at West Yard. It generates two [empty car requests](operations.md#empty-car-requests), puts one on Twin Peaks, restarts after pickup and sets it out at Pine Ridge. It checks that one request remains and that loading can start on the original order without a delivery receipt.

### Multi-stop local variant

The `--local` run configures a loading tipple and an unloading pit. It checks that a full River Bend receives no new orders, increasing the limit by one allows one order and reducing it again preserves that job. It [plans a coal order and an empty move](operations.md#local-switch-list), reorders steps, verifies that planning leaves the train intact and restarts after pickup. It checks the order and train warnings, selects both spots and verifies delivery, the empty car’s final position, train membership and the receipt count.

### Two-order manifest variant

The `--manifest` run adds both hoppers to Twin Peaks, starts both loads before advancing time, then restarts the server and hands the manifest to the second operator. Verify two moves, four units, two deliveries in 25 simulated minutes and two durable receipts. The run also checks one setout and the mobile cab controls. It enables [railroad finances](operations.md#railroad-finances), records fuel, voids a duplicate charge and verifies 35.30 credits of operating profit after restart. See [Train manifests](operations.md#train-manifests).

## Hub failure rehearsal

Run the Go checks from the server checkout. They use a controlled clock and require no running database or hub. The regular server CI suite includes these checks.

```sh
go test -race -count=1 ./internal/layout -run Peer
```

The tests cover acknowledgements just before and exactly at the five-second heartbeat deadline, an unanswered throw, a retried snapshot after a lost reply, independent heartbeat deadlines and credentials, and rejection of stale reports after replacement.

For the full browser run, use the [operating session prerequisites](#operating-session-rehearsal) with Python 3.10+ and a matching sibling checkout containing `../hub/peer.py`. Run against a disposable cluster only.

```sh
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --hub-peer
```

The [test harness](../tests/browser/hub-peer.mjs) starts two Python processes on the same layout. A temporary loopback listener affects Mine tower only.

1. Hold its first acknowledgement for 650 ms. Dispatcher must show unknown both before and after acknowledgement until the points report reverse.
2. Drop the response carrying the next throw by closing the connection after the server handles the poll. Expect one connection failure message from the Python process. Mine tower times out and its readings become unknown. East tower continues reporting changes.
3. Pair a replacement. Verify the previous request is gone and the section stays unknown until a new reading. Kill the replacement and check that the section returns to unknown.
4. Return to built-in simulation and complete the freight rehearsal. Look for both the hub restart success message and `Operating session passed`.

The browser run is optional because it uses a second repository. It exercises desktop processes only. It provides no evidence of physical stopping or radio reliability.

## Handoff

Review CI on the published branch before merging. Record hardware integration decisions in the shared protocol and architecture projects. Keep new server features on hold until an operating session or device integration identifies a specific need.
