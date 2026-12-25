// SPDX-License-Identifier: AGPL-3.0-only
// Driven by scripts/test-handoff --virtual. Only temporary local test data.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const [origin, file] = process.argv.slice(2);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
  chromiumSandbox: !process.env.CI,
});
try {
  const p = await browser.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(5000);
  const button = (name) => p.getByRole("button", { name, exact: true }).click();
  if (file) {
    const login = await p.request.post(origin + "/api/session", {
      data: { username: "admin", password: process.env.LAB_PASSWORD },
      headers: { Origin: origin },
    });
    assert.equal(login.status(), 200);
    await p.goto(origin + "/#/devices");
    await button("Handheld");
    for (const number of ["101", "202"])
      await p.getByRole("checkbox", { name: new RegExp(number) }).check();
    const download = p.waitForEvent("download");
    await button("Download linked-handheld.json");
    await (await download).saveAs(file);
  } else {
    await p.goto(origin);
    await p.setViewportSize({ width: 390, height: 844 });
    await button("Offer to handheld");
    await button("Take control");
    await p.locator("#state").filter({ hasText: "HANDHELD" }).waitFor();
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await button("Turn right");
    await p.getByText("2.5%", { exact: true }).waitFor();
    assert.ok(await p.locator("#units").isDisabled());
    await button("Press dial");
    await p.getByText("0%", { exact: true }).waitFor();
    await button("Offer to browser");
    await p.locator("#state").filter({ hasText: "WEB OFFER" }).waitFor();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
