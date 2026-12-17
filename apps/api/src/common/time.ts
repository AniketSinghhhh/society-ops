const TZ = 'Asia/Kolkata';

/** "5:30 pm, 18 Dec" in IST. */
export function fmtIst(d: Date): string {
  const time = d.toLocaleTimeString('en-IN', {
    timeZone: TZ,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const day = d.toLocaleDateString('en-IN', {
    timeZone: TZ,
    day: 'numeric',
    month: 'short',
  });
  return `${time}, ${day}`;
}

/** Hour of day (0-23) in IST. */
export function istHour(d: Date): number {
  return (
    Number(
      d.toLocaleString('en-US', {
        timeZone: TZ,
        hour: 'numeric',
        hour12: false,
      }),
    ) % 24
  );
}

/** The given IST wall-clock hour on the day `offsetDays` after `from`. */
export function istAt(
  from: Date,
  offsetDays: number,
  hour: number,
  minute = 0,
): Date {
  const IST_OFFSET_MIN = 330;
  const ist = new Date(from.getTime() + IST_OFFSET_MIN * 60_000);
  const y = ist.getUTCFullYear(),
    m = ist.getUTCMonth(),
    d = ist.getUTCDate() + offsetDays;
  return new Date(Date.UTC(y, m, d, hour, minute) - IST_OFFSET_MIN * 60_000);
}
