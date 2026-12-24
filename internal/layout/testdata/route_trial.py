# SPDX-License-Identifier: AGPL-3.0-only
"""Probe one isolated reservation in the optional sibling hub checkout."""
import json
import sys

sys.path.insert(0, sys.argv[1])
import bench

trial = bench.Trial()
for action in sys.argv[2:]:
    row = bench.step(trial, action)
    expected = "offline or wrong session" if action.startswith("report ") else None
    if row.get("rejected") != expected:
        raise RuntimeError(row)

competition = bench.step(trial, "request main")
if competition.get("rejected") != "reserved by siding":
    raise RuntimeError(competition)
before = trial.status()
if before["reserved"] != "siding" or before["requested"] != "reverse":
    raise RuntimeError(before)
before["allowed"] = "rejected" not in bench.step(trial, "start")
print(json.dumps(before))
