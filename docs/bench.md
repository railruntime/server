# Observe a simulated locomotive

Use a native server and the protocol desktop simulator on the same trusted workstation. This opt-in integration supports one bench per server process. It does not connect to USB boards, send commands or link the simulator to the server's Throttle page. A server emergency stop cannot stop this independent bench.

## Connect

1. Follow [native setup](install.md#native-development) through the web build. Use matching server and protocol checkouts with the signed observation endpoint. The bench requires Python 3.10+, C++17 and OpenSSL development headers.
2. From the server directory run the following in Bash. The example assumes the two repositories are siblings, a free port 8765 and an existing server database configuration. The subshell keeps database and administrator credentials out of the bench process.

```sh
export RAILRUNTIME_BENCH_KEY="$(openssl rand -hex 32)"
export RAILRUNTIME_BENCH_PORT=8765
(
  unset DATABASE_URL RAILRUNTIME_PASSWORD
  exec python3 -B ../protocol/reference/bench/app.py --port "$RAILRUNTIME_BENCH_PORT"
) &
bench_pid=$!
go run -buildvcs=false ./cmd/railruntime
```

3. Sign in as an administrator at [Settings](http://127.0.0.1:8080/#/settings). Create a railroad and roster locomotive first if needed. Under **Simulator bench**, select a locomotive and choose **Bind locomotive**. Binding labels the observation stream. The roster location, track occupancy and cab lease remain independent.
4. In the bench, offer control, claim it and apply a target. Settings shows the last fresh demand and simulated motion. Drop telemetry for two seconds to see Unknown. Try a local trip or simulated storage failure and inspect **Recent device events**. Restore normal delivery and allow a new sample before relying on the display.
5. Use **Local stop** on the bench and confirm inhibition. After stopping Go, use `kill "$bench_pid"` in the same shell to close the simulator. Unset the key to disable the integration on the next server start.

Keep the same private key to recognize the same bench after restart. The example generates a new device identity each time. Store a reusable key in a private environment configuration outside both repositories. Never reuse a radio key or login password. Rotating the key starts a different device history and requires a new binding. Removing the roster entry or changing its kind clears the binding. Unassigning the locomotive keeps the device history.

## What the readings mean

The server polls the numeric loopback address every 500 ms, verifies each response with a fresh challenge and rejects redirects. A failed poll drops the live view. The simulator process has a random instance ID and its decoder has a boot ID and increasing sample sequence. A repeated sample cannot extend its two-second lifetime. The browser refreshes separately, so changes can take another refresh to appear.

PostgreSQL stores the device fingerprint, optional roster binding and up to 100 recent device events per fingerprint. Settings shows the newest 20. These are sampled transitions. An event shorter than a poll interval or a database outage can leave gaps. A direct decoder trip can appear before the last radio sample expires. Live samples stay in memory.

Only use this on a trusted local workstation. The signed response lets the server verify the bench. The local bench itself has no user login. No server credentials are required by the simulator. Container loopback is isolated from the host, so the standard Compose configuration does not enable this integration.
