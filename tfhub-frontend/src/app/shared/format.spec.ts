import { formatDate, formatDateTime, formatFileSize, formatMark, formatValue } from './format';

describe('formatting', () => {
  it('formats dates and times in Polish', () => {
    expect(formatDate('2026-01-02')).toBe('02.01.2026');
    expect(formatDateTime('2026-12-30T14:27:58Z')).toBe('30.12.2026, 15:27');
  });

  it('keeps two decimal places only for times', () => {
    expect(formatValue(7.4, 's')).toBe('7,40');
    expect(formatValue(0.182, 's')).toBe('0,182');
    expect(formatValue(5.4, 'm')).toBe('5,4');
    expect(formatValue(5)).toBe('5');
  });

  it('shows official marks with a decimal comma', () => {
    expect(formatMark('7.45')).toBe('7,45');
    expect(formatMark('1:52.33')).toBe('1:52,33');
    expect(formatMark('DNF')).toBe('DNF');
  });

  it.each([
    [0, '0 B'],
    [999, '999 B'],
    [1500, '1,5 KB'],
    [999_999, '1 MB'],
    [5_123_456, '5,1 MB'],
    [2_000_000_000, '2 GB'],
  ])('formats %i bytes', (bytes, expected) => expect(formatFileSize(bytes)).toBe(expected));
});
