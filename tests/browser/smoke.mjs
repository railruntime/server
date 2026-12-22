import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const origin = "http://127.0.0.1:19329";
const password = process.env.RAILRUNTIME_PASSWORD;
assert.match(password, /^[0-9a-f]{48}$/);
const browser = await chromium.launch({
  executablePath: process.env.CHROME_BIN || "/usr/bin/google-chrome",
  chromiumSandbox: !process.env.CI,
});
const errors = [];
const click = (page, name) =>
  page.getByRole("button", { name, exact: true }).click();
const visit = (page, name) =>
  page.getByRole("link", { name, exact: true }).click();
async function login() {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 960 },
  });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    errors.push(url.origin);
    return route.abort();
  });
  await page.goto(origin);
  await page.fill("input[type=password]", password);
  await click(page, "Sign in");
  await page.locator(".overview").waitFor();
  await page.getByText("Twin Peaks", { exact: true }).first().waitFor();
  return page;
}
try {
  const cab = await login();
  const state = await cab.evaluate(async () =>
    (await fetch("/api/layout/detection")).json(),
  );
  assert.equal(state.blocks.length, 4);
  assert.equal(state.trains?.length ?? 0, 0);
  for (const block of state.blocks) {
    for (const reading of Object.values(block.sections))
      assert.equal(reading, "unknown");
  }
  await visit(cab, "Track layout");
  await click(cab, "Blocks");
  if (process.argv[2] === "drive") {
    for (const block of state.blocks) {
      for (const section of Object.keys(block.sections)) {
        const reading = cab.getByLabel(
          block.name + " / " + section + " simulated reading",
        );
        await reading.selectOption("clear");
        await cab.waitForFunction(
          async ([name, section]) => {
            const data = await (await fetch("/api/layout/detection")).json();
            return (
              data.blocks.find((b) => b.name === name).sections[section] ===
              "clear"
            );
          },
          [block.name, section],
        );
      }
    }
    const desk = await login();
    await visit(desk, "Dispatcher");
    await visit(cab, "Throttle");
    await cab
      .getByLabel("Locomotive or consist")
      .selectOption({ label: "Locomotive PRR 77" });
    await click(cab, "Take control");
    await cab.getByLabel("Simulated route").selectOption("North main");
    await cab.getByLabel("100% (in/s)").fill("12");
    await click(cab, "Align and lock");
    await click(cab, "Place on track");
    await desk.getByRole("group", { name: "Train on North main" }).waitFor();
    await desk.getByLabel("Simulated route").selectOption("Mine spur");
    await desk.getByText("Conflicts with locked route North main.").waitFor();
    await cab.locator(".cabPanel input[type=range]:enabled").waitFor();
    await cab.getByRole("slider").first().press("End");
    await click(cab, "Apply 90%");
    await desk.waitForFunction(
      () =>
        Number(
          document
            .querySelector('[aria-label="Cab train on North main"]')
            ?.getAttribute("stroke-dashoffset"),
        ) < -5,
    );
    await click(cab, "Emergency stop");
    await desk.getByText(/Stopped · 12 in/).waitFor();
  } else {
    await cab.setViewportSize({ width: 375, height: 800 });
    await click(cab, "Menu");
    await visit(cab, "Roster");
    await cab.getByText("PRR 301", { exact: true }).first().waitFor();
    assert.ok(
      await cab.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
