/** Small display helpers. */

export function formatTime(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDay(t: number, now = Date.now()): string {
  const d = new Date(t);
  const today = new Date(now);
  const yesterday = new Date(now - 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(d, today)) return 'Today';
  if (same(d, yesterday)) return 'Yesterday';
  return d.toLocaleDateString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatWhen(t: number, now = Date.now()): string {
  const day = formatDay(t, now);
  return `${day === 'Today' ? 'today' : day === 'Yesterday' ? 'yesterday' : day} at ${formatTime(t)}`;
}
