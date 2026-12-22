# Monitor simulated locomotives

Use a native server and the protocol desktop simulator on the same trusted workstation. Each simulated locomotive has its own desktop bench process and key. The native Go server polls them independently. It does not connect to USB boards, send commands or link the simulator to the server's Throttle page. A server emergency stop cannot stop this independent bench.

## Start two simulators

Follow [native setup](install.md#native-development) through the web build. Use matching server and protocol checkouts with the signed observation endpoint. The bench requires Python 3.10+, C++17 and OpenSSL development headers.

From the server directory, use Bash with the two repositories in sibling directories. Set the usual database and server password variables first. Choose unused loopback ports. Generate two private keys once and keep them in a private environment file outside the repositories to retain the same identities. The example keeps them in this shell.

```bash
yard_key=$(openssl rand -hex 32)
main_key=$(openssl rand -hex 32)
```

Start the processes below. Reuse the same keys on subsequent starts.

```bash
unset RAILRUNTIME_BENCH_KEY RAILRUNTIME_BENCH_PORT RAILRUNTIME_BENCHES
start_bench() {
  unset DATABASE_URL RAILRUNTIME_PASSWORD
  export RAILRUNTIME_BENCH_KEY="$1"
  exec python3 -B ../protocol/reference/bench/app.py --port "$2"
}
start_bench "$yard_key" 8771 &
yard_pid=$!
start_bench "$main_key" 8772 &
main_pid=$!
export RAILRUNTIME_BENCHES="[
  {\"name\":\"Yard switcher\",\"port\":8771,\"key\":\"$yard_key\"},
  {\"name\":\"North main\",\"port\":8772,\"key\":\"$main_key\"}
]"
go run -buildvcs=false ./cmd/railruntime
```

The server reads the JSON array at startup. Give every entry a distinct name, port and 64-character lowercase hexadecimal key. Add another bench process and array entry for each additional locomotive. Keep the entire array private. The browser receives only a fingerprint for each key.

For a single bench the original setup still works. Leave `RAILRUNTIME_BENCHES` unset, set the same `RAILRUNTIME_BENCH_KEY` in the simulator and server environments, and optionally set `RAILRUNTIME_BENCH_PORT` on the server to match the simulator's `--port` (default 8765). Mixing the two configuration methods blocks startup.

## Use the Devices page

1. Sign in as administrator at [Devices](http://127.0.0.1:8080/#/devices). Create a railroad and roster locomotives first. Pick a simulator, select its locomotive and choose **Bind locomotive**. Repeat for the second simulator. The loopback port identifies the corresponding bench window.
2. In each bench offer control, claim it and apply different targets. Compare both demand readings in the list. Select a device for motion, counters and recent events. The direct console and telemetry can disagree while a radio sample is in flight.
3. Drop telemetry on one bench. Its readings become unknown after expiry. Confirm the other continues reporting. Trip one decoder and check its history. Restart it, then issue a new offer and claim to restore telemetry and authority.
4. Use **Local stop** in each bench and confirm inhibition. Stop Go with Ctrl+C. Close both simulators using `kill "$yard_pid" "$main_pid"` in the same shell if still running.

A configured device retains its locomotive while offline. Select **Unassigned** and **Remove binding** to release it. A locomotive can be bound to only one configured device at a time. Removing a device from the configuration hides it and preserves its history. Explicitly binding its locomotive elsewhere retires the old binding. Changing a name or port preserves identity when the key stays the same. Changing a key creates a new identity. Removing a roster entry or changing its kind clears the binding. Never reuse a radio key or login password.

## What the readings mean

The server polls the numeric loopback address every 500 ms, verifies each response with a fresh challenge and rejects redirects. A failed poll drops the live view. The simulator process has a random instance ID and its decoder has a boot ID and increasing sample sequence. A repeated sample cannot extend its two-second lifetime. The browser refreshes separately, so changes can take another refresh to appear.

PostgreSQL stores the device fingerprint, optional roster binding and up to 100 recent device events per fingerprint. Devices shows the newest 20. These are sampled transitions. An event shorter than a poll interval or a database outage can leave gaps. A direct decoder trip can appear before the last radio sample expires. Live samples stay in memory.

Only use this on a trusted local workstation. The signed response lets the server verify the bench. The local bench itself has no user login. No server credentials are required by the simulator. Container loopback is isolated from the host, so the standard Compose configuration does not enable this integration.
