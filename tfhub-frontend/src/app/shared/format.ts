/** Formats an ISO date (2026-12-30) as 30.12.2026. */
export function formatDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}.${month}.${year}`;
}

/** A date that is still being typed is not a filter yet. */
export function completeDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
}

/** Formats a timestamp as 30.12.2026, 15:27 in Polish time. */
export function formatDateTime(timestamp: string): string {
  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Warsaw',
  }).format(new Date(timestamp));
}

/** Uses a decimal comma; times in seconds always have at least two decimal places. */
export function formatValue(value: number, unit?: string): string {
  return new Intl.NumberFormat('pl-PL', {
    minimumFractionDigits: unit === 's' ? 2 : 0,
    maximumFractionDigits: 3,
  }).format(value);
}

/** Shows an official mark such as 1:52.33 with a decimal comma. The stored mark does not change. */
export function formatMark(mark: string): string {
  return mark.replace(/(\d)\.(\d)/g, '$1,$2');
}

export function formatFileSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let size = bytes;
  let unit = 0;
  while (size >= 999.95 && unit < units.length - 1) {
    size /= 1000;
    unit++;
  }
  return `${new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 }).format(size)} ${units[unit]}`;
}
