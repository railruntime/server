# RailRuntime — Local server

Create one railroad, add locomotives and rolling stock, and search by type or road number. The Go server embeds the React interface and saves the roster in PostgreSQL. After installation it runs without internet access or connected hardware.

This early demo supports creation and viewing. Editing, deletion, accounts and device control are outside its current scope. Keep it on loopback. Anyone who can reach the application can change the roster.

## Docker Compose

From this directory with Docker Compose v2 and OpenSSL installed, create a local password once and build the containers. Keep the same password when reusing the database volume.

```sh
test -f .env || (umask 077 && printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env)
docker compose up --build -d
```

Open [localhost:8080](http://localhost:8080). For a remote home server, run `ssh -L 8080:127.0.0.1:8080 user@server` from your workstation and open the same address there.

Use `docker compose logs server` for startup errors, `docker compose restart server` to restart the application, and `docker compose down` to stop both services. The named volume holds the roster. Removing the volume erases it. Start again with `docker compose up -d`.

## Native development

Use Node 22.24+, npm, Go 1.26.12 and a dedicated PostgreSQL database. Set `DATABASE_URL` to a pgx connection string for a role that can create tables. The server applies the initial schema on startup.

```sh
npm --prefix web ci
npm --prefix web run build
go run -buildvcs=false ./cmd/railruntime
```

Rebuild the web assets before restarting Go after frontend changes. The default address is 127.0.0.1:8080. Check database connectivity with `GET /api/health`.

## Verification

After building the UI, run `go test ./...` and `go vet ./...`. Set `TEST_DATABASE_URL` to a dedicated test database to enable the persistence test. It creates and drops an isolated schema and needs permission to create schemas. Without that variable the database test skips.

The native demo was exercised with Chrome and PostgreSQL 19. Docker Compose deployment still needs a smoke test.

[Demo checklist](ROADMAP.md) · [Architecture](ARCHITECTURE.md) · [OpenAPI](api/openapi.yaml) · [Contributing](https://github.com/railruntime/.github/blob/main/CONTRIBUTING.md)

Licensing awaits founder approval.
