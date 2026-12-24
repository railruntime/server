// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

// Only the first Python process goes through this test listener. Hold its
// first ack, then break the socket after the server sends the second throw.
async function faultyLink(origin) {
  const faults = { delayed: false, dropped: false };
  const link = createServer(async (req, res) => {
    try {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/api/hub-peer");
      let body = "";
      for await (const chunk of req) body += chunk;
      if (!faults.delayed && JSON.parse(body).samples.some((s) => s.ack)) {
        faults.delayed = true;
        await delay(650);
      }
      const upstream = await fetch(origin + req.url, {
        method: "POST",
        headers: {
          authorization: req.headers.authorization,
          "content-type": "application/json",
        },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(2000),
      });
      const reply = await upstream.json();
      if (reply.channels?.some((c) => c.request && c.position === "normal")) {
        faults.dropped = true;
        res.destroy();
        return;
      }
      res.writeHead(upstream.status, { "content-type": "application/json" });
      res.end(JSON.stringify(reply));
    } catch (err) {
      faults.error = err;
      res.destroy();
    }
  });
  link.listen(0, "127.0.0.1");
  await once(link, "listening");
  return { link, faults };
}

export async function rehearsePeer(
  page,
  origin,
  code,
  id,
  { read, go, button },
) {
  const snapshot = () => read(page, "layout/detection");
  const manage = async (action, fields = {}) => {
    const { revision, version } = await snapshot();
    const response = await page.request.put(origin + "/api/layout/hub", {
      headers: { Origin: origin },
      data: { revision, version, action, ...fields },
    });
    assert.equal(response.status(), 200, action);
    return response.json();
  };
  const children = [];
  function start(secret, commands = "", port = new URL(origin).port) {
    const peer = spawn(
      "python3",
      ["-B", "../hub/peer.py", "--port", String(port), "--delay", "2"],
      {
        stdio: ["pipe", "inherit", "inherit"],
        env: { PATH: process.env.PATH },
      },
    );
    children.push(peer);
    peer.stdin.write(secret + "\n" + commands);
    return peer;
  }
  const { link, faults } = await faultyLink(origin);
  try {
    const created = await manage("create", { name: "East tower" });
    const east = { id: created.hubs.find((h) => h.name === "East tower").id };
    await manage("bind", {
      ...east,
      channel: 1,
      target: { block: "North", section: "East" },
    });
    await manage("disconnect", east);
    const second = start(
      (await manage("pair", east)).pairingCode,
      "1 occupied\n",
    );
    const first = start(code, "2 clear\n", link.address().port);
    await go(page, "Dispatcher");
    await page.getByLabel("Simulated turnout").selectOption("Summit east");
    const points = page.locator(".pointReadout");
    await points.getByText("Reported normal").waitFor();
    await page.getByLabel("Simulated block coverage").selectOption("North");
    const reading = (name, value) =>
      page
        .locator(
          'select[aria-label="North / ' +
            name +
            ' simulated reading"]:has(option:checked[value="' +
            value +
            '"])',
        )
        .waitFor();
    await reading("East", "occupied");
    await reading("Curve", "clear");
    assert.ok(
      await page.getByLabel("North / Curve simulated reading").isDisabled(),
    );
    await button(page, "Reverse").click();
    for (const text of [
      "Awaiting acknowledgement",
      "Acknowledged · awaiting points",
    ]) {
      await points
        .filter({ hasText: text })
        .getByText("Reported unknown")
        .waitFor();
    }
    await points.getByText("Reported reverse").waitFor();
    assert.ok(faults.delayed);
    first.stdin.write("2 occupied\n");
    await reading("Curve", "occupied");

    const [exit] = await Promise.all([
      once(first, "exit", { signal: AbortSignal.timeout(10000) }),
      button(page, "Normal").click(),
    ]);
    assert.deepEqual(exit, [1, null]);
    assert.ok(faults.dropped);
    await points.getByText("Reported unknown").waitFor();
    second.stdin.write("1 clear\n");
    await reading("East", "clear");
    await page.getByText("Mine tower · CH 1 · timeout").waitFor();
    await reading("Curve", "unknown");
    await points.getByText("Reported unknown").waitFor();
    second.stdin.write("1 occupied\n");
    await reading("East", "occupied");

    const replacement = start((await manage("pair", { id })).pairingCode);
    await points.getByText("Reported normal").waitFor();
    await reading("Curve", "unknown");
    const state = await snapshot();
    assert.ok(state.hubs.every((h) => h.status === "external"));
    assert.equal(state.hubs.find((h) => h.id === id).session, 2);
    assert.equal(state.feedback["Summit east"].requested, undefined);
    replacement.stdin.write("2 clear\n");
    await reading("Curve", "clear");
    await reading("East", "occupied");
    replacement.kill();
    await page.getByText("Mine tower · CH 1 · timeout").waitFor();
    await reading("Curve", "unknown");
    second.kill();
    await manage("disconnect", east);
    await manage("unbind", { ...east, channel: 1 });
    await manage("remove", east);
    await go(page, "Devices");
    await button(page, "Layout hubs").click();
    console.log(
      "Delayed ack, dropped reply, isolated timeout and fresh hub restart passed",
    );
  } finally {
    for (const peer of children) {
      if (peer.exitCode === null && !peer.killed) peer.kill();
    }
    link.close();
    link.closeAllConnections();
    if (faults.error) throw faults.error;
  }
}
