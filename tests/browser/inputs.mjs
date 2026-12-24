// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

export async function runInputs(page, { button, go }) {
  const consolePath = process.env.RAILRUNTIME_INPUT_CONSOLE;
  assert.ok(
    consolePath,
    "Set RAILRUNTIME_INPUT_CONSOLE to the throttle host console executable",
  );
  let record = "";
  await page.exposeFunction("queryHandheld", (line) => {
    const [reply, next] = execFileSync(consolePath, [], {
      input: record + "\n" + line,
      encoding: "utf8",
    }).split("\n");
    record = next;
    return reply + "\r\n";
  });
  await page.evaluate(() =>
    Object.defineProperty(navigator, "serial", {
      value: {
        async requestPort() {
          return {
            async open() {
              let stream;
              this.readable = new ReadableStream({
                start(controller) {
                  stream = controller;
                },
              });
              this.writable = new WritableStream({
                async write(data) {
                  const reply = await window.queryHandheld(
                    new TextDecoder().decode(data),
                  );
                  stream.enqueue(new TextEncoder().encode(reply));
                },
              });
            },
            async close() {
              if (this.readable.locked || this.writable.locked)
                throw Error("USB still locked");
            },
          };
        },
      },
    }),
  );
  await go(page, "Devices");
  const click = (label) => button(page, label).click();
  const read = async (revision) => {
    await click("Handheld inputs");
    await click("Read handheld");
    await page
      .getByText("Board 001122334455 · Revision " + revision)
      .waitFor({ timeout: 6000 });
  };
  await read(0);
  const field = (label) =>
    page.locator("label").filter({ hasText: label }).locator("input,select");
  await field("Direction").selectOption("1");
  await field("Per detent").fill("50");
  await field("Demand limit").fill("600");
  await field("Fast turn multiplier").selectOption("3");
  await field("Invert dial and menu scrolling").check();
  await field("Require a click at rest before reversing").check();
  await field("Left key").selectOption("8");
  await field("Right key").selectOption("-1");
  await field("Whistle lever").selectOption("7");
  await click("Save and verify");
  await page.getByText(/Saved and verified/).waitFor({ timeout: 6000 });
  assert.equal(record, "1 1 1 1 50 600 3 1 8 -1 7");
  await click("Simulators");
  await page.setViewportSize({ width: 390, height: 844 });
  await read(1);
  assert.equal(await field("Left key").inputValue(), "8");
  assert.equal(await field("Demand limit").inputValue(), "600");
  assert.ok(await button(page, "Save and verify").isDisabled());
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await click("Use standard settings");
  record = record.replace(/^1 1 /, "1 2 ");
  await click("Save and verify");
  await page.getByText(/revision changed/).waitFor({ timeout: 6000 });
  assert.ok(await button(page, "Save and verify").isDisabled());
  assert.ok(record.startsWith("1 2 "));
  console.log("Handheld inputs passed");
}
