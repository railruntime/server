# Connecting a future controller

The [desktop bench](bench.md) supports observation and opt-in host-only commands. The simulated gateway and handheld use distinct paired identities. The host arbitrates browser actors and the simulated decoder enforces the active radio session. Physical multi-peer pairing remains a proposal.

## What exists

The browser uses the local HTTP API and WebSockets. Server memory holds simulator leases, active trains, route locks and readings. PostgreSQL holds equipment and location UUIDs, consist membership, the drawing and its revision. A pin refers to a location. A port identifies an endpoint within one drawing revision. Redrawing or splitting track can change port numbers.

The [virtual hub rehearsal](operations.md#virtual-layout-hubs) runs inside the server. A layout revision scopes ephemeral hub IDs, numbered channels and bindings. Simulated device sessions restart on manual reconnection. A real-time ticker drives heartbeats and invalidates pending work before processing delayed deliveries. Position readback and block readings remain separate. Routes interrupted by loss of a bound channel require manual release and a new lock.

This exercise borrows the session and ordering checks from the protocol repository’s TURNOUT.md rehearsal. It generates its own observations and saves the first report per binding for rejection tests. It does not implement an external transport, peer authentication, durable enrollment, a separate command acknowledgement or the bench snapshot exchange. The timing values are simulation choices.

## Proposed identities and ownership

- Give each enrolled device a stable opaque ID and each addressable channel a stable ID within the device. Store explicit bindings to equipment or future stable turnout and section IDs. Names, network addresses, drawing offsets and port indices can change.
- Require review of bindings after a split, deletion or device replacement. Leave unresolved channels unavailable. Restoring a backup must require reconciliation with present devices before control is enabled.
- Browser and handheld requests should obey the same ownership and handoff rules. A server lease coordinates operators. A local controller must independently enforce permitted motion, stop behavior and communication loss.

## Commands and observations

A command should carry a unique request ID, channel, current control session, expiry and requested value. Track accepted, rejected, expired and uncertain outcomes separately from observed state. An acknowledgement of a turnout command alone cannot establish point position. Display the requested position separately until independent feedback confirms it.

Identify each telemetry sample by device, boot session, channel and sequence. Track local receipt time and quality. Ignore duplicates and older samples within a boot session. On disconnect, timeout or reboot, invalidate stale feedback and show Unknown. A missing sample cannot clear occupancy. RFID provides a checkpoint observation only. Use real elapsed time for freshness and watchdogs regardless of simulation speed.

## Reconnection and first test

Start unbound or offline. Authenticate the peer, discover capabilities, reconcile bindings and obtain a fresh snapshot before enabling control. On reconnect discard queued motion, reacquire ownership and require explicit operator action. Emergency stop and communication-loss behavior must remain available without the server, network or browser.

Test with a simulated peer first. Drop an acknowledgement, reorder telemetry, restart each side and replace a device. Confirm no automatic movement, no false clear and no silent rebinding. Transport, provisioning, watchdog intervals, local stop behavior and physical validation remain open decisions.
