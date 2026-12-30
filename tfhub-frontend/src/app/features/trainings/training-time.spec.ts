import { formatResult, parseTimeSeconds } from './training-time';

describe('training time', () => {
  it('parses every hundredth and thousandth without floating-point leftovers', () => {
    for (let units = 0; units < 40_000; units++) {
      const seconds = units / 1000;
      expect(parseTimeSeconds(formatResult(seconds, 3), 3)).toBe(seconds);
      if (units % 10 === 0) expect(parseTimeSeconds(formatResult(seconds))).toBe(seconds);
    }
  });

  it('parses minutes and short fractions', () => {
    expect(parseTimeSeconds('4,56')).toBe(4.56);
    expect(parseTimeSeconds('1:02,5')).toBe(62.5);
    expect(parseTimeSeconds('1:02')).toBe(62);
    expect(parseTimeSeconds('5')).toBe(5);
  });
});
