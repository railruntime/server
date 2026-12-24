// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict";

export async function runLocal(page, { button, go, read, login, restart }) {
  const click = (name) => button(page, name).click();
  async function open() {
    await go(page, "Workspace");
    await page.getByLabel("View train").selectOption({ label: "Twin Peaks" });
    await page
      .locator("summary")
      .filter({ hasText: "Local switch list" })
      .click();
  }
  await go(page, "Track layout");
  await click("Locations");
  for (const [place, label, spot] of [
    ["Pine Ridge", "Loading spots", "Tipple"],
    ["River Bend", "Unloading spots", "Pit"],
  ]) {
    await click("Edit " + place);
    await page.getByLabel(label, { exact: true }).fill(spot);
    if (place === "River Bend")
      await page.getByLabel("Car limit", { exact: true }).fill("1");
    await click("Save location");
    await button(page, "Add location").waitFor();
  }
  await go(page, "Freight");
  await click("Generate orders");
  await page.getByText(/No new assignments/).waitFor();
  assert.equal((await read(page, "freight")).orders.length, 0);
  await page
    .getByText("River Bend · 1 recorded, 1 including orders, limit 1")
    .waitFor();
  async function limit(n) {
    await go(page, "Track layout");
    await click("Locations");
    await click("Edit River Bend");
    await page.getByLabel("Car limit", { exact: true }).fill(String(n));
    await click("Save location");
    await button(page, "Add location").waitFor();
    await go(page, "Freight");
  }
  await limit(2);
  await click("Generate orders");
  await page.locator(".job").first().waitFor();
  const { orders } = await read(page, "freight");
  assert.equal(orders.length, 1);
  const order = orders[0];
  await limit(1);
  await page
    .getByText("River Bend · 1 recorded, 2 including orders, limit 1")
    .waitFor();
  await open();
  const plan = page.getByRole("list", { name: "Planned switching" });
  await page.getByLabel("Planned order").selectOption(String(order.id));
  await click("Add to switch list");
  await plan.getByText("3. River Bend").waitFor();
  await page.getByLabel("Plan work").selectOption("empty");
  await page
    .getByRole("combobox", { name: "Empty car", exact: true })
    .selectOption({ label: "Hopper PRR 303 · River Bend" });
  await page
    .getByLabel("Planned destination")
    .selectOption({ label: "West Yard" });
  await click("Add to switch list");
  await plan.getByText("5. West Yard").waitFor();
  await plan
    .getByText("2 cars on arrival · limit 1 · Over capacity")
    .first()
    .waitFor();
  await click("Move step 4 earlier");
  await plan.locator("li").nth(2).filter({ hasText: "303" }).waitFor();
  await click("Move step 3 later");
  await plan.locator("li").nth(3).filter({ hasText: "303" }).waitFor();
  assert.equal((await read(page, "layout")).consists[0].members.length, 2);
  await click("Record arrival at Pine Ridge");
  await click("Confirm pickup");
  await plan.getByText("1. Pine Ridge").waitFor();
  await button(page, "Work order #" + order.id).waitFor();
  const before = (await read(page, "freight")).locals[0];
  const plannedCar = before.tasks.find(t => t.kind === "pickup").carId;
  async function relocate(name) {
    const crew = await login("casey");
    const layout = await read(crew, "layout");
    const {revision} = layout.positions.find(p => p.equipmentId === plannedCar);
    const destination = layout.locations.find(l => l.name === name).id;
    const origin = new URL(crew.url()).origin;
    const response = await crew.request.post(origin + "/api/movements", {
      headers: {Origin: origin},
      data: {equipmentId:plannedCar, destination, revision, note:"Crew verified empty"},
    });
    assert.equal(response.status(), 201);
    await crew.context().close();
  }
  await relocate("West Yard");
  const warning = /303 is recorded at West Yard/;
  await plan.getByText(warning).waitFor();
  page = await restart();
  await open();
  await page.getByText(warning).waitFor();
  assert.deepEqual((await read(page, "freight")).locals[0], before);
  await relocate("River Bend");
  await page.getByText(warning).waitFor({state:"detached"});
  await page.getByText("2 cars on arrival · limit 1 · Over capacity").first().waitFor();
  await click("Work order #" + order.id);
  assert(await button(page, "Start loading").isDisabled());
  await page
    .getByRole("combobox", { name: "Loading spot", exact: true })
    .selectOption("Tipple");
  await click("Start loading");
  await click("Advance 15 min");
  await click("Confirm loaded");
  await click("Verify load");
  await click("Record arrival at River Bend");
  await page
    .getByRole("combobox", { name: "Unloading spot", exact: true })
    .selectOption("Pit");
  await click("Start unloading");
  await click("Advance 10 min");
  await click("Confirm delivery");
  await click("Verify delivery");
  await click("Confirm pickup");
  await click("Record arrival at West Yard");
  await click("Confirm empty setout");
  await page.getByText("Local switch list · Plan stops").waitFor();
  const board = await read(page, "freight");
  assert.equal(board.receipts.length, 1);
  assert.equal(board.locals[0].tasks.length, 0);
  const layout = await read(page, "layout");
  const empty = (await read(page, "roster")).equipment.find(
    (e) => e.roadNumber === "303",
  );
  const yard = layout.locations.find((l) => l.name === "West Yard");
  assert.equal(
    layout.positions.find((p) => p.equipmentId === empty.id).locationId,
    yard.id,
  );
  assert(!layout.consists[0].members.includes(empty.id));
  assert(layout.consists[0].members.includes(order.carId));
  console.log(
    "Local pickup, ordered work, restart, delivery and empty setout passed",
  );
}

export async function runEmpties(page, { button, go, read, restart }) {
  const click = (name) => button(page, name).click();
  await click("Generate orders");
  const queue = page.getByRole("region", { name: "Empty car requests" });
  await queue.getByText("Empty car requests · 2").waitFor();
  const [order] = (await read(page, "freight")).orders;
  await click("Open request #" + order.id);
  const train = (await read(page, "layout")).consists[0];
  await page.getByLabel("Consist for pickup").selectOption(train.id);
  const expand = () =>
    page.locator("summary").filter({ hasText: "Local switch list" }).click();
  await expand();
  await click("Supply empty for #" + order.id);
  await click("Confirm pickup");
  await button(page, "Record arrival at Pine Ridge").waitFor();
  page = await restart();
  await go(page, "Workspace");
  await page
    .getByRole("combobox", { name: "Freight order", exact: true })
    .selectOption(String(order.id));
  await expand();
  await click("Record arrival at Pine Ridge");
  await click("Confirm empty setout");
  await page.getByText(/Switching step confirmed/).waitFor();
  await go(page, "Freight");
  await page.getByText("Empty car requests · 1").waitFor();
  const board = await read(page, "freight");
  assert.equal(board.orders.length, 2);
  assert.equal(board.orders[0].emptyFrom, undefined);
  assert.equal(board.orders[0].stage, "assigned");
  assert.equal(board.receipts.length, 0);
  assert.equal(board.locals[0].tasks.length, 0);
  assert(
    !(await read(page, "layout")).consists[0].members.includes(order.carId),
  );
  await button(page.locator("#order-" + order.id), "Start loading").click();
  await page
    .locator("#order-" + order.id)
    .getByText(/· loading/)
    .waitFor();
  console.log("Empty request, switching, restart and supplier handoff passed");
}
