# Verification

Run these commands from the repository root. Use a disposable PostgreSQL 19 cluster with database creation rights. Set the standard PostgreSQL client variables and point `TEST_DATABASE_URL` at that cluster. The Go persistence tests create isolated schemas and skip without this variable.

```sh
npm --prefix web ci
npm --prefix web test
npm --prefix web run build
go vet ./...
go test -race -count=1 ./...
npm --prefix tests/browser ci
RAILRUNTIME_TEST_CLUSTER=yes scripts/test-backup
RAILRUNTIME_TEST_CLUSTER=yes scripts/test-install native
```

Build the UI before testing Go because the server embeds its output. Native tests use PostgreSQL client tools, Bash, OpenSSL, curl and GNU coreutils. Use the same PostgreSQL major version for dump and restore. Browser checks use installed Google Chrome at `/usr/bin/google-chrome` or `CHROME_BIN`. Reserve loopback port 19329.

The native installation test creates a temporary database with the original roster schema and runs the current binary twice. Recovery tests use separate databases and deliberately attempt duplicate and damaged restores. Expect errors from these negative checks. Check the exit status and final success message.

For a clean Compose install with Docker Compose v2, install the browser dependencies above and run the following command.

```sh
scripts/test-install compose
```

This builds the image in a random Compose project, loads the demo and replaces both containers with their volume retained. Cleanup removes that project's volumes. Both installation tests exercise login, duplicate demo refusal, simulated detection, route conflicts, movement, emergency stop and a narrow roster view after restart. The browser test blocks off-origin HTTP requests. For a full disconnected-host trial, use the [manual checklist](checklist.md) on another installation.

The [CI workflow](../.github/workflows/ci.yml) runs native and Compose jobs separately.
