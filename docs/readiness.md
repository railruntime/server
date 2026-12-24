# Operations and hardware readiness

Run these checks from the server repository after [setting up the test environment](verification.md). Use disposable data. Record each checkout revision, local changes, operator, setup, result and first unexpected event. Host simulations and physical observations belong in separate records.

## 1. Compare turnout decisions

Use Python 3.10+ and a trusted sibling [hub checkout](https://github.com/railruntime/hub) with the standalone bench. The Go test runs Dispatcher alone by default. Set the variable to run each case through a fresh Python process too.

```sh
RAILRUNTIME_HUB="$(realpath ../hub)" go test -race -count=1 -v ./internal/layout -run '^TestPeerRouteTrial$'
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --hub-peer
```

The [comparison](../internal/layout/route_trial_test.go) requests reverse for the siding, checks acknowledgement separately from position and attempts a competing main reservation. Both implementations must retain the siding and exclude the main. Each row probes an actual simulated start on a fresh fixture.

| Evidence | Siding start |
| --- | --- |
| Acknowledged, both readings unknown | Refused |
| Normal points, clear block | Refused |
| Reverse points, occupied block | Refused |
| Reverse points, unknown block | Refused |
| Reverse points, clear block | Allowed |
| Replaced peer, old report rejected, fresh reverse and clear | Refused |
| Same recovery followed by release, new lock and verified alignment | Allowed |

All seven decisions matched the standalone hub at `816d4cb`. The [protocol example](https://github.com/railruntime/protocol/blob/main/TURNOUT.md) supplies the scenario. The standalone model handles individual readings and Dispatcher receives complete snapshots. Their rejection wording can differ. Record the first differing action and readings if a case fails. The separate [browser rehearsal](alpha.md#hub-failure-rehearsal) covers real loopback peer traffic, timeouts and replacement. Neither test proves actuator position or train protection.

## 2. Prepare the locomotive bench

With trusted sibling decoder, throttle and protocol Git checkouts, Python 3.10+, C++17 and OpenSSL development files, run:

```sh
scripts/test-endpoints
RAILRUNTIME_TEST_CLUSTER=yes scripts/test-handoff --cycles 20
```

The first script checks that both firmware projects pin the same protocol commit and extracts that commit locally to a temporary directory. It runs both host images and the pinned reference suite. It does not change checkouts, build ESP32 binaries or open serial ports. The handoff test uses the current desktop bench separately. This distinction matters when the desktop protocol has advanced beyond the firmware pin.

The host run covered decoder `0ae9862`, throttle `72ae1cc` and protocol `9a32abb` (66 reference tests). The desktop run completed 20 round trips plus lost command, lost reply, watchdog, independent decoder and server restart checks.

**Isolated-board trial pending.** Keep motors and track power disconnected. Use the [board setup guide](bench.md#board-setup) to record board model, chip, image profile, full firmware and protocol revisions, and both USB consoles. Check startup, reciprocal enrollment, reset persistence, revocation and radio loss. With the server and hub absent, compare observations with the [standalone cases](https://github.com/railruntime/protocol/blob/main/STANDALONE.md). Record unsupported cases explicitly. Check that reconnection alone never restores motion demand. Keep pairing secrets out of reports. Leave physical braking and cutoff verification open.

## 3. Reconcile a changed pickup

```sh
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --local
RAILRUNTIME_TEST_CLUSTER=yes node tests/browser/session.mjs --manifest
```

The local rehearsal uses two authenticated accounts. One plans a mixed train and a second records hopper 303 at West Yard instead of River Bend. The warning must survive server restart with the same plan. The crew then records the return, verifies the capacity warning and finishes the job. The manifest rehearsal separately exercises a handoff and restart. The API test rejects an attempted pickup at the old position without changing membership or advancing the list.

**Human trial pending.** Use the [local switch list](operations.md#local-switch-list) with a dispatcher and a second operator. Agree on the starting positions, then have one operator move an uncoupled car and record the change while the other consults the list. Restart between stops. Check the physical position before correcting a record. If the car stays at its new location, remove and replan its work. Log any ambiguous instructions, capacity conflicts, time to reconcile, crew handoff and final car counts.

## 4. Recover with loopback only

On Linux with unprivileged user and network namespaces, util-linux, iproute2, a built web UI, installed browser dependencies, cached Go modules and PostgreSQL client tools, set PGHOST to the absolute socket directory of a disposable PostgreSQL 19 cluster. Use a dedicated account with database creation rights.

```sh
RAILRUNTIME_TEST_CLUSTER=yes scripts/test-offline
```

This [test](../scripts/test-offline) creates a network namespace with only loopback, disables Go module downloads and runs a native install from cached dependencies. It drives the demo, stops the server, backs up the database and starts the server on a restored copy. A browser creates an Inner loop layout. SQL checks that the change exists only in the copy. The separate backup fixture checks corrupt archives, photos, track geometry, freight timers, industry runtime and paused clocks.

The test passed locally. PostgreSQL remains on the host and is reached by Unix socket. This does not cover installing missing dependencies offline, a physically disconnected home host or Docker volume replacement. For a real deployment, follow the [installation and rollback guide](install.md) and verify recorded positions before resuming.
