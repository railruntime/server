// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import { freightAdvice } from "../src/freightAdvice.ts";

const mill = {
  industryId: "mill",
  commodityId: "ore",
  direction: "consumes",
  enabled: true,
  industry: "Mill",
  commodity: "Ore",
  needed: 0,
  quantity: 20,
  rate: 10,
};
const mine = {
  ...mill,
  industryId: "mine",
  industry: "Mine",
  direction: "produces",
};
const load = {
  customerId: "mill",
  supplierId: "mine",
  commodityId: "ore",
  stage: "assigned",
  remaining: 0,
  orderId: 1,
};

test("overdue, due, stockout and routine loads rank by urgency with stable ties", () => {
  const stocks = [mine, mill, { ...mill, industryId: "low", quantity: 5 }];
  const shipments = [
    load,
    { ...load, orderId: 2, dueIn: 0, stage: "transit", remaining: 5 },
    { ...load, orderId: 3, dueIn: -2 },
    { ...load, orderId: 4, dueIn: 0 },
    { ...load, orderId: 5, customerId: "low", dueIn: 50 },
    { ...load, orderId: 6, dueIn: 0 },
  ];
  const { booked } = freightAdvice({ stocks, shipments });
  assert.deepEqual(
    booked.map((r) => r.load.orderId),
    [3, 4, 6, 2, 5, 1],
  );
  assert.equal(booked[4].minutes, 30);
  assert.equal(booked[4].reasons.length, 2);
  assert.equal(shipments[0].orderId, 1);
});

test("one order can help both plants until supplier stock is debited", () => {
  const stocks = [
    { ...mine, linked: true, flowMinutes: 0 },
    { ...mill, linked: true, flowMinutes: 12 },
  ];
  const { booked } = freightAdvice({
    stocks,
    shipments: [load, { ...load, orderId: 2, stage: "loaded" }],
  });
  assert.deepEqual(
    booked.map((r) => r.minutes),
    [0, 12],
  );
  assert.equal(booked[0].reasons.length, 2);
  assert.equal(booked[1].reasons.length, 1);
});

test("only first constraints of enabled recipes influence priorities", () => {
  const ore = { ...mill, linked: true, flowMinutes: 5 };
  const coal = { ...ore, commodityId: "coal", flowMinutes: 0 };
  for (const enabled of [true, false]) {
    const { booked } = freightAdvice({
      stocks: [mine, ore, { ...coal, enabled }],
      shipments: [load],
    });
    assert.equal(booked[0].minutes, Infinity);
  }
  const { booked } = freightAdvice({
    stocks: [mine, { ...ore, flowMinutes: 0 }, { ...coal, enabled: false }],
    shipments: [load],
  });
  assert.equal(booked[0].minutes, Infinity);
});

test("only unreserved enabled demand appears, even when an order covers part", () => {
  const stocks = [
    mine,
    { ...mill, needed: 12, contract: { dueIn: 7 } },
    { ...mill, industryId: "off", enabled: false, needed: 20 },
    { ...mill, industryId: "covered" },
  ];
  const { booked, demand } = freightAdvice({ stocks, shipments: [load] });
  assert.equal(booked.length, 1);
  assert.equal(demand.length, 1);
  assert.equal(demand[0].minutes, 7);
  assert.equal(demand[0].customer.needed, 12);
});
