# Installation and recovery

Run commands from the repository root. Use one server process per database. For local development and testing, see [Verification](verification.md).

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

1. Pause each economy if you want specific stopping points. Online backups also work. Choose a new directory each time.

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

5. To switch, stop the server with `docker compose stop server`. Record the previous `RAILRUNTIME_DB` setting, then set `RAILRUNTIME_DB=railroad_recovered` in `.env` and run `docker compose up -d` for both services. Sign in again and inspect the roster, photos, layout, balances and open orders. Every restored clock starts paused even when offline progression is enabled. Verify actual equipment positions before resuming.

6. To roll back, stop the server, restore the previous setting (unset defaults to `railruntime`) and run `docker compose up -d`. Edits on the two copies stay separate. Pause the original clocks before switching to avoid offline progression on rollback.

For native operation install the PostgreSQL 19 client tools, set libpq variables such as `PGHOST`, `PGUSER` and `PGDATABASE` and use `scripts/railroad --native backup DIRECTORY` or `scripts/railroad --native restore DIRECTORY NEW_DATABASE`. The script does not read `DATABASE_URL`. Stop the server and update both its `DATABASE_URL` and your shell's `PGDATABASE` when switching. Use lowercase database names beginning with a letter, followed by letters, digits or underscores, up to 63 characters.
