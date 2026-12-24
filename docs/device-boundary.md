# Connecting a future controller

The [desktop bench](bench.md) supports observation and opt-in host-only commands. The simulated gateway and handheld use distinct paired identities. The host arbitrates browser actors and the simulated decoder enforces the active radio session. Physical multi-peer pairing remains a proposal.

## What exists

The browser uses the local HTTP API and WebSockets. Server memory holds simulator leases, active trains, route locks and readings. PostgreSQL holds equipment and location UUIDs, consist membership, the drawing and its revision. A pin refers to a location. A port identifies an endpoint within one drawing revision. Redrawing or splitting track can change port numbers.

The [virtual hub rehearsal](operations.md#virtual-layout-hubs) runs inside the server. PostgreSQL stores hub IDs, numbered channels and bindings on each layout. Simulated device sessions restart on manual reconnection. A real-time ticker drives heartbeats and invalidates pending work before processing delayed deliveries. Position readback and block readings remain separate. Routes interrupted by loss of a bound channel require manual release and a new lock.

This exercise borrows the session and ordering checks from the protocol repository’s TURNOUT.md rehearsal. It generates its own observations and saves the first report per binding for rejection tests. The timing values are simulation choices.

An optional [local process](operations.md#local-hub-process) takes exclusive responsibility for readings on one hub. The protocol repository's HUB_PEER.md describes the loopback HTTP exchange. One-use pairing and per-session bearer credentials live in memory. A complete, ordered snapshot acts as the heartbeat. Acknowledgement records acceptance only. A later sample reports the points. Simulated crossings cannot write external inputs, and a snapshot cannot establish the order of multiple detector changes. The process is trusted to report current values. Durable enrollment, physical feedback and independent protection remain open.

## Automatic test train limits

[Signal enforcement](operations.md#signal-enforcement) runs under the layout simulation lock before moving an automatic test train. The browser displays confirmed distances for these runs. A delayed tick can enter at most one new block. Detector crossings and RFID windows use only the distance actually travelled.

Dispatcher, interlocking and automatic release retain the full detector history. The motion check builds a temporary view excluding the train's own local occupied sections so it can leave a block after its entrance signal turns red behind it. External occupancy, missing evidence and stuck detectors remain visible. The simulation knows the footprint because it generated the crossings. A real detector cannot establish that identity on its own.

There is no braking model or command path from this check to a cab, decoder or physical hub. Independent embedded protection remains necessary.

## Saved virtual wiring

The server assigns opaque IDs to drawing segments, turnouts and detection sections. A section shares one ID across its segments. Existing plans without IDs receive layout-local identifiers based on the original revision and order, which the next save writes into the drawing. Subsequent saves preserve recognized IDs and mint new ones for additions. Clients should preserve returned IDs when editing the same equipment and omit them on replacement.

Each binding records the target ID plus the ordered segment ends for a turnout or the sorted set of segment IDs for a detector. Name and coordinate edits leave this comparison intact. Plan saves reconcile the wiring in the same database update, guarded by the drawing and wiring revisions. Changed membership or leg roles disable the binding until an administrator unassigns and reassigns it. Missing equipment leaves an unassigned target reference for review. Matching labels cannot reconnect it.

Only configuration changes write the hub map. A server restart or plan revision restores hubs disconnected. Live samples, commands, sessions, simulated faults and locks stay in memory. Restored channels require explicit reconnection and new feedback. This is a local simulation identity model. It makes no assertion about the identity or physical wiring of a real board.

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
