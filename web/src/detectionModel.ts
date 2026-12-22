// Notifications can start a GET while a write is still in flight.
// Versions restart at zero when the plan revision changes.
export function latestDetection<
  T extends { revision: number; version: number },
>(current: T | undefined, incoming: T): T {
  if (
    current &&
    (current.revision > incoming.revision ||
      (current.revision === incoming.revision &&
        current.version > incoming.version))
  ) {
    return current;
  }
  return incoming;
}
