// SPDX-License-Identifier: AGPL-3.0-only
import type { Consist } from "./layoutModel";

export type TagMatch = { equipmentId: string; label: string };

// Historical matches are the only source of observed identities. The current
// tag registry may have changed since the passage was recorded.
export function comparePassage(
  members: readonly string[],
  reads: readonly string[],
  matches: Readonly<Record<string, TagMatch>>,
) {
  const expected = new Set(members);
  const seen = new Set<string>();
  const unknown: string[] = [];
  const unexpected: TagMatch[] = [];
  for (const tag of new Set(reads)) {
    const match = matches[tag];
    if (!match) {
      unknown.push(tag);
      continue;
    }
    if (seen.has(match.equipmentId)) continue;
    seen.add(match.equipmentId);
    if (!expected.has(match.equipmentId)) unexpected.push(match);
  }
  return {
    observed: members.filter((id) => seen.has(id)),
    unobserved: members.filter((id) => !seen.has(id)),
    unexpected,
    unknown,
  };
}

// consist_member has a unique equipment ID. Build one lookup per layout snapshot.
export function membershipIndex(consists: readonly Consist[]) {
  const byMember = new Map<string, Consist>();
  for (const consist of consists)
    for (const member of consist.members) byMember.set(member, consist);
  return byMember;
}

export function suggestConsist(
  membership: ReadonlyMap<string, Consist>,
  reads: readonly string[],
  matches: Readonly<Record<string, TagMatch>>,
) {
  const seen = new Set<string>();
  const counts = new Map<Consist, number>();
  for (const tag of reads) {
    const id = matches[tag]?.equipmentId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const c = membership.get(id);
    if (c) counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const candidates = Array.from(counts, ([consist, count]) => ({
    consist,
    count,
  })).sort(
    (a, b) => b.count - a.count || a.consist.name.localeCompare(b.consist.name),
  );
  const [first, second] = candidates;
  const suggested = first && first.count !== second?.count ? first : undefined;
  return { suggested, candidates, identified: seen.size };
}

export type Suggestion = ReturnType<typeof suggestConsist>;

export function suggestionText({
  suggested,
  candidates,
  identified,
}: Suggestion) {
  if (!suggested) {
    if (!candidates.length)
      return identified
        ? "No current consist matches"
        : "No identified equipment";
    const tied = candidates.filter((c) => c.count === candidates[0].count);
    return (
      "Tied · " +
      tied.map((c) => c.consist.name).join(", ") +
      " · " +
      tied[0].count +
      " each"
    );
  }
  const { consist, count } = suggested;
  return (
    (count === 1 ? "Tentative" : "Suggested") +
    " · " +
    consist.name +
    " · " +
    count +
    " of " +
    consist.members.length +
    " members observed"
  );
}
