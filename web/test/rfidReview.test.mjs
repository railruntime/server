// SPDX-License-Identifier: AGPL-3.0-only
import test from "node:test";
import assert from "node:assert/strict";
import {
  comparePassage,
  membershipIndex,
  suggestConsist,
  suggestionText,
} from "../src/rfidReview.ts";

const engine = { equipmentId: "e", label: "PRR 81" };
const car = { equipmentId: "c", label: "PRR 301" };
const matches = { AA: engine, BB: car, CC: engine };

test("counts distinct equipment and unknown tags separately", () => {
  assert.deepEqual(
    comparePassage(["e", "x"], ["BB", "AA", "FF", "BB", "FF", "CC"], matches),
    { observed: ["e"], unobserved: ["x"], unexpected: [car], unknown: ["FF"] },
  );
});

test("an empty window leaves every member unobserved", () => {
  assert.deepEqual(comparePassage(["e", "c"], [], matches), {
    observed: [],
    unobserved: ["e", "c"],
    unexpected: [],
    unknown: [],
  });
});

test("uses stable IDs and consist order even with identical labels and reversed reads", () => {
  const sameLabel = { ...car, label: engine.label };
  assert.deepEqual(
    comparePassage(["e", "c"], ["BB", "AA"], { AA: engine, BB: sameLabel }),
    {
      observed: ["e", "c"],
      unobserved: [],
      unexpected: [],
      unknown: [],
    },
  );
});

test("changing the comparison leaves the original observations intact", () => {
  const reads = Object.freeze(["AA", "00"]);
  assert.deepEqual(comparePassage(["e"], reads, matches).observed, ["e"]);
  assert.deepEqual(comparePassage(["c"], reads, matches), {
    observed: [],
    unobserved: ["c"],
    unexpected: [engine],
    unknown: ["00"],
  });
});

const local = {
  id: "local",
  name: "Local",
  revision: 3,
  members: ["e", "x", "y"],
};
const transfer = {
  id: "transfer",
  name: "Transfer",
  revision: 1,
  members: ["c"],
};
const index = membershipIndex([transfer, local]);
const observations = {
  ...matches,
  DD: { equipmentId: "x", label: "PRR 82" },
  EE: { equipmentId: "free", label: "PRR 81" },
};

test("suggests the most distinct matched members despite repeats and partial coverage", () => {
  const result = suggestConsist(
    index,
    ["BB", "BB", "BB", "DD", "AA", "EE", "FF"],
    observations,
  );
  assert.deepEqual(result.suggested, { consist: local, count: 2 });
  assert.deepEqual(
    result.candidates.map((c) => c.count),
    [2, 1],
  );
  assert.equal(result.identified, 4);
  assert.equal(
    suggestionText(result),
    "Suggested · Local · 2 of 3 members observed",
  );
});

test("different tags for one item do not break a tie or inflate a tentative match", () => {
  for (const tags of [
    ["AA", "CC", "BB"],
    ["BB", "CC", "AA", "AA"],
  ]) {
    const result = suggestConsist(index, tags, observations);
    assert.equal(result.suggested, undefined);
    assert.equal(suggestionText(result), "Tied · Local, Transfer · 1 each");
  }
  const single = suggestConsist(index, ["CC", "AA", "FF"], observations);
  assert.equal(
    suggestionText(single),
    "Tentative · Local · 1 of 3 members observed",
  );
});

test("no selection for empty, unidentified or unassigned equipment, even with matching labels", () => {
  for (const reads of [[], ["FF"], ["EE", "FF"]]) {
    const result = suggestConsist(index, reads, observations);
    assert.equal(result.suggested, undefined);
    assert.deepEqual(result.candidates, []);
  }
});

test("suggestions use current revisions and saved identities, ignoring tags absent from the window", () => {
  const reads = Object.freeze(["AA", "DD"]);
  const next = { ...local, revision: 4, members: ["y"] };
  assert.equal(
    suggestConsist(index, reads, observations).suggested.consist.revision,
    3,
  );
  assert.equal(
    suggestConsist(membershipIndex([next, transfer]), reads, observations)
      .suggested,
    undefined,
  );
});
