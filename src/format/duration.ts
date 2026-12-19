/**
 * Duration grammar from the game contract (docs/INK_FORMAT.md §2.2):
 * `^(\d+)(ms|s|m|h)$`, zero allowed, no decimals, spaces or compound values.
 */

export type DurationUnit = 'ms' | 's' | 'm' | 'h';

export interface Duration {
  value: number;
  unit: DurationUnit;
  /** Total length in milliseconds. */
  ms: number;
}

export const DURATION_RE = /^(\d+)(ms|s|m|h)$/;

const UNIT_MS: Record<DurationUnit, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

export function parseDuration(text: string): Duration | undefined {
  const m = DURATION_RE.exec(text);
  if (!m) return undefined;
  const value = Number(m[1]);
  const unit = m[2] as DurationUnit;
  if (!Number.isSafeInteger(value)) return undefined;
  return { value, unit, ms: value * UNIT_MS[unit] };
}

export function isDuration(text: string): boolean {
  return parseDuration(text) !== undefined;
}

/** How a duration is shown in the UI: `30s`, `10m`, `1h`, `500ms`. */
export function formatDuration(d: Duration): string {
  return `${d.value}${d.unit}`;
}
