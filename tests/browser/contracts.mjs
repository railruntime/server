// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";

export async function runContracts(page, { button, go, read, advance }) {
  const click = (name) => button(page, name).click();
  await go(page, "Economy");
  const plant = page.locator(".stock").filter({ hasText: "River Power" });
  await button(plant, "Edit inventory").click();
  await plant.getByLabel("Recurring customer contract").check();
  await plant.getByLabel("Quantity per cycle").fill("70");
  await plant.getByLabel("Cycle minutes").fill("15");
  await plant.getByLabel("Late discount").fill("25");
  await button(plant, "Save inventory").click();
  await plant.getByText("Contract · 70 tons every 15 min").waitFor();
  const performance = page.getByRole("region", { name: "Industry performance" });
  await performance.getByRole("combobox").selectOption("demand");
  await performance.getByText("Coal · 70 tons unbooked").waitFor();
  const advice = page.getByRole("region", { name: "Dispatch suggestions" });
  await advice.getByText("Still to book · 1").waitFor();
  await button(advice, "Check suppliers").click();
  assert.equal((await read(page, "freight")).orders.length, 0);
  await go(page, "Freight");
  await click("Generate orders");
  const job = page.locator(".job").filter({ hasText: "River Power" });
  await job.getByText("Due in 15 min · 25% late discount").waitFor();
  const [booked] = (await read(page, "freight")).orders;
  await go(page, "Economy");
  await advice.getByText("Contract due in 15 min").waitFor();
  assert.equal(await button(advice, "Check suppliers").count(), 0);
  await button(advice, "Review order #" + booked.id).click();
  await page.locator("#order-" + booked.id + ":focus").waitFor();
  assert.deepEqual((await read(page, "freight")).orders, [booked]);
  await click("Start loading");
  await advance(page, job, 15);
  await job.getByText("Due now · 25% late discount").waitFor();
  await click("Confirm loaded");
  await click("Record loaded car at River Bend");
  await page
    .locator('select[name="destination"]')
    .selectOption((await read(page, "freight")).orders[0].dropoff);
  await click("Record move");
  await page.getByText(/recorded at River Bend\./).waitFor();
  await go(page, "Freight");
  await click("Start unloading");
  await advance(page, job, 10);
  await job.getByText("10 min overdue · 25% late discount").waitFor();
  await click("Confirm delivery");
  await page.getByText("10 min late · 70.00 credits off").waitFor();
  const state = await read(page, "economy");
  assert.equal(
    state.statements.find((r) => r.industry === "Summit Mine").sales,
    "210.00",
  );
  await click("Generate orders");
  await job.getByText("Due in 15 min · 25% late discount").waitFor();
  await go(page, "Economy");
  await performance.getByRole("combobox").selectOption("late");
  await performance.getByText("1 of 1 late").waitFor();
  await performance.getByText("Longest delay · 10 min").waitFor();
  assert.equal(await button(performance, "Follow Summit Mine").count(), 0);
  console.log("Recurring order, deadline, late discount and renewal passed");
}
