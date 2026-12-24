// SPDX-License-Identifier: AGPL-3.0-only
// Run against a disposable PostgreSQL cluster with a freshly built web bundle.
import { runInputs } from "./inputs.mjs";
import { runContracts } from "./contracts.mjs";
import { runSteel } from "./steel.mjs";
import { runLocal, runEmpties } from "./local.mjs";
import { rehearsePeer } from "./hub-peer.mjs";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright-core";

assert.equal(
  process.env.RAILRUNTIME_TEST_CLUSTER,
  "yes",
  "Requires a disposable PostgreSQL cluster",
);
process.chdir(join(import.meta.dirname, "../.."));
const db = "rr_session_" + randomBytes(10).toString("hex");
const password = randomBytes(24).toString("hex");
const work = mkdtempSync(join(tmpdir(), "railruntime-session-"));
const binary = join(work, "server");
const manifest = process.argv.includes("--manifest");
const workspace = manifest || process.argv.includes("--workspace");
const errors = [];
let child,
  browser,
  origin,
  created = false;
function run(cmd, ...args) {
  execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"] });
}
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const done = once(child, "exit");
    child.kill();
    await done;
  }
}
async function start() {
  const env = {
    ...process.env,
    DATABASE_URL: "dbname=" + db + " sslmode=disable",
    RAILRUNTIME_PASSWORD: password,
    LISTEN_ADDR: new URL(origin).host,
  };
  for (const k of [
    "RAILRUNTIME_BENCHES",
    "RAILRUNTIME_BENCH_PORT",
    "RAILRUNTIME_BENCH_KEY",
    "RAILRUNTIME_HANDHELD_KEY",
  ])
    delete env[k];
  child = spawn(binary, [], { env, stdio: "inherit" });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("Server exited");
    try {
      if ((await fetch(origin + "/api/health")).ok) return;
    } catch {}
    await delay(100);
  }
  throw Error("Server startup timeout");
}
async function login(username) {
  const page = await browser.newPage({
    viewport:
      username === "casey"
        ? { width: 390, height: 844 }
        : { width: 1440, height: 980 },
  });
  page.setDefaultTimeout(10000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  page.on("pageerror", (e) => errors.push(e.message));
  const res = await page.request.post(origin + "/api/session", {
    data: { username, password },
  });
  assert.equal(res.status(), 200);
  await page.goto(origin + "/#/sessions");
  return page;
}
const button = (page, name) => page.getByRole("button", { name, exact: true });
async function go(page, name) {
  const menu = button(page, "Menu");
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("link", { name, exact: true }).click();
}
const read = async (page, path) => {
  const r = await page.request.get(origin + "/api/" + path);
  assert.equal(r.status(), 200, path);
  return r.json();
};
async function move(page, destination) {
  await page.locator(".trainMove select").selectOption({ label: destination });
  await button(page, "Record consist move").click();
  await page
    .getByText("Recorded Twin Peaks at " + destination + ".", { exact: true })
    .waitFor();
}
async function advance(page, job, minutes) {
  await job.getByRole("button", { name: /Open clock/ }).click();
  await page.locator('.clock input[name="minutes"]').fill(String(minutes));
  const response = page.waitForResponse((r) =>
    r.url().includes("/api/economy/clock"),
  );
  await button(page, "Advance").click();
  assert.equal((await response).status(), 200);
  await go(page, "Freight");
}
async function rehearseTurnout(page) {
  await go(page, "Dispatcher");
  await page.getByLabel("Simulated turnout").selectOption("Summit");
  await page.locator(".pointControls summary").click();
  const fault = page.getByLabel("Turnout fault");
  const travel = page.getByLabel("Throw delay");
  const readout = page.locator(".pointReadout");
  await fault.selectOption("stuck");
  await readout.filter({ hasText: "Stuck" }).waitFor();
  await button(page, "Reverse").click();
  await readout.getByText("Requested reverse").waitFor();
  await readout.getByText("Reported normal").waitFor();
  await fault.selectOption("offline");
  await readout.getByText("Reported unknown").waitFor();
  assert.ok(await button(page, "Reverse").isDisabled());
  await fault.selectOption("none");
  await readout.getByText("Reported normal").waitFor();
  await travel.selectOption("1000");
  await page.locator(".pointControls summary").filter({ hasText: "1 s" }).waitFor();
  await button(page, "Reverse").click();
  await readout.filter({ hasText: "Moving" }).waitFor();
  await readout.getByText("Reported reverse").waitFor();
  await travel.selectOption("0");
  await page.locator(".pointControls summary").filter({ hasText: "Instant" }).waitFor();
  await button(page, "Normal").click();
  await readout.getByText("Reported normal").waitFor();
  await rehearseSensors(page);
  await rehearseSignals(page);
  await rehearseHubs(page);
  await go(page, "Sessions");
}

async function rehearseSensors(page) {
  await page.getByLabel("Simulated block coverage").selectOption("North");
  const row = page.locator(".deskSensors .sectionReading").filter({
    has: page.getByLabel("North / Curve simulated reading"),
  });
  await row.locator("summary").click();
  const reading = row.getByLabel("North / Curve simulated reading");
  const fault = row.getByLabel("North / Curve sensor fault");
  const expire = row.getByLabel("North / Curve Expire after");
  const delay = row.getByLabel("North / Curve Report delay");
  const status = (name) => row.locator('[data-status="' + name + '"]').waitFor();
  await fault.selectOption("stuck");
  await status("stuck");
  assert.equal(await reading.inputValue(), "occupied");
  await fault.selectOption("intermittent");
  await status("waiting");
  await reading.selectOption("clear");
  await status("reported");
  await reading.selectOption("occupied");
  await status("dropped");
  assert.equal(await reading.inputValue(), "unknown");
  await fault.selectOption("none");
  await row.locator(".sensorStatus").waitFor({ state: "hidden" });
  await delay.selectOption("1000");
  await status("waiting");
  await expire.selectOption("5000");
  await row.getByText(/expires after 5 s/).waitFor();
  await page.getByLabel("Simulated route").selectOption("North main");
  for (const name of ["East", "West"]) {
    await page.getByLabel("North / " + name + " simulated reading").selectOption("clear");
  }
  await reading.selectOption("clear");
  await status("pending");
  const home = page.locator('.deskMap [data-signal="0"]');
  const lock = button(page, "Align and lock");
  assert.ok(await lock.isDisabled());
  await status("reported");
  assert.ok(await lock.isEnabled());
  assert.equal(await home.getAttribute("data-aspect"), "Approach");
  await status("stale");
  assert.equal(await home.getAttribute("data-aspect"), "Stop");
  assert.ok(await lock.isDisabled());
  await expire.selectOption("0");
  await status("waiting");
  await delay.selectOption("0");
  await row.locator(".sensorStatus").waitFor({ state: "hidden" });
}

async function rehearseSignals(page) {
  const block = page.getByLabel("Simulated block coverage");
  await block.selectOption("North");
  await page.getByLabel("North / Curve simulated reading").selectOption("clear");
  await block.selectOption("South");
  for (const section of ["Curve", "East", "West"]) {
    await page.getByLabel("South / " + section + " simulated reading").selectOption("clear");
  }
  const aspect = (i, state) =>
    page.locator(`.deskMap [data-signal="${i}"][data-aspect="${state}"]`).waitFor();
  const panel = page.locator(".deskMap details").filter({
    has: page.locator("summary").filter({ hasText: /^Signals/ }),
  });
  await panel.locator("summary").click();
  await panel.getByText("South main is not locked.").waitFor();
  await panel.getByText("South home at Stop.").waitFor();
  await aspect(0, "Approach");
  await aspect(1, "Stop");
  await page.getByLabel("Simulated route").selectOption("South main");
  await button(page, "Align and lock").click();
  await aspect(0, "Clear");
  await aspect(1, "Clear");
  await button(page, "Release route").click();
  await aspect(0, "Approach");
  await aspect(1, "Stop");
  await panel.locator("summary").click();
  const route = page.getByLabel("Simulated route");
  await route.selectOption("North main");
  await button(page, "Align and lock").click();
  await page.getByLabel("Speed (in/s)", {exact:true}).fill("48");
  await page.getByLabel("Signal enforcement", {exact:true}).selectOption("enforce");
  const limit = page.getByLabel("Approach (in/s)");
  await limit.fill("49");
  assert.ok(await button(page, "Run test train").isDisabled());
  await limit.fill("3");
  await button(page, "Run test train").click();
  const train = page.getByRole("group", {name:"Train on North main"});
  await train.getByText(/Approach · North home/).waitFor();
  await train.getByText(/3 in\/s/).waitFor();
  await button(train, "Pause").click();
  await train.getByText("Signal enforcement paused").waitFor();
  await route.selectOption("South main");
  await button(page, "Align and lock").click();
  await button(train, "Resume").click();
  await train.getByText(/48 in\/s/).waitFor();
  await train.waitFor({state:"detached"});
  await button(page, "Release route").click();
  console.log("Linked signals, enforced approach, pause and recovery passed");
}

async function rehearseHubs(page) {
  await go(page, "Devices");
  await button(page, "Layout hubs").click();
  await page.getByLabel("Hub name").fill("Mine tower");
  await button(page, "Add hub").click();
  await page.getByRole("heading", { name: "Mine tower" }).waitFor();
  await page.getByLabel("Assignment", {exact:true}).selectOption({label:"Output · Summit"});
  await button(page, "Assign").click();
  await page.getByText("CH 1 · Output · Summit", {exact:true}).waitFor();
  await page.getByLabel("Assignment", {exact:true}).selectOption({label:"Input · North / Curve"});
  await button(page, "Assign").click();
  await page.getByText("CH 2 · Input · North / Curve", {exact:true}).waitFor();
  await button(page, "Restart hub").click();
  await button(page, "Reconnect").click();
  await page.getByText(/Session 2 ·/).waitFor();
  await button(page, "Replay normal").click();
  await page.getByText("1 rejected · Previous session").waitFor();
  await button(page, "Pause heartbeat").click();
  await button(page, "Reconnect").waitFor();
  await go(page, "Dispatcher");
  await page.getByLabel("Simulated turnout").selectOption("Summit");
  await page.getByText("Mine tower · CH 1 · timeout").waitFor();
  await page.locator(".pointReadout").getByText("Reported unknown").waitFor();
  await page.getByLabel("Simulated block coverage").selectOption("North");
  assert.ok(await page.getByLabel("North / Curve simulated reading").isDisabled());
  await go(page, "Devices");
  await button(page, "Layout hubs").click();
  await button(page, "Reconnect").click();
  await page.getByText(/Session 3 ·/).waitFor();
  const before = (await read(page, "layout/detection")).hubs[0];
  await go(page, "Track layout");
  await button(page, "Signals").click();
  const selected = page.getByLabel("Selected signal");
  await selected.selectOption({label: "South home"});
  assert.equal(await page.getByLabel("Required route").inputValue(), "South main");
  await page.getByLabel("Signal name").fill("South entry");
  await selected.selectOption({label: "North home"});
  assert.equal(await page.getByLabel("Following signal").inputValue(), "South entry");
  await button(page, "Turnouts").click();
  const name = page.getByLabel("Turnout name");
  assert.equal(await name.inputValue(), "Summit");
  await name.fill("Summit east");
  await button(page, "Apply turnout").click();
  const saved = page.waitForResponse(r=>r.request().method()==="PUT" && r.url().includes("/api/layout/plan"));
  await button(page, "Save plan").click();
  assert.equal((await saved).status(), 200);
  await page.getByText(/segments · Saved/).waitFor();
  await go(page, "Devices");
  await button(page, "Layout hubs").click();
  await page.getByText("CH 1 · Output · Summit east", {exact:true}).waitFor();
  const restored = (await read(page, "layout/detection")).hubs[0];
  assert.equal(restored.id,before.id);
  assert.equal(restored.status,"restored");
  assert.deepEqual(restored.channels.map(c=>c.targetId),before.channels.map(c=>c.targetId));
  assert.ok(restored.channels.every(c=>!c.review && !c.sequence && !c.saved));
  await button(page, "Pair local process").click();
  const code = await page.getByLabel("One-use pairing code").inputValue();
  assert.ok(code.length > 32);
  assert.ok(!("pairingCode" in await read(page,"layout/detection")));
  const withPeer = process.argv.includes("--hub-peer");
  if (withPeer) {
    await rehearsePeer(page, origin, code, restored.id, { read, go, button });
  } else {
    await button(page, "Cancel pairing").click();
  }
  await button(page, "Reconnect").click();
  await page.getByText(withPeer ? /Session 3 ·/ : /Session 1 ·/).waitFor();
  await button(page, "Unassign").first().click();
  await button(page, "Unassign").first().click();
  await button(page, "Remove hub").click();
  await page.getByRole("heading", {name:"Connect a simulated layout"}).waitFor();
}

async function main() {
  run("go", "build", "-buildvcs=false", "-o", binary, "./cmd/railruntime");
  run("createdb", "--maintenance-db=postgres", "--template=template0", db);
  created = true;
  const port = createServer().listen(0, "127.0.0.1");
  await once(port, "listening");
  origin = "http://127.0.0.1:" + port.address().port;
  await new Promise((resolve) => port.close(resolve));
  await start();
  const steel = process.argv.includes("--steel");
  if (steel) {
    execFileSync("scripts/railroad", ["--native","demo","steel"], {
      env: { ...process.env, PGDATABASE: db }, stdio: ["ignore","ignore","inherit"],
    });
  } else run(
    "psql",
    "-X",
    "-d",
    db,
    "-v",
    "ON_ERROR_STOP=1",
    "-1",
    "-f",
    "demo/railroad.sql",
    "-c",
    "UPDATE inventory SET unit_price=4,unit_cost=1 WHERE direction='produces'",
  );
  const empties = process.argv.includes("--empties");
  if (empties) run("psql", "-X", "-d", db, "-v", "ON_ERROR_STOP=1", "-c",
    "UPDATE equipment SET location_id=(SELECT id FROM location WHERE name='West Yard') WHERE kind='Hopper'");
  browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
    chromiumSandbox: !process.env.CI,
  });
  let dispatcher = await login("admin");
  if (process.argv.includes("--inputs")) {
    await runInputs(dispatcher, { button, go });
    assert.deepEqual(errors, []);
    return;
  }
  if (steel || process.argv.includes("--contracts")) {
    if (steel) await runSteel(dispatcher, { button, go, read });
    else await runContracts(dispatcher, { button, go, read, advance });
    assert.deepEqual(errors, []);
    return;
  }
  if (!workspace && !empties && !process.argv.includes("--local")) await rehearseTurnout(dispatcher);
  const account = await dispatcher.request.post(origin + "/api/accounts", {
    headers: { Origin: origin },
    data: { username: "casey", role: "operator", password },
  });
  assert.equal(account.status(), 201);
  await dispatcher
    .locator("input[name=sessionName]")
    .fill("Pine Ridge coal extra");
  await button(dispatcher, "Start session").click();
  await dispatcher.getByText("Active session", { exact: true }).waitFor();
  const session = (await read(dispatcher, "operating-sessions"))[0].id;
  const report = (page) => read(page, "operating-sessions/" + session);
  const freight = (page) => read(page, "freight?economyId=main");
  const economy = (page) => read(page, "economy?economyId=main");
  if (manifest) {
    await go(dispatcher, "Economy");
    await button(dispatcher, "Edit railroad rates").click();
    await dispatcher.getByLabel("Track railroad finances").check();
    await dispatcher.getByLabel("Freight fee per delivery").fill("25.50");
    await dispatcher.getByLabel("Operating cost per delivery").fill("4.25");
    await button(dispatcher, "Save railroad rates").click();
    await dispatcher.getByText(/Per delivery · 25.50 credits earned/).waitFor();
  }
  const before = await economy(dispatcher);
  assert.equal(before.clock.running, false);
  await go(dispatcher, "Freight");
  if (empties || process.argv.includes("--local")) {
    const rehearse = empties ? runEmpties : runLocal;
    await rehearse(dispatcher, { button, go, read, login, restart: async () => {
      await dispatcher.context().close();
      await stop();
      await start();
      return login("admin");
    }});
    assert.deepEqual(errors, []);
    return;
  }
  await button(dispatcher, "Generate orders").click();
  await dispatcher.locator(".job").first().waitFor();
  const orders = (await freight(dispatcher)).orders;
  assert.equal(orders.length, 2);
  const order = orders[0];
  const loads = manifest ? 2 : 1;
  const focus = (page, index) => button(page, "Open order #" + orders[index].id).click();
  assert.equal(order.cargo, "70 tons Coal");
  assert.equal(order.stage, "assigned");
  const job = (page) => page.locator("#order-" + order.id);
  const act = (page, name) => button(job(page), name).click();
  async function openWorkspace(page) {
    await act(page, "Open workspace");
    // Hash navigation returns before React replaces the multi-order board.
    const sheet = page.getByRole("region", { name: "Operating assignment" });
    await sheet
      .getByRole("list", {
        name: "Switching steps for order " + order.id,
        exact: true,
      })
      .waitFor();
    assert.equal(
      await sheet.getByRole("combobox", { name: "Freight order", exact: true }).inputValue(),
      String(order.id),
    );
  }
  if (workspace) {
    await openWorkspace(dispatcher);
    await button(dispatcher, "Claim job").click();
    await button(dispatcher, "Release job").waitFor();
  } else {
    await act(dispatcher, "Claim job");
    await button(job(dispatcher), "Release job").waitFor();
  }
  const roster = (await read(dispatcher, "roster")).equipment;
  const hopper = roster.find((e) => e.id === order.carId);
  console.log(
    "Claimed order",
    order.id,
    order.cargo,
    "hopper",
    hopper.roadNumber,
  );
  // Bring the power to the car before adding it to the train.
  if (workspace) {
    const power = dispatcher.getByLabel("Consist for pickup");
    await power.selectOption({ label: "Twin Peaks · West Yard" });
    await button(dispatcher, "Record Twin Peaks at Pine Ridge").click();
    await button(dispatcher, "Add car to Twin Peaks").click();
    if (manifest) {
      await dispatcher.getByRole("button", {name: new RegExp("^Pick up #" + orders[1].id + " ·")}).click();
      await button(dispatcher, "Add car to Twin Peaks").click();
      await dispatcher.getByText(/2 active orders · 4 units/).waitFor();
      await button(dispatcher, "Claim manifest").click();
      await dispatcher.getByText("Manifest claimed.").waitFor();
      await button(dispatcher, "Start loading").click();
      await button(dispatcher, "Advance 15 min").waitFor();
      await focus(dispatcher, 0);
    }
    await button(dispatcher, "Start loading").click();
    await button(dispatcher, "Advance 15 min").waitFor();
    assert.equal(await button(dispatcher, "Take control").count(), 0);
    await button(dispatcher, "Advance 15 min").click();
    await button(dispatcher, "Confirm loaded").click();
    await button(dispatcher, "Record Twin Peaks at River Bend").waitFor();
    if (manifest) {
      assert(await button(dispatcher, "Record Twin Peaks at River Bend").isDisabled());
      await focus(dispatcher, 1);
      await button(dispatcher, "Confirm loaded").click();
      await button(dispatcher, "Record Twin Peaks at River Bend").waitFor();
      await focus(dispatcher, 0);
    }
    await dispatcher.reload();
    await button(dispatcher, "Record Twin Peaks at River Bend").waitFor();
    assert.equal(
      await dispatcher.getByRole("combobox", { name: "Freight order", exact: true }).inputValue(),
      String(order.id),
    );
  } else {
    await go(dispatcher, "Consists");
    await move(dispatcher, "Pine Ridge");
    await button(dispatcher, "Edit consist").click();
    await dispatcher.getByLabel("Add equipment").selectOption(order.carId);
    await button(dispatcher, "Save consist").click();
    await dispatcher.getByText("Saved Twin Peaks.", { exact: true }).waitFor();
    await go(dispatcher, "Freight");
    await act(dispatcher, "Start loading");
    await job(dispatcher)
      .getByText(/· loading$/)
      .waitFor();
    await go(dispatcher, "Consists");
    await dispatcher
      .locator(".trainMove select")
      .selectOption({ label: "River Bend" });
    await button(dispatcher, "Record consist move").click();
    await dispatcher
      .getByText("Finish loading or unloading before recording this move.", {
        exact: true,
      })
      .waitFor();
    assert.equal((await report(dispatcher)).moves, 1);
    console.log("Premature movement blocked during loading");
    await go(dispatcher, "Freight");
    await advance(dispatcher, job(dispatcher), 15);
    await act(dispatcher, "Confirm loaded");
    await job(dispatcher)
      .getByText(/· loaded$/)
      .waitFor();
  }
  const loaded = await economy(dispatcher);
  assert.equal(
    loaded.stocks.find((s) => s.industry === "Summit Mine").quantity,
    183 - 70 * loads,
  );
  assert.equal(
    loaded.stocks.find((s) => s.industry === "River Power").quantity,
    17,
  );
  console.log("Loaded, supplier debited and customer awaiting delivery");
  // A loaded car and its claim must survive without a live browser.
  await dispatcher.context().close();
  await stop();
  await start();
  dispatcher = await login("admin");
  const crew = await login("casey");
  await button(crew, "Join session").click();
  await button(crew, "Join session").waitFor({ state: "hidden" });
  await go(crew, "Freight");
  await job(crew).getByText("Claimed by admin", { exact: true }).waitFor();
  assert.deepEqual((await economy(crew)).stocks, loaded.stocks);
  assert.equal(await button(job(crew), "Open Twin Peaks throttle").count(), 0);
  assert.equal(
    (await freight(crew)).orders.find((o) => o.id === order.id).owner,
    "admin",
  );
  await go(dispatcher, "Freight");
  if (workspace) {
    await openWorkspace(crew);
    await crew.getByText(/Claimed by admin/).waitFor();
    assert.equal(await button(crew, "Take control").count(), 0);
    await openWorkspace(dispatcher);
    await button(dispatcher, manifest ? "Release manifest" : "Release job").click();
    await button(crew, manifest ? "Claim manifest" : "Claim job").click();
    await button(crew, "Release job").waitFor();
    await dispatcher.getByText(/Claimed by casey/).waitFor();
    await button(crew, "Jump to cab").click();
    await crew.waitForFunction(
      () => document.activeElement?.id === "layout-cab",
    );
  } else {
    await act(dispatcher, "Release job");
    await act(crew, "Claim job");
    await button(job(crew), "Release job").waitFor();
    await act(crew, "Open Twin Peaks throttle");
    await crew
      .getByLabel("Freight assignment")
      .getByText(/Summit Mine → River Power/)
      .waitFor();
  }
  assert(
    await crew.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "mobile cab overflows",
  );
  await button(crew, "Take control").click();
  await button(crew, "Release control").waitFor();
  await crew.getByText("You have control", { exact: true }).first().waitFor();
  await button(crew, "Increase speed").click();
  await crew.locator("output").filter({ hasText: /^5%$/ }).first().waitFor();
  assert(await button(crew, "Return to freight").isDisabled());
  assert(await button(crew, "Release control").isDisabled());
  if (workspace) {
    await button(crew, "Job sheet").click();
    await crew.waitForFunction(
      () => document.activeElement?.id === "work-order",
    );
    const stop = await button(crew, "Emergency stop").boundingBox();
    assert(
      stop && stop.y >= 0 && stop.y + stop.height <= crew.viewportSize().height,
      "mobile emergency stop out of view",
    );
    assert(await crew.getByRole("combobox", { name: "Freight order", exact: true }).isDisabled());
    assert(await button(crew, "Release job").isDisabled());
    if (manifest) {
      assert(await button(crew, "Release manifest").isDisabled());
      assert(await button(crew, "Open order #" + orders[1].id).isDisabled());
    }
    assert(await button(crew, "Record Twin Peaks at River Bend").isDisabled());
  }
  await button(crew, "Stop").click();
  await button(crew, "Release control").click();
  if (workspace) {
    assert.equal((await report(crew)).moves, 1);
    await button(crew, "Record Twin Peaks at River Bend").click();
    if (manifest) {
      await focus(crew, 1);
      await button(crew, "Start unloading").click();
      await button(crew, "Advance 10 min").waitFor();
      await focus(crew, 0);
    }
    await button(crew, "Start unloading").click();
    await button(crew, "Advance 10 min").click();
    await button(crew, "Confirm delivery").click();
    await crew.getByText(/Delivered order #/).waitFor();
    if (manifest) {
      await focus(crew, 1);
      await button(crew, "Confirm delivery").click();
      await crew.getByText(/No active orders aboard/).waitFor();
      crew.once("dialog", d => d.accept());
      await crew.getByRole("button", {name: /^Set out Hopper PRR/}).click();
      await crew.getByText(/0 active orders · 3 units at River Bend/).waitFor();
    } else {
      await crew.getByRole("combobox", { name: "Freight order", exact: true }).selectOption(String(orders[1].id));
      await button(crew, "Claim job").waitFor();
      assert.equal(await button(crew, "Take control").count(), 0);
      assert.equal(await crew.getByLabel("Consist for pickup").inputValue(), "");
    }
    assert.equal(new URL(crew.url()).hash, "#/workspace");
    console.log(
      "Workspace pickup, restart, live handoff, throttle and delivery passed",
    );
  } else {
    await button(crew, "Return to freight").click();
    await job(crew).waitFor();
    await crew.waitForFunction(
      (id) => document.activeElement?.id === "order-" + id,
      order.id,
    );
    assert.equal((await report(crew)).moves, 1);
    console.log("Restart, handoff and throttle passed");
    await act(crew, "Record Twin Peaks at River Bend");
    await move(crew, "River Bend");
    await go(crew, "Freight");
    await act(crew, "Start unloading");
    await advance(crew, job(crew), 10);
    await act(crew, "Confirm delivery");
    await job(crew).waitFor({ state: "detached" });
  }
  const final = await freight(crew);
  assert.equal(final.receipts.length, loads);
  assert.deepEqual(
    final.orders.map((o) => o.id),
    orders.slice(loads).map((o) => o.id),
  );
  await go(crew, "Sessions");
  if (manifest) {
    const finances = crew.getByRole("region", { name: "Session finances" });
    await finances.getByText("42.50", { exact: true }).waitFor();
    await finances.getByLabel("Expense description").fill("Yard fuel");
    await finances.getByLabel("Amount in credits").fill("7.20");
    await button(finances, "Record expense").click();
    await finances.getByText("35.30", { exact: true }).waitFor();
    await finances.getByLabel("Expense description").fill("Duplicate charge");
    await finances.getByLabel("Amount in credits").fill("2.00");
    await button(finances, "Record expense").click();
    await finances.getByText("33.30", { exact: true }).waitFor();
    crew.once("dialog", (d) => d.accept());
    await button(finances.getByText(/Duplicate charge/).locator(".."), "Void").click();
    await finances.getByText("35.30", { exact: true }).waitFor();
  }
  crew.once("dialog", (d) => d.accept());
  await button(crew, "End session").click();
  await crew.getByText("Session summary", { exact: true }).waitFor();
  const summary = await report(crew);
  const after = await economy(crew);
  console.log(
    "Summary",
    summary.moves,
    "moves,",
    summary.deliveries,
    "deliveries,",
    summary.minutes,
    "simulated minutes",
  );
  console.log(
    "Economy",
    JSON.stringify(after.statements),
    after.stocks.map((s) => [s.industry, s.quantity]),
  );
  assert(summary.ended);
  if (manifest) {
    assert.equal(summary.railroad[0].profit, "35.30");
    assert.equal(summary.expenses[0].voidedBy, "casey");
    assert.equal(after.railroad.totals.profit, "35.30");
    assert.equal(await button(crew, "Record expense").count(), 0);
  } else {
    assert.deepEqual(summary.railroad, []);
  }
  assert.deepEqual(
    [
      summary.moves,
      summary.deliveries,
      summary.minutes,
      summary.equipment.length,
    ],
    [2, loads, 25, 2 + loads],
  );
  assert.deepEqual(
    summary.movements.map((m) => [m.origin, m.destination, m.actor]),
    [
      ["Pine Ridge", "River Bend", "casey"],
      ["West Yard", "Pine Ridge", "admin"],
    ],
  );
  const cars = orders.slice(0, loads).map(o =>
    "Hopper PRR " + roster.find(e => e.id === o.carId).roadNumber);
  assert(summary.receipts.every(r => r.actor === "casey"));
  assert.deepEqual(summary.receipts.map(r=>r.label).sort(), cars.map(c=>c+" · 70 tons Coal").sort());
  assert.deepEqual(summary.equipment.map((e) => e.label).sort(), [
    ...cars, "Locomotive PRR 81", "Locomotive PRR 82",
  ].sort());
  assert.deepEqual([...summary.crew].sort(), ["admin", "casey"]);
  assert.deepEqual(summary.jobs.map((j) => j.actor + " " + j.outcome).sort(),
    cars.flatMap(()=>["admin released","casey delivered"]).sort());
  for (const s of before.stocks) {
    const change =
      (s.direction === "produces" ? 1 : -1) * ((25 * s.rate) / 60 - 70 * loads);
    assert.equal(
      after.stocks.find((row) => row.industry === s.industry).quantity,
      s.quantity + change,
    );
  }
  assert.equal(
    Number(after.statements.find((s) => s.industry === "Summit Mine").margin),
    210 * loads,
  );
  assert.equal(
    Number(
      after.statements.find((s) => s.industry === "River Power").purchases,
    ),
    280 * loads,
  );
  // Reopen the closed report and check for duplicated receipts or charges.
  await dispatcher.context().close();
  await crew.context().close();
  await stop();
  await start();
  const review = await login("casey");
  await review.getByText("Session summary", { exact: true }).waitFor();
  assert.deepEqual(await report(review), summary);
  const saved = await economy(review);
  assert.deepEqual(saved.stocks, after.stocks);
  assert.deepEqual(saved.statements, after.statements);
  assert.deepEqual(saved.railroad, after.railroad);
  const board = await freight(review);
  assert.deepEqual(board.receipts, final.receipts);
  assert.equal(board.sessionId, 0);
  assert(!board.orders.some((o) => o.id === order.id));
  console.log(
    "Closed session, assignments, balances and receipts survived restart",
  );
  if (manifest) {
    await button(review, "Pin for comparison").click();
    await review.locator("input[name=sessionName]").fill("Shop shift");
    await button(review, "Start session").click();
    await review.getByLabel("Expense description").fill("Shop supplies");
    await review.getByLabel("Amount in credits").fill("1.25");
    await button(review, "Record expense").click();
    await review.getByText("-1.25", { exact: true }).waitFor();
    review.once("dialog", (d) => d.accept());
    await button(review, "End session").click();
    const comparison = review.getByRole("region", { name: "Session comparison" });
    const profit = comparison.getByRole("row", { name: /Operating profit/ });
    await profit.getByText("-36.55", { exact: true }).waitFor();
    assert.deepEqual(await profit.locator("td").allTextContents(), ["35.30", "-1.25", "-36.55"]);
    assert.equal(await comparison.evaluate(el => el.scrollWidth <= el.clientWidth), true);
    await button(review, "Pin this session instead").click();
    await button(review, "Review Pine Ridge coal extra").click();
    await profit.getByText("-36.55", { exact: true }).waitFor();
    await button(review, "Clear comparison").click();
    await comparison.waitFor({ state: "detached" });
  }
  assert.deepEqual(errors, []);
  console.log("Operating session passed");
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await browser?.close();
    await stop();
    if (created) run("dropdb", "--maintenance-db=postgres", db);
    rmSync(work, { recursive: true, force: true });
  });
