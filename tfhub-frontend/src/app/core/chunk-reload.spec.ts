import { NavigationError } from '@angular/router';
import { reloadAfterDeployment } from './chunk-reload';

describe('reloadAfterDeployment', () => {
  const failure = (message: string) => new NavigationError(1, '/results', new TypeError(message));

  beforeEach(() => sessionStorage.clear());
  afterEach(() => vi.useRealTimers());

  it('reloads when a page file is missing, but not repeatedly', () => {
    vi.useFakeTimers();
    const open = vi.fn();
    const error = failure(
      'Failed to fetch dynamically imported module: http://localhost/chunk-ABC.js',
    );
    reloadAfterDeployment(error, open);
    reloadAfterDeployment(error, open);
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith('/results');

    vi.advanceTimersByTime(60_000);
    reloadAfterDeployment(error, open);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('leaves other navigation errors alone', () => {
    const open = vi.fn();
    reloadAfterDeployment(failure('Http failure response for /api/auth/session: 500'), open);
    expect(open).not.toHaveBeenCalled();
  });
});
