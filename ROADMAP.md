# Server roadmap

## Current focus

Stabilize the [0.1.0-alpha candidate](docs/alpha.md) for local simulation. The [implemented feature checklist](docs/checklist.md) covers roster, operations, layout, economy and simulated control.

- [x] Exercise native startup, recovery and two-browser simulated operation on PostgreSQL 19.
- [ ] Confirm clean installation and container replacement on a Docker host.
- [ ] Review the branch and collect feedback from a full operating session.

## Next integration

The [read-only bench monitor](docs/bench.md) connects one simulated peer to Settings and records observed faults. Review longer operating sessions, interrupted connections and registration before considering additional devices or command routing.

## Later possibilities

Use operating feedback to prioritize additional dispatch features. Revisit RFID as a source of checkpoint observations after locomotive communication is understood. Keep dates and ordering flexible across the [ecosystem roadmap](https://github.com/railruntime/architecture/blob/main/ROADMAP.md).
