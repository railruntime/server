// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";

export async function runSteel(page, { button, go, read }) {
  const click = (name) => button(page, name).click();
  const board = () => read(page, "freight");
  const stock = async (industry, commodity) =>
    (await read(page, "economy")).stocks.find(
      (s) => s.industry === industry && s.commodity === commodity,
    );
  const forecast = page.getByRole("region", { name: "Production forecast" });
  async function advance() {
    await page.getByLabel("Simulated minutes", { exact: true }).fill("60");
    const response = page.waitForResponse(
      (r) =>
        r.url().includes("/api/economy/clock") &&
        r.request().method() === "POST",
    );
    await click("Advance");
    assert.equal((await response).status(), 200);
  }
  async function deliver(order, place) {
    await click("Open order #" + order.id);
    const job = page.locator("#order-" + order.id);
    const act = (name) => button(job, name).click();
    await act("Start loading");
    await act("Confirm loaded");
    await act("Record loaded car at " + place);
    await page
      .locator('select[name="destination"]')
      .selectOption(order.dropoff);
    await click("Record move");
    await page.getByText(new RegExp("recorded at " + place + "\\.")).waitFor();
    await go(page, "Freight");
    await act("Start unloading");
    await act("Confirm delivery");
    await job.waitFor({ state: "detached" });
    await go(page, "Economy");
  }
  await go(page, "Freight");
  await click("Generate orders");
  await page.locator(".job").first().waitFor();
  const inputs = (await board()).orders;
  assert.equal(inputs.length, 2);
  await go(page, "Economy");
  const advice = page.getByRole("region", { name: "Dispatch suggestions" });
  await advice.getByText("Booked loads · 2").waitFor();
  await advice.getByText("River Steel stopped · needs Coal").first().waitFor();
  await advice.getByText("River Steel stopped · needs Ore").first().waitFor();
  const performance = page.getByRole("region", { name: "Industry performance" });
  const filter = performance.getByRole("combobox");
  await filter.selectOption("constraints");
  await button(performance, "Follow River Steel").click();
  await forecast.getByText("On hand · 0 min").waitFor();
  await forecast.getByText("With booked inputs · 60 min").waitFor();
  await deliver(inputs[0], "River Bend");
  await advance();
  assert.equal((await stock("River Steel", "Steel")).quantity, 0);
  assert.equal((await board()).orders.length, 1);
  await deliver(inputs[1], "River Bend");
  await forecast.getByText("On hand · 60 min").waitFor();
  await advance();
  await page
    .locator(".chainOrder")
    .getByText(/24 tons/)
    .waitFor();
  await filter.selectOption("runtime");
  await performance.getByText("50.0% · 60 / 120 min").waitFor();
  await performance.getByText("0.0% · 0 / 120 min").waitFor();
  const [steel] = (await board()).orders;
  assert.equal(steel.cargo, "24 tons Steel");
  assert.equal((await stock("River Steel", "Ore")).quantity, 0);
  assert.equal((await stock("River Steel", "Coal")).quantity, 0);
  assert.equal((await stock("River Steel", "Steel")).available, 0);
  assert.equal((await stock("Valley Works", "Steel")).quantity, 0);
  await deliver(steel, "West Yard");
  await button(page, "Valley Works").click();
  await forecast.getByText("12 crates Parts").waitFor();
  await advance();
  await page
    .locator(".chainOrder")
    .getByText(/12 crates/)
    .waitFor();
  const [parts] = (await board()).orders;
  assert.equal(parts.cargo, "12 crates Parts");
  await deliver(parts, "Pine Ridge");
  assert.equal((await stock("Summit Warehouse", "Parts")).quantity, 12);
  assert.equal((await stock("Valley Works", "Steel")).quantity, 0);
  assert.equal((await board()).receipts.length, 4);
  assert.equal((await board()).orders.length, 0);
  console.log(
    "Coal and ore, steel, parts and four confirmed deliveries passed",
  );
}
