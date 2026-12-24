// SPDX-License-Identifier: AGPL-3.0-only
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
