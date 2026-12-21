# Local server architecture

The [stack decision](https://github.com/railruntime/architecture/blob/main/adr/0002-local-server.md) is accepted. The implementation details below are a starting design for the roster demo.

## Runtime

    Browser — React and TypeScript
        │ Same origin, static assets and REST
        ▼
    Go server — HTTP handlers → roster operations → PostgreSQL
                                                     │
                                               Persistent volume

Vite builds the browser assets. Go embeds and serves them locally, including styles and fonts. Docker Compose starts the server and PostgreSQL. Keep the database internal to the Compose network. Start development on loopback and decide who may read and edit records before exposing the app on the LAN.

## One request through the application

1. The operator adds hopper 0204. React sends a JSON request following the OpenAPI contract.
2. The Go roster operation validates the fields, checks the railroad, assigns an ID and saves the record in a PostgreSQL transaction.
3. After commit the API returns the saved record. React refreshes the roster from the server. Reloading the page repeats only the read.
4. Invalid input returns a field error and leaves the form populated. Failed writes roll back.

## Data to keep

| Record | Proposed fields | Reason |
|---|---|---|
| Railroad | UUID, name | The first screen manages one railroad. An explicit owner keeps its roster together. |
| Equipment | UUID, railroad ID, type, road number | One roster can show locomotives and freight cars together. Keep road numbers as text so 0204 stays intact. |

Start with a required type such as locomotive or hopper. Keep the road number editable and allow it to recur on different equipment. Use the UUID in links and references. Enforce ownership with a PostgreSQL foreign key. Leave tags, positions and assignments out of the first schema.

## Suggested code organization

- `cmd/railruntime/` starts the server and coordinates shutdown.
- `internal/roster/` owns railroad and equipment operations and persistence.
- `internal/httpapi/` maps requests and responses to the contract in `api/openapi.yaml`.
- `migrations/` tracks PostgreSQL schema changes.
- `web/` holds the React and TypeScript project.

Start with Go’s standard HTTP library, pgx, sqlc and Goose as candidate tools. Keep the handler layer thin so future device events can reuse operations without calling the web API.

## Future live operation

Give device sessions their own lifecycle. Bound telemetry queues and define how overload is reported before accepting live traffic. A browser disconnect should only remove its subscription.

Keep simulation time independent of wall time and embedded watchdogs. Persist simulated progress alongside economic changes in one transaction so a restart cannot apply a completed tick twice. Test pause, resume and interrupted updates when that workflow is introduced.

## First implementation check

Create a railroad, add a locomotive and a hopper, reject a blank road number, refresh and restart. Verify the same two IDs, names and road numbers in a fresh browser session and a database test. Run the test against a newly migrated database. Check that no page fetches assets from the internet.
