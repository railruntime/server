# 0.1.0-alpha review

Unreleased candidate for local use with a single server process and PostgreSQL. No tag or published release. The API and database design may still change.

## Suggested pull request

**Title** — Establish the local railroad server and multi-operator simulator

The branch adds the Go server, embedded web UI and PostgreSQL storage. Operators can manage equipment, plan track independently of locations, move freight and run simulated trains across several browsers. It includes an optional demonstration railroad, recovery tools and repeatable installation checks.

Review account permissions, database migrations, recovery and simulated control ownership first. Then follow the [demo](../README.md#try-pine-ridge--river) in two browser profiles. Back up existing development data before switching branches. To roll back database changes, restore the matching backup into a separate database and run the matching binary.

## Evidence and limits

- Passed locally on PostgreSQL 19 with Chrome, including the native migration and restart scenario, demo refusal, two-browser operation and mobile roster check. Browser HTTP requests were restricted to the local origin.
- Passed frontend tests and production build, Go vet, database-backed race tests and backup recovery including geometry, background bytes, inventory and paused clock. Vite emitted nonfatal Lucide React module directive warnings.
- Pending Docker-host verification of the image and container replacement. The workflow has not run remotely. A fully disconnected host trial and extended operator session remain manual checks.
- Simulated readings and recorded locations provide no physical clearance guarantee. The [device boundary](device-boundary.md) is a proposal. No firmware, controller transport or hardware has been validated.
- Keep the deployment private. The default HTTP listener is local. Use an SSH tunnel for remote access. Backups contain private data. See the [distribution checklist](licensing.md).

## Handoff

Review CI on the published branch before merging. Record hardware integration decisions in the shared protocol and architecture projects. Keep new server features on hold until an operating session or device integration identifies a specific need.
