// SPDX-License-Identifier: AGPL-3.0-only
export type Curve = {
  curve: number[];
  minimum: number;
  forward: number;
  reverse: number;
};
export type MatchUnit = {
  id: string;
  revision: number;
  maximum: number;
  calibration: Curve;
};
export const linear: Curve = {
  curve: [25, 50, 75, 100],
  minimum: 0,
  forward: 0,
  reverse: 0,
};
export type Mount = { trim: number; reversed: boolean };
export const straight: Mount = { trim: 0, reversed: false };

// Same tenths of a percent, trim order and rounding as the C++ bench.
export function groupLimit(unit: Pick<MatchUnit, "maximum">, mount: Mount) {
  return Math.min(
    1000,
    Math.floor((unit.maximum * 1000 + 49) / (100 + mount.trim)),
  );
}
export function project(unit: MatchUnit, mount: Mount, command: number) {
  const magnitude = Math.min(
    unit.maximum * 10,
    Math.floor((Math.abs(command) * (100 + mount.trim) + 50) / 100),
  );
  if (!magnitude) return 0;
  const reverse = command < 0 !== mount.reversed;
  const profile = unit.calibration;
  const i = Math.floor((magnitude - 1) / 250);
  const t = magnitude - 250 * i;
  const weighted =
    (i ? profile.curve[i - 1] : 0) * (250 - t) + profile.curve[i] * t;
  const gain = 100 + (reverse ? profile.reverse : profile.forward);
  const speed = Math.max(
    1,
    profile.minimum * 10,
    Math.floor((weighted * gain + 1250) / 2500),
  );
  return (reverse ? -1 : 1) * Math.min(unit.maximum * 10, speed);
}
