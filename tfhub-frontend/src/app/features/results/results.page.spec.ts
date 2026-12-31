import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, Subject, map, of, tap, throwError } from 'rxjs';
import { signal } from '@angular/core';
import { UserRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { TrainingGroupsApiService } from '../training-groups/training-groups-api.service';
import { AthleteResponse } from '../athletes/athlete.model';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TestResponse } from '../tests/test.model';
import { TestsApiService } from '../tests/tests-api.service';
import {
  CreateMultipleResultsResponse,
  ResultFilters,
  ResultPage,
  ResultResponse,
} from './result.model';
import { ResultsApiService } from './results-api.service';
import { ResultsPage } from './results.page';
import { ListStateService } from '../../shared/list-state.service';

const athletes: AthleteResponse[] = [
  {
    id: 1,
    firstName: 'Jan',
    lastName: 'Kowalski',
    birthYear: 2010,
    gender: 'MALE',
    active: true,
    canTrain: true,
  },
  {
    id: 2,
    firstName: 'Anna',
    lastName: 'Nowak',
    birthYear: 2011,
    gender: 'FEMALE',
    active: false,
    canTrain: true,
  },
  {
    id: 3,
    firstName: 'Piotr',
    lastName: 'Zieliński',
    birthYear: 2009,
    gender: 'MALE',
    active: true,
    canTrain: true,
  },
];

const tests: TestResponse[] = [
  {
    id: 10,
    name: 'Bieg na 40 m',
    unit: 's',
    category: 'TIME',
    higherIsBetter: false,
    active: true,
  },
  {
    id: 20,
    name: 'Skok w dal',
    unit: 'm',
    category: 'DISTANCE',
    higherIsBetter: true,
    active: false,
  },
];

const results: ResultResponse[] = [
  {
    id: 3,
    athleteId: 1,
    testId: 10,
    resultDate: '2025-02-01',
    value: 6.125,
    type: 'TRAINING',
    testName: 'Bieg na 40 m',
    unit: 's',
  },
  {
    id: 2,
    athleteId: 2,
    testId: 20,
    resultDate: '2025-02-01',
    value: 4.5,
    type: 'COMPETITION',
    testName: 'Skok w dal',
    unit: 'm',
  },
  {
    id: 1,
    athleteId: 1,
    testId: 20,
    resultDate: '2025-01-01',
    value: 5.2,
    type: 'COMPETITION',
    testName: 'Skok w dal',
    unit: 'm',
  },
];

/** What the server does: filters, orders and returns whole groups of one date and test. */
function serverPage(
  all: ResultResponse[],
  filters: ResultFilters,
  offset: number,
  limit: number,
): ResultPage {
  const words = filters.query.toLocaleLowerCase('pl').split(/\s+/).filter(Boolean);
  const matching = all
    .filter((result) => {
      const athlete = athletes.find(({ id }) => id === result.athleteId)!;
      const text = `${athlete.firstName} ${athlete.lastName} ${result.testName}`.toLocaleLowerCase(
        'pl',
      );
      return (
        (!filters.athleteId || result.athleteId === Number(filters.athleteId)) &&
        (!filters.testId || result.testId === Number(filters.testId)) &&
        (!filters.fromDate || result.resultDate >= filters.fromDate) &&
        (!filters.toDate || result.resultDate <= filters.toDate) &&
        (!filters.type || result.type === filters.type) &&
        words.every((word) => text.includes(word))
      );
    })
    .sort(
      (left, right) =>
        left.resultDate.localeCompare(right.resultDate) * (filters.oldestFirst ? 1 : -1) ||
        left.testName.localeCompare(right.testName, 'pl'),
    );
  const key = (result: ResultResponse) => `${result.resultDate}-${result.testId}`;
  const keys = [...new Set(matching.map(key))].slice(offset, offset + limit);
  return {
    results: matching.filter((result) => keys.includes(key(result))),
    total: matching.length,
  };
}

/** Results of one test on consecutive days, newest first. */
function manyDays(count: number): ResultResponse[] {
  return Array.from({ length: count }, (_, index) => ({
    ...results[0],
    id: 1000 - index,
    resultDate: new Date(Date.UTC(2025, 5, 30 - index)).toISOString().slice(0, 10),
  }));
}

describe('ResultsPage', () => {
  let fixture: ComponentFixture<ResultsPage>;
  let resultsApi: {
    search: ReturnType<typeof vi.fn>;
    getTestsWithResults: ReturnType<typeof vi.fn>;
    createResult: ReturnType<typeof vi.fn>;
    updateResult: ReturnType<typeof vi.fn>;
    createMultipleResults: ReturnType<typeof vi.fn>;
    deleteResult: ReturnType<typeof vi.fn>;
  };
  let athletesApi: { getAll: ReturnType<typeof vi.fn> };
  let testsApi: { getAll: ReturnType<typeof vi.fn> };

  async function createPage(
    resultLoader: () => Observable<ResultResponse[]> = () => of(results),
    athleteLoader: () => Observable<AthleteResponse[]> = () => of(athletes),
    testLoader: () => Observable<TestResponse[]> = () => of(tests),
    createLoader: (request: object) => Observable<ResultResponse> = () => of(results[0]),
    multipleCreateLoader: (request: object) => Observable<CreateMultipleResultsResponse> = () =>
      of({ createdCount: 1, results: [results[0]] }),
    updateLoader: (id: number, request: object) => Observable<ResultResponse> = (id, request) =>
      of({ ...results[0], ...request, id }),
    deleteLoader: (id: number) => Observable<void> = () => of(void 0),
    roles: UserRole[] = ['COACH'],
  ): Promise<void> {
    let change = (all: ResultResponse[]) => all;
    const changed = (next: (all: ResultResponse[]) => ResultResponse[]) => {
      const previous = change;
      change = (all) => next(previous(all));
    };
    resultsApi = {
      search: vi.fn((filters: ResultFilters, offset: number, limit: number) =>
        resultLoader().pipe(map((all) => serverPage(change(all), filters, offset, limit))),
      ),
      getTestsWithResults: vi.fn(() => of(tests)),
      createResult: vi.fn((request: object) =>
        createLoader(request).pipe(tap((result) => changed((all) => [...all, result]))),
      ),
      updateResult: vi.fn((id: number, request: object) =>
        updateLoader(id, request).pipe(
          tap((result) =>
            changed((all) => all.map((existing) => (existing.id === id ? result : existing))),
          ),
        ),
      ),
      createMultipleResults: vi.fn((request: object) =>
        multipleCreateLoader(request).pipe(
          tap((response) => changed((all) => [...all, ...response.results])),
        ),
      ),
      deleteResult: vi.fn((id: number) =>
        deleteLoader(id).pipe(
          tap(() => changed((all) => all.filter((result) => result.id !== id))),
        ),
      ),
    };
    athletesApi = { getAll: vi.fn(athleteLoader) };
    testsApi = { getAll: vi.fn(testLoader) };

    await TestBed.configureTestingModule({
      imports: [ResultsPage],
      providers: [
        provideRouter([]),
        { provide: ResultsApiService, useValue: resultsApi },
        { provide: AthletesApiService, useValue: athletesApi },
        { provide: TestsApiService, useValue: testsApi },
        { provide: AuthService, useValue: { currentUser: signal({ roles }) } },
        {
          provide: TrainingGroupsApiService,
          useValue: { getAccessible: () => of([{ id: 1, name: 'Sprint' }]) },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ResultsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('keeps the name, unit and filter of a test that the coach no longer receives', async () => {
    await createPage(undefined, undefined, () => of(tests.slice(0, 1)));

    expect(rowTexts().join(' ')).toContain('Skok w dal');
    expect(rowTexts().join(' ')).toMatch(/4,5 m/);
    expect(
      fixture.nativeElement.querySelector('[aria-label="Filtruj według testu"]').textContent,
    ).toContain('Skok w dal (nieaktywny)');
    openEditForm(1);
    expect(fixture.nativeElement.querySelector('#result-value-unit').textContent.trim()).toBe('m');
  });

  /** Types into a filter and waits for the pause after typing. */
  function setInput(selector: string, value: string): void {
    const input = fixture.nativeElement.querySelector(selector) as HTMLInputElement;
    vi.useFakeTimers();
    input.value = value;
    input.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(300);
    vi.useRealTimers();
    fixture.detectChanges();
  }

  function setSelect(selector: string, value: string): void {
    const select = fixture.nativeElement.querySelector(selector) as HTMLSelectElement;
    select.value = value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  /** Each result with the date and test of its group. */
  function rowTexts(): string[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('.result-row') as NodeListOf<HTMLElement>,
      (row) =>
        `${row.closest('tbody')?.querySelector('.group-row')?.textContent} ${row.textContent}`
          .replace(/\s+/g, ' ')
          .trim(),
    );
  }

  function expectChoicesLoadedOnce(): void {
    expect(resultsApi.getTestsWithResults).toHaveBeenCalledTimes(1);
    expect(athletesApi.getAll).toHaveBeenCalledTimes(1);
    expect(testsApi.getAll).toHaveBeenCalledTimes(1);
  }

  function openCreateForm(): void {
    (
      fixture.nativeElement.querySelector('.page-heading .button--primary') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
  }

  function openEditForm(rowIndex: number): void {
    const row = fixture.nativeElement.querySelectorAll('.result-row')[rowIndex] as HTMLElement;
    const button = row.querySelector('.action-cell button') as HTMLButtonElement;
    button.click();
    fixture.detectChanges();
  }

  function openDeleteConfirmation(rowIndex: number): void {
    const row = fixture.nativeElement.querySelectorAll('.result-row')[rowIndex] as HTMLElement;
    const button = row.querySelectorAll('.action-cell button')[1] as HTMLButtonElement;
    button.click();
    fixture.detectChanges();
  }

  function openMultipleCreateForm(): void {
    const button = Array.from(fixture.nativeElement.querySelectorAll('.page-actions button')).find(
      (candidate) => (candidate as HTMLButtonElement).textContent?.includes('Dodaj wiele wyników'),
    ) as HTMLButtonElement;
    button.click();
    fixture.detectChanges();
  }

  function setFormValue(selector: string, value: string): void {
    const control = fixture.nativeElement.querySelector(selector) as
      HTMLInputElement | HTMLSelectElement;
    if (control instanceof HTMLInputElement && control.closest('app-searchable-select')) {
      control.focus();
      control.value = '';
      control.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      if (value) {
        const option = fixture.nativeElement.querySelector(
          `app-searchable-select [role="option"][data-value="${value}"]`,
        ) as HTMLButtonElement;
        option.click();
      }
      fixture.detectChanges();
      return;
    }
    control.value = value;
    control.dispatchEvent(new Event(control instanceof HTMLSelectElement ? 'change' : 'input'));
    fixture.detectChanges();
  }

  function submitCreateForm(): void {
    (fixture.nativeElement.querySelector('.save-button') as HTMLButtonElement).click();
    fixture.detectChanges();
  }

  function submitMultipleCreateForm(): void {
    (
      fixture.nativeElement.querySelector('#multiple-results-form') as HTMLFormElement
    ).dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
  }

  function setMultipleResult(athleteId: number, value: string): void {
    setFormValue(`#multiple-result-value-${athleteId}`, value);
  }

  function fillMultipleSharedFields(): void {
    setFormValue('#multiple-result-test', '10');
    setFormValue('#multiple-result-date', '2025-02-01');
    setFormValue('#multiple-result-type', 'TRAINING');
  }

  it('loads the results and lookup collections once and shows date-descending results by default', async () => {
    await createPage();

    expectChoicesLoadedOnce();
    expect(rowTexts()[0]).toContain('01.02.2025');
    expect(rowTexts()[0]).toContain('Jan Kowalski');
    expect(rowTexts()[0]).toContain('6,125 s');
    expect(rowTexts()[0]).toContain('Trening');
    expect(rowTexts()[1]).toContain('Anna Nowak');
    expect(rowTexts()[1]).toContain('Skok w dal');
    expect(rowTexts()[2]).toContain('01.01.2025');
    expect(fixture.nativeElement.querySelector('.sort-button')?.textContent).toContain(
      'Od najnowszych',
    );
    expect(fixture.nativeElement.querySelector('thead th:last-child')?.textContent?.trim()).toBe(
      '',
    );
    expect(
      fixture.nativeElement.querySelector('.search-filter > span:first-child')?.textContent,
    ).toBe('Szukaj zawodnika lub testu');
  });

  it('reverses the dates', async () => {
    await createPage();
    (fixture.nativeElement.querySelector('.sort-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(rowTexts()[0]).toContain('01.01.2025');
    expect(rowTexts()[1]).toContain('Jan Kowalski');
    expect(rowTexts()[2]).toContain('Anna Nowak');
    expect(fixture.nativeElement.querySelector('.sort-button')?.textContent).toContain(
      'Od najstarszych',
    );
    expectChoicesLoadedOnce();
  });

  it('groups results by date and test in the order of the server', async () => {
    const row = (id: number, test: TestResponse, value: number): ResultResponse => ({
      id,
      athleteId: 1,
      testId: test.id,
      resultDate: '2025-05-01',
      value,
      type: 'TRAINING',
      testName: test.name,
      unit: test.unit,
    });
    await createPage(() =>
      of([row(4, tests[0], 6.1), row(3, tests[0], 6.2), row(2, tests[1], 4.8), results[2]]),
    );

    const headings = Array.from(
      fixture.nativeElement.querySelectorAll('.group-heading') as NodeListOf<HTMLElement>,
      (heading) => Array.from(heading.children, (part) => part.textContent),
    );
    expect(headings).toEqual([
      ['01.05.2025', 'Bieg na 40 m', '2 wyniki'],
      ['01.05.2025', 'Skok w dal', '1 wynik'],
      ['01.01.2025', 'Skok w dal', '1 wynik'],
    ]);
    expect(
      fixture.componentInstance
        .resultGroups()
        .map((group) => group.results.map((result) => result.id)),
    ).toEqual([[4, 3], [2], [1]]);
  });

  it('loads the next part on request and says how many results there are', async () => {
    await createPage(() => of(manyDays(45)));
    const more = () =>
      fixture.nativeElement.querySelector('app-load-more button') as HTMLButtonElement | null;
    expect(rowTexts()).toHaveLength(20);
    expect(fixture.nativeElement.textContent).toContain('Pokazano 20 z 45');

    more()!.click();
    fixture.detectChanges();
    expect(resultsApi.search.mock.lastCall!.slice(1)).toEqual([20, 20]);
    expect(rowTexts()).toHaveLength(40);
    more()!.click();
    fixture.detectChanges();
    expect(rowTexts()).toHaveLength(45);
    expect(more()).toBeNull();
  });

  it('keeps the loaded part when the next one fails, and allows another try', async () => {
    await createPage(() => of(manyDays(25)));
    resultsApi.search.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    const more = () =>
      fixture.nativeElement.querySelector('app-load-more button') as HTMLButtonElement;
    more().click();
    fixture.detectChanges();
    expect(rowTexts()).toHaveLength(20);
    expect(fixture.nativeElement.textContent).toContain('Nie udało się pobrać kolejnych pozycji.');
    more().click();
    fixture.detectChanges();
    expect(rowTexts()).toHaveLength(25);
  });

  it('reloads all shown groups after a change, and starts again after a new filter', async () => {
    await createPage(() => of(manyDays(45)));
    fixture.componentInstance.loadMore();
    fixture.componentInstance.onResultDeleted();
    expect(resultsApi.search.mock.lastCall!.slice(1)).toEqual([0, 40]);
    setSelect('[aria-label="Filtruj według rodzaju"]', 'TRAINING');
    expect(resultsApi.search.mock.lastCall!.slice(1)).toEqual([0, 20]);
  });

  it('returns to the same filters, length and position of the list', async () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const restore = vi.spyOn(ListStateService.prototype, 'restore').mockReturnValue({
      filters: {
        query: '',
        athleteId: '1',
        testId: '10',
        fromDate: '',
        toDate: '',
        type: 'TRAINING',
        groupIds: [],
        oldestFirst: true,
      },
      groupCount: 40,
      scrollY: 900,
    });
    const save = vi.spyOn(ListStateService.prototype, 'save');
    await createPage(() => of(manyDays(45)));
    expect(rowTexts()).toHaveLength(40);
    expect(fixture.nativeElement.querySelector('.sort-button').textContent).toContain(
      'Od najstarszych',
    );
    expect(
      fixture.nativeElement.querySelector('[aria-label="Filtruj według zawodnika"]').value,
    ).toBe('1');
    expect(fixture.nativeElement.querySelector('[aria-label="Filtruj według testu"]').value).toBe(
      '10',
    );
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 900 });
    fixture.destroy();
    expect(save).toHaveBeenCalledWith('results', expect.objectContaining({ groupCount: 40 }));
    for (const spy of [scrollTo, restore, save]) spy.mockRestore();
  });

  it('shows no results, without a request, when the dates are reversed', async () => {
    await createPage();
    setInput('[aria-label="Data od"]', '2025-02-01');
    const requests = resultsApi.search.mock.calls.length;
    setInput('[aria-label="Data do"]', '2025-01-01');
    expect(fixture.nativeElement.textContent).toContain(
      'Nie znaleziono wyników pasujących do filtrów',
    );
    expect(resultsApi.search).toHaveBeenCalledTimes(requests);
  });

  it('searches both athlete and test names, after a pause in typing', async () => {
    await createPage();

    setInput('input[type="search"]', '  ANNA skok  ');

    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Anna Nowak');
    expect(rowTexts()[0]).toContain('Skok w dal');
    expect(resultsApi.search).toHaveBeenCalledTimes(2);
    expect(resultsApi.search.mock.lastCall![0].query).toBe('ANNA skok');
    expectChoicesLoadedOnce();
  });

  it('filters by athlete and test', async () => {
    await createPage();

    setSelect('[aria-label="Filtruj według zawodnika"]', '2');
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Anna Nowak');

    setSelect('[aria-label="Filtruj według zawodnika"]', '');
    setSelect('[aria-label="Filtruj według testu"]', '10');
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Bieg na 40 m');
    expectChoicesLoadedOnce();
  });

  it('filters by inclusive date boundaries and result type', async () => {
    await createPage();

    setInput('[aria-label="Data od"]', '2025-02-01');
    setInput('[aria-label="Data do"]', '2025-02-01');
    expect(rowTexts()).toHaveLength(2);

    setSelect('[aria-label="Filtruj według rodzaju"]', 'COMPETITION');
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Zawody');

    setSelect('[aria-label="Filtruj według rodzaju"]', 'TRAINING');
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Trening');
    expectChoicesLoadedOnce();
  });

  it('combines all filters without offering a separate clear-filters button', async () => {
    await createPage();

    setInput('input[type="search"]', 'skok');
    setSelect('[aria-label="Filtruj według zawodnika"]', '2');
    setSelect('[aria-label="Filtruj według testu"]', '20');
    setInput('[aria-label="Data od"]', '2025-02-01');
    setSelect('[aria-label="Filtruj według rodzaju"]', 'COMPETITION');

    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Anna Nowak');

    expect(fixture.nativeElement.querySelector('.clear-button')).toBeNull();
    expectChoicesLoadedOnce();
  });

  it('keeps historical results linked to inactive athletes and tests visible and filterable', async () => {
    await createPage();

    expect(rowTexts()[1]).toContain('Anna Nowak');
    expect(rowTexts()[1]).toContain('Skok w dal');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[aria-label="Filtruj według zawodnika"]',
        ) as HTMLSelectElement
      ).textContent,
    ).toContain('(nieaktywny)');
    expect(
      (
        fixture.nativeElement.querySelector(
          '[aria-label="Filtruj według testu"]',
        ) as HTMLSelectElement
      ).textContent,
    ).toContain('(nieaktywny)');
  });

  it('shows the empty state when the API returns no results', async () => {
    await createPage(() => of([]));
    expect(fixture.nativeElement.textContent).toContain('Brak wyników do wyświetlenia');
  });

  it('shows the no-matching-results state', async () => {
    await createPage();
    setInput('input[type="search"]', 'brak');
    expect(fixture.nativeElement.textContent).toContain(
      'Nie znaleziono wyników pasujących do filtrów',
    );
    expect(fixture.nativeElement.querySelector('.clear-button')).toBeNull();
    expectChoicesLoadedOnce();
  });

  it('shows a loading state while the initial collections are pending', async () => {
    const resultsSubject = new Subject<ResultPage>();
    const athletesSubject = new Subject<AthleteResponse[]>();
    const testsSubject = new Subject<TestResponse[]>();
    resultsApi = {
      search: vi.fn(() => resultsSubject.asObservable()),
      getTestsWithResults: vi.fn(() => of(tests)),
      createResult: vi.fn(() => of(results[0])),
      updateResult: vi.fn((id: number) =>
        of(results.find((result) => result.id === id) ?? results[0]),
      ),
      createMultipleResults: vi.fn(() => of({ createdCount: 1, results: [results[0]] })),
      deleteResult: vi.fn(() => of(void 0)),
    };
    athletesApi = { getAll: vi.fn(() => athletesSubject.asObservable()) };
    testsApi = { getAll: vi.fn(() => testsSubject.asObservable()) };

    await TestBed.configureTestingModule({
      imports: [ResultsPage],
      providers: [
        provideRouter([]),
        { provide: ResultsApiService, useValue: resultsApi },
        { provide: AthletesApiService, useValue: athletesApi },
        { provide: TestsApiService, useValue: testsApi },
        { provide: AuthService, useValue: { currentUser: signal({ roles: ['COACH'] }) } },
        { provide: TrainingGroupsApiService, useValue: { getAccessible: () => of([]) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ResultsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ładowanie wyników');

    resultsSubject.next({ results, total: 3 });
    resultsSubject.complete();
    athletesSubject.next(athletes);
    athletesSubject.complete();
    testsSubject.next(tests);
    testsSubject.complete();
    fixture.detectChanges();
    expect(rowTexts()).toHaveLength(3);
  });

  it('ignores results of a previously selected group that arrive late', async () => {
    await createPage();
    const first = new Subject<ResultPage>();
    const second = new Subject<ResultPage>();
    resultsApi.search.mockReturnValueOnce(first).mockReturnValueOnce(second);
    fixture.componentInstance.onGroupIdsChange([1]);
    fixture.componentInstance.onGroupIdsChange([2]);
    expect(fixture.componentInstance.refreshing()).toBe(true);
    second.next({ results: [results[0]], total: 1 });
    second.complete();
    first.next({ results, total: 3 });
    first.complete();
    expect(fixture.componentInstance.results().map((result) => result.id)).toEqual([results[0].id]);
    expect(fixture.componentInstance.refreshing()).toBe(false);
  });

  it('handles unauthorized API errors and retries loading', async () => {
    const failingLoader = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 401 })))
      .mockReturnValueOnce(of(results));
    await createPage(
      failingLoader,
      () => of(athletes),
      () => of(tests),
    );
    expect(fixture.nativeElement.textContent).toContain('Sesja wygasła');
    (fixture.nativeElement.querySelector('.retry-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(failingLoader).toHaveBeenCalledTimes(2);
    expect(rowTexts()).toHaveLength(3);
  });

  it('enables Edit and Delete actions', async () => {
    await createPage();

    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('.action-cell button'),
    ) as HTMLButtonElement[];
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Edytuj',
      '',
      'Edytuj',
      '',
      'Edytuj',
      '',
    ]);
    expect(buttons.filter((_, index) => index % 2 === 0).every((button) => !button.disabled)).toBe(
      true,
    );
    expect(buttons.filter((_, index) => index % 2 === 1).every((button) => !button.disabled)).toBe(
      true,
    );
    expect(
      buttons
        .filter((_, index) => index % 2 === 1)
        .every(
          (button) =>
            button.classList.contains('icon-button') &&
            button.getAttribute('aria-label')?.startsWith('Usuń wynik: '),
        ),
    ).toBe(true);
  });

  it('opens and cancels the add-result modal with the correct fields and local date default', async () => {
    await createPage();
    openCreateForm();

    expect(fixture.nativeElement.querySelector('#modal-title')?.textContent).toContain(
      'Dodaj wynik',
    );
    expect(fixture.nativeElement.querySelector('#result-athlete')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('#result-test')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('#result-date')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('#result-value')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('#result-type')).toBeTruthy();

    const now = new Date();
    const expectedDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect((fixture.nativeElement.querySelector('#result-date') as HTMLInputElement).value).toBe(
      expectedDate,
    );

    (fixture.nativeElement.querySelector('.cancel-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeNull();
    expect(resultsApi.createResult).not.toHaveBeenCalled();
    expect(rowTexts()).toHaveLength(3);
    expectChoicesLoadedOnce();
  });

  it('offers only active athletes and tests, result types, and selected test unit', async () => {
    await createPage();
    openCreateForm();

    (fixture.nativeElement.querySelector('#result-athlete') as HTMLInputElement).focus();
    fixture.detectChanges();
    const athleteOptions = Array.from(
      fixture.nativeElement.querySelectorAll('#result-athlete-options [role="option"]'),
      (option) => (option as HTMLElement).textContent?.trim(),
    );
    expect(athleteOptions).toEqual(['Jan Kowalski', 'Piotr Zieliński']);

    (fixture.nativeElement.querySelector('#result-test') as HTMLInputElement).focus();
    fixture.detectChanges();
    const testOptions = Array.from(
      fixture.nativeElement.querySelectorAll('#result-test-options [role="option"]'),
      (option) => (option as HTMLElement).textContent?.trim(),
    );
    expect(testOptions).toEqual(['Bieg na 40 m']);

    setFormValue('#result-test', '10');
    expect(fixture.nativeElement.querySelector('#result-value-unit')?.textContent?.trim()).toBe(
      's',
    );
    expect(
      fixture.nativeElement.querySelector('#result-type option[value="TRAINING"]')?.textContent,
    ).toContain('Trening');
    expect(
      fixture.nativeElement.querySelector('#result-type option[value="COMPETITION"]')?.textContent,
    ).toContain('Zawody');
    expectChoicesLoadedOnce();
  });

  it('validates required fields, positive values, decimal precision, and database range', async () => {
    const createResult = vi.fn(() => of(results[0]));
    await createPage(undefined, undefined, undefined, createResult);
    openCreateForm();
    submitCreateForm();
    expect(resultsApi.createResult).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelectorAll('.field-error').length).toBe(4);

    setFormValue('#result-athlete', '1');
    setFormValue('#result-test', '10');
    setFormValue('#result-date', '2025-02-01');
    setFormValue('#result-type', 'TRAINING');

    for (const invalidValue of ['0', '-1', '1.2345', '1000000000', '1e3']) {
      setFormValue('#result-value', invalidValue);
      submitCreateForm();
      expect(resultsApi.createResult).not.toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector('#result-value-error')).toBeTruthy();
    }

    setFormValue('#result-value', '1,234');
    submitCreateForm();
    expect(resultsApi.createResult).toHaveBeenCalledWith({
      athleteId: 1,
      testId: 10,
      resultDate: '2025-02-01',
      value: 1.234,
      type: 'TRAINING',
    });
  });

  it('shows a created result while preserving active filters and sort direction', async () => {
    const createdResult: ResultResponse = {
      id: 4,
      athleteId: 1,
      testId: 10,
      resultDate: '2025-03-01',
      value: 6.01,
      type: 'TRAINING',
      testName: 'Bieg na 40 m',
      unit: 's',
    };
    const createResult = vi.fn(() => of(createdResult));
    await createPage(undefined, undefined, undefined, createResult);
    setSelect('[aria-label="Filtruj według zawodnika"]', '1');
    setSelect('[aria-label="Filtruj według rodzaju"]', 'TRAINING');
    (fixture.nativeElement.querySelector('.sort-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    openCreateForm();

    setFormValue('#result-athlete', '1');
    setFormValue('#result-test', '10');
    setFormValue('#result-date', createdResult.resultDate);
    setFormValue('#result-value', '6.01');
    setFormValue('#result-type', 'TRAINING');
    submitCreateForm();
    fixture.detectChanges();

    expect(createResult).toHaveBeenCalledWith({
      athleteId: 1,
      testId: 10,
      resultDate: '2025-03-01',
      value: 6.01,
      type: 'TRAINING',
    });
    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Wynik został dodany.');
    expect(rowTexts()).toHaveLength(2);
    expect(rowTexts()[0]).toContain('01.02.2025');
    expect(rowTexts()[1]).toContain('01.03.2025');
    expectChoicesLoadedOnce();
  });

  it('keeps the form open with entered values after an API error', async () => {
    const createResult = vi.fn(() =>
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { title: 'Test is inactive' } }),
      ),
    );
    await createPage(undefined, undefined, undefined, createResult);
    openCreateForm();
    setFormValue('#result-athlete', '1');
    setFormValue('#result-test', '10');
    setFormValue('#result-date', '2025-02-01');
    setFormValue('#result-value', '4.125');
    setFormValue('#result-type', 'COMPETITION');
    submitCreateForm();

    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain('Wybrany test jest nieaktywny');
    expect((fixture.nativeElement.querySelector('#result-athlete') as HTMLInputElement).value).toBe(
      'Jan Kowalski',
    );
    expect((fixture.nativeElement.querySelector('#result-value') as HTMLInputElement).value).toBe(
      '4.125',
    );
    expect((fixture.nativeElement.querySelector('#result-type') as HTMLSelectElement).value).toBe(
      'COMPETITION',
    );
    expect(rowTexts()).toHaveLength(3);
    expectChoicesLoadedOnce();
  });

  it('explains backend rejection of an inactive athlete and preserves the form', async () => {
    const createResult = vi.fn(() =>
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { title: 'Athlete is inactive' } }),
      ),
    );
    await createPage(undefined, undefined, undefined, createResult);
    openCreateForm();
    setFormValue('#result-athlete', '1');
    setFormValue('#result-test', '10');
    setFormValue('#result-date', '2025-02-01');
    setFormValue('#result-value', '4.125');
    setFormValue('#result-type', 'COMPETITION');
    submitCreateForm();

    expect(fixture.nativeElement.textContent).toContain(
      'Nie można dodać wyniku zawodnikowi nieaktywnemu',
    );
    expect((fixture.nativeElement.querySelector('#result-athlete') as HTMLInputElement).value).toBe(
      'Jan Kowalski',
    );
    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeTruthy();
  });

  it('prevents duplicate submissions while the create request is pending', async () => {
    const pending = new Subject<ResultResponse>();
    const createResult = vi.fn(() => pending.asObservable());
    await createPage(undefined, undefined, undefined, createResult);
    openCreateForm();
    setFormValue('#result-athlete', '1');
    setFormValue('#result-test', '10');
    setFormValue('#result-date', '2025-02-01');
    setFormValue('#result-value', '7.5');
    setFormValue('#result-type', 'TRAINING');
    submitCreateForm();
    (fixture.nativeElement.querySelector('#result-create-form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );

    expect(createResult).toHaveBeenCalledTimes(1);
    expect(
      (fixture.nativeElement.querySelector('.save-button') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (fixture.nativeElement.querySelector('.cancel-button') as HTMLButtonElement).disabled,
    ).toBe(true);
    pending.next(results[0]);
    pending.complete();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeNull();
    expectChoicesLoadedOnce();
  });

  it('opens the batch modal with eligible athletes, empty inputs, today, and current test unit', async () => {
    await createPage();
    openMultipleCreateForm();

    expect(fixture.nativeElement.querySelector('#multiple-modal-title')?.textContent).toContain(
      'Dodaj wiele wyników',
    );
    expect(fixture.nativeElement.querySelector('#multiple-result-test')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('#multiple-result-date')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('#multiple-result-type')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('.selected-unit')?.textContent).toContain(
      'Wybierz test',
    );
    expect(fixture.nativeElement.querySelectorAll('.athlete-row')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('#multiple-result-athlete-filter')).toBeTruthy();
    setFormValue('#multiple-result-test', '10');
    expect(fixture.nativeElement.querySelector('.selected-unit')?.textContent).toContain('s');
    const athleteListText = (fixture.nativeElement.querySelector('.athlete-list') as HTMLElement)
      .textContent;
    expect(athleteListText).toContain('Jan Kowalski');
    expect(athleteListText).toContain('Piotr Zieliński');
    expect(athleteListText).not.toContain('Anna Nowak');
    expect(fixture.nativeElement.querySelector('#multiple-result-value-1')).toBeTruthy();
    expect(
      (fixture.nativeElement.querySelector('#multiple-result-value-1') as HTMLInputElement).value,
    ).toBe('');
    expect(
      fixture.nativeElement.querySelector('#multiple-results-form')?.textContent,
    ).not.toContain('Skok w dal');

    const now = new Date();
    const expectedDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    expect(
      (fixture.nativeElement.querySelector('#multiple-result-date') as HTMLInputElement).value,
    ).toBe(expectedDate);
    expectChoicesLoadedOnce();

    (fixture.nativeElement.querySelector('.cancel-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-multiple-results-form-modal')).toBeNull();
    expect(resultsApi.createMultipleResults).not.toHaveBeenCalled();
  });

  it('filters athlete and test choices while typing in the controls', async () => {
    await createPage();
    openCreateForm();

    const athleteInput = fixture.nativeElement.querySelector('#result-athlete') as HTMLInputElement;
    athleteInput.focus();
    athleteInput.value = 'piotr ziel';
    athleteInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const athleteOptions = Array.from(
      fixture.nativeElement.querySelectorAll('#result-athlete-options [role="option"]'),
      (option) => (option as HTMLElement).textContent?.trim(),
    );
    expect(athleteOptions).toEqual(['Piotr Zieliński']);

    const testInput = fixture.nativeElement.querySelector('#result-test') as HTMLInputElement;
    testInput.focus();
    testInput.value = 'bieg';
    testInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const testOptions = Array.from(
      fixture.nativeElement.querySelectorAll('#result-test-options [role="option"]'),
      (option) => (option as HTMLElement).textContent?.trim(),
    );
    expect(testOptions).toEqual(['Bieg na 40 m']);
    expectChoicesLoadedOnce();
  });

  it('filters batch athletes live without losing values entered for hidden athletes', async () => {
    await createPage();
    openMultipleCreateForm();
    fillMultipleSharedFields();
    setMultipleResult(1, '7.25');

    expect(fixture.nativeElement.querySelectorAll('.athlete-row')).toHaveLength(2);
    setInput('#multiple-result-athlete-filter', 'no matching athlete');
    expect(fixture.nativeElement.querySelectorAll('.athlete-row')).toHaveLength(0);
    setInput('#multiple-result-athlete-filter', '');

    setInput('#multiple-result-athlete-filter', 'piotr');

    expect(fixture.nativeElement.querySelector('#multiple-result-value-1')).toBeNull();
    expect(fixture.nativeElement.querySelector('#multiple-result-value-3')).toBeTruthy();

    submitMultipleCreateForm();
    expect(resultsApi.createMultipleResults).toHaveBeenCalledWith({
      testId: 10,
      resultDate: '2025-02-01',
      type: 'TRAINING',
      results: [{ athleteId: 1, value: 7.25 }],
    });
  });

  it('updates the displayed unit and clears results when the selected test changes', async () => {
    const activeTests: TestResponse[] = [tests[0], { ...tests[1], active: true }];
    await createPage(undefined, undefined, () => of(activeTests));
    openMultipleCreateForm();
    setFormValue('#multiple-result-test', '10');
    setMultipleResult(1, '7.25');
    expect(fixture.nativeElement.querySelector('.selected-unit')?.textContent).toContain('s');

    setFormValue('#multiple-result-test', '20');

    expect(fixture.nativeElement.querySelector('.selected-unit')?.textContent).toContain('m');
    expect(
      (fixture.nativeElement.querySelector('#multiple-result-value-1') as HTMLInputElement).value,
    ).toBe('');
    expect(fixture.nativeElement.textContent).toContain(
      'Po zmianie testu wpisane wyniki zostały wyczyszczone.',
    );
  });

  it('requires shared fields and at least one result, and validates positive precision without submitting', async () => {
    await createPage();
    openMultipleCreateForm();
    setFormValue('#multiple-result-date', '');
    submitMultipleCreateForm();

    expect(resultsApi.createMultipleResults).not.toHaveBeenCalled();
    expect(
      fixture.nativeElement.querySelector('#multiple-result-test-error')?.textContent,
    ).toContain('Wybierz test');
    expect(
      fixture.nativeElement.querySelector('#multiple-result-date-error')?.textContent,
    ).toContain('Wybierz datę');
    expect(
      fixture.nativeElement.querySelector('#multiple-result-type-error')?.textContent,
    ).toContain('Wybierz rodzaj');
    expect(fixture.nativeElement.textContent).toContain('Wpisz co najmniej jeden wynik.');

    fillMultipleSharedFields();
    for (const invalidValue of ['0', '-1', '1.2345', '1000000000', '1e3']) {
      setMultipleResult(1, invalidValue);
      submitMultipleCreateForm();
      expect(resultsApi.createMultipleResults).not.toHaveBeenCalled();
      expect(
        fixture.nativeElement.querySelector(`#multiple-result-error-1`)?.textContent,
      ).toBeTruthy();
    }

    setMultipleResult(1, '1,234');
    submitMultipleCreateForm();
    expect(resultsApi.createMultipleResults).toHaveBeenCalledTimes(1);
    expect(resultsApi.createMultipleResults).toHaveBeenCalledWith({
      testId: 10,
      resultDate: '2025-02-01',
      type: 'TRAINING',
      results: [{ athleteId: 1, value: 1.234 }],
    });
  });

  it('rejects more than 100 non-empty results before making a batch request', async () => {
    const manyAthletes = Array.from({ length: 101 }, (_, index): AthleteResponse => ({
      id: index + 1,
      firstName: `Zawodnik${index + 1}`,
      lastName: 'Testowy',
      birthYear: 2010,
      gender: 'MALE',
      active: true,
      canTrain: true,
    }));
    await createPage(
      () => of([]),
      () => of(manyAthletes),
    );
    openMultipleCreateForm();
    fillMultipleSharedFields();
    for (const athlete of manyAthletes) {
      setMultipleResult(athlete.id, '1');
    }
    submitMultipleCreateForm();

    expect(resultsApi.createMultipleResults).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('maksymalnie 100 wyników');
  });

  it('submits one batch with only entered athletes while preserving filters and sorting', async () => {
    const batchResponse: CreateMultipleResultsResponse = {
      createdCount: 2,
      results: [
        {
          id: 4,
          athleteId: 1,
          testId: 10,
          resultDate: '2025-03-01',
          value: 6.01,
          type: 'TRAINING',
          testName: 'Bieg na 40 m',
          unit: 's',
        },
        {
          id: 5,
          athleteId: 3,
          testId: 10,
          resultDate: '2025-03-01',
          value: 7.2,
          type: 'TRAINING',
          testName: 'Bieg na 40 m',
          unit: 's',
        },
      ],
    };
    const batchLoader = vi.fn(() => of(batchResponse));
    await createPage(undefined, undefined, undefined, undefined, batchLoader);
    setSelect('[aria-label="Filtruj według zawodnika"]', '1');
    setSelect('[aria-label="Filtruj według rodzaju"]', 'TRAINING');
    (fixture.nativeElement.querySelector('.sort-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    openMultipleCreateForm();
    fillMultipleSharedFields();
    setMultipleResult(1, '6.01');
    setMultipleResult(3, '7.2');
    submitMultipleCreateForm();

    expect(batchLoader).toHaveBeenCalledTimes(1);
    expect(batchLoader).toHaveBeenCalledWith({
      testId: 10,
      resultDate: '2025-02-01',
      type: 'TRAINING',
      results: [
        { athleteId: 1, value: 6.01 },
        { athleteId: 3, value: 7.2 },
      ],
    });
    expect(fixture.nativeElement.querySelector('app-multiple-results-form-modal')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Dodano 2 wyniki.');
    expect(rowTexts()).toHaveLength(2);
    expect(rowTexts()[0]).toContain('01.02.2025');
    expect(rowTexts()[1]).toContain('01.03.2025');
    expectChoicesLoadedOnce();
  });

  it('keeps entered values and avoids partial local updates after a batch API failure', async () => {
    const batchLoader = vi.fn(() =>
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { title: 'Athlete is inactive' } }),
      ),
    );
    await createPage(undefined, undefined, undefined, undefined, batchLoader);
    openMultipleCreateForm();
    fillMultipleSharedFields();
    setMultipleResult(1, '4.125');
    submitMultipleCreateForm();

    expect(fixture.nativeElement.querySelector('app-multiple-results-form-modal')).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain('Jeden z zawodników jest nieaktywny');
    expect(
      (fixture.nativeElement.querySelector('#multiple-result-value-1') as HTMLInputElement).value,
    ).toBe('4.125');
    expect(rowTexts()).toHaveLength(3);
    expectChoicesLoadedOnce();
  });

  it('prevents duplicate batch submissions while the request is pending', async () => {
    const pending = new Subject<CreateMultipleResultsResponse>();
    const batchLoader = vi.fn(() => pending.asObservable());
    await createPage(undefined, undefined, undefined, undefined, batchLoader);
    openMultipleCreateForm();
    fillMultipleSharedFields();
    setMultipleResult(1, '7.5');
    submitMultipleCreateForm();
    submitMultipleCreateForm();

    expect(batchLoader).toHaveBeenCalledTimes(1);
    expect(
      (fixture.nativeElement.querySelector('.save-button') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (fixture.nativeElement.querySelector('.cancel-button') as HTMLButtonElement).disabled,
    ).toBe(true);
    pending.next({ createdCount: 1, results: [results[0]] });
    pending.complete();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-multiple-results-form-modal')).toBeNull();
    expectChoicesLoadedOnce();
  });

  it('opens the shared form for the selected row and prepopulates inactive linked records without an extra GET', async () => {
    await createPage();
    openEditForm(1);

    expect(fixture.nativeElement.querySelector('#modal-title')?.textContent).toContain(
      'Edytuj wynik',
    );
    expect((fixture.nativeElement.querySelector('#result-athlete') as HTMLInputElement).value).toBe(
      'Anna Nowak (nieaktywny)',
    );
    expect((fixture.nativeElement.querySelector('#result-test') as HTMLInputElement).value).toBe(
      'Skok w dal (nieaktywny)',
    );
    expect((fixture.nativeElement.querySelector('#result-date') as HTMLInputElement).value).toBe(
      '2025-02-01',
    );
    expect((fixture.nativeElement.querySelector('#result-value') as HTMLInputElement).value).toBe(
      '4.5',
    );
    expect((fixture.nativeElement.querySelector('#result-type') as HTMLSelectElement).value).toBe(
      'COMPETITION',
    );
    expect(fixture.nativeElement.querySelector('#result-test')?.getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(fixture.nativeElement.querySelector('#result-value-unit')?.textContent).toContain('m');
    expectChoicesLoadedOnce();

    (fixture.nativeElement.querySelector('.cancel-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(resultsApi.updateResult).not.toHaveBeenCalled();
    expect(rowTexts()[1]).toContain('Skok w dal');
  });

  it('filters edit choices in-place and initially preserves inactive linked selections', async () => {
    await createPage();
    openEditForm(1);

    expect((fixture.nativeElement.querySelector('#result-athlete') as HTMLInputElement).value).toBe(
      'Anna Nowak (nieaktywny)',
    );
    expect((fixture.nativeElement.querySelector('#result-test') as HTMLInputElement).value).toBe(
      'Skok w dal (nieaktywny)',
    );

    const athleteInput = fixture.nativeElement.querySelector('#result-athlete') as HTMLInputElement;
    athleteInput.focus();
    athleteInput.value = 'piotr';
    athleteInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const athleteOptions = Array.from(
      fixture.nativeElement.querySelectorAll('#result-athlete-options [role="option"]'),
      (option) => (option as HTMLElement).textContent?.trim(),
    );
    expect(athleteOptions).toContain('Piotr Zieliński');
    expect(athleteOptions).not.toContain('Anna Nowak (nieaktywny)');

    const testInput = fixture.nativeElement.querySelector('#result-test') as HTMLInputElement;
    testInput.focus();
    testInput.value = 'bieg';
    testInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const testOptions = Array.from(
      fixture.nativeElement.querySelectorAll('#result-test-options [role="option"]'),
      (option) => (option as HTMLElement).textContent?.trim(),
    );
    expect(testOptions).toContain('Bieg na 40 m');
    expect(testOptions).not.toContain('Skok w dal (nieaktywny)');
    expect((fixture.nativeElement.querySelector('#result-test') as HTMLInputElement).value).toBe(
      'bieg',
    );
  });

  it('updates the selected result, retaining filters and sort', async () => {
    const updateResult = vi.fn((id: number, request: object) =>
      of({ ...results[1], ...request, id, testName: 'Bieg na 40 m', unit: 's' } as ResultResponse),
    );
    await createPage(undefined, undefined, undefined, undefined, undefined, updateResult);
    setSelect('[aria-label="Filtruj według zawodnika"]', '2');
    setSelect('[aria-label="Filtruj według rodzaju"]', 'COMPETITION');
    (fixture.nativeElement.querySelector('.sort-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    openEditForm(0);

    expect((fixture.nativeElement.querySelector('#result-athlete') as HTMLInputElement).value).toBe(
      'Anna Nowak (nieaktywny)',
    );
    expect((fixture.nativeElement.querySelector('#result-test') as HTMLInputElement).value).toBe(
      'Skok w dal (nieaktywny)',
    );
    setFormValue('#result-test', '10');
    expect(fixture.nativeElement.querySelector('#result-value-unit')?.textContent).toContain('s');
    setFormValue('#result-date', '2025-03-01');
    setFormValue('#result-value', '4.125');
    submitCreateForm();

    expect(updateResult).toHaveBeenCalledTimes(1);
    expect(updateResult).toHaveBeenCalledWith(2, {
      athleteId: 2,
      testId: 10,
      resultDate: '2025-03-01',
      value: 4.125,
      type: 'COMPETITION',
    });
    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Wynik został zaktualizowany.');
    expect(rowTexts()).toHaveLength(1);
    expect(rowTexts()[0]).toContain('Bieg na 40 m');
    expect(rowTexts()[0]).toContain('4,125 s');
    expectChoicesLoadedOnce();
  });

  it('validates edit form values and does not call the update API for invalid data', async () => {
    await createPage();
    openEditForm(0);
    for (const invalidValue of ['0', '-1', '1.2345', '1000000000', '1e3']) {
      setFormValue('#result-value', invalidValue);
      submitCreateForm();
      expect(resultsApi.updateResult).not.toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector('#result-value-error')?.textContent).toBeTruthy();
    }

    setFormValue('#result-value', '1.234');
    setFormValue('#result-athlete', '');
    setFormValue('#result-test', '');
    setFormValue('#result-date', '');
    setFormValue('#result-type', '');
    submitCreateForm();
    expect(resultsApi.updateResult).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('#result-athlete-error')?.textContent).toContain(
      'Wybierz zawodnika',
    );
    expect(fixture.nativeElement.querySelector('#result-test-error')?.textContent).toContain(
      'Wybierz test',
    );
    expect(fixture.nativeElement.querySelector('#result-date-error')?.textContent).toContain(
      'Wybierz datę',
    );
    expect(fixture.nativeElement.querySelector('#result-type-error')?.textContent).toContain(
      'Wybierz rodzaj',
    );
  });

  it('preserves form values and leaves the local collection unchanged after an update API error', async () => {
    const updateResult = vi.fn(() =>
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { title: 'Test is inactive' } }),
      ),
    );
    await createPage(undefined, undefined, undefined, undefined, undefined, updateResult);
    openEditForm(1);
    setFormValue('#result-date', '2025-04-01');
    setFormValue('#result-value', '8.125');
    submitCreateForm();

    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain(
      'Nie można przypisać wyniku do nieaktywnego testu',
    );
    expect(updateResult).toHaveBeenCalledWith(2, {
      athleteId: 2,
      testId: 20,
      resultDate: '2025-04-01',
      value: 8.125,
      type: 'COMPETITION',
    });
    expect((fixture.nativeElement.querySelector('#result-test') as HTMLInputElement).value).toBe(
      'Skok w dal (nieaktywny)',
    );
    expect((fixture.nativeElement.querySelector('#result-date') as HTMLInputElement).value).toBe(
      '2025-04-01',
    );
    expect((fixture.nativeElement.querySelector('#result-value') as HTMLInputElement).value).toBe(
      '8.125',
    );
    expect(rowTexts()).toHaveLength(3);
    expect(rowTexts()[0]).toContain('6,125 s');
    expectChoicesLoadedOnce();
  });

  it('prevents duplicate update submissions while the request is pending', async () => {
    const pending = new Subject<ResultResponse>();
    const updateResult = vi.fn(() => pending.asObservable());
    await createPage(undefined, undefined, undefined, undefined, undefined, updateResult);
    openEditForm(0);
    setFormValue('#result-value', '8.5');
    submitCreateForm();
    (fixture.nativeElement.querySelector('#result-create-form') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );

    expect(updateResult).toHaveBeenCalledTimes(1);
    expect(
      (fixture.nativeElement.querySelector('.save-button') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (fixture.nativeElement.querySelector('.cancel-button') as HTMLButtonElement).disabled,
    ).toBe(true);
    pending.next({ ...results[0], value: 8.5 });
    pending.complete();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeNull();
    expectChoicesLoadedOnce();
  });

  it('opens confirmation for the selected result and shows its details, including inactive links', async () => {
    await createPage();
    openDeleteConfirmation(1);

    const dialog = fixture.nativeElement.querySelector('app-delete-result-confirmation');
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Usuń wynik');
    expect(dialog.textContent).toContain('Anna Nowak');
    expect(dialog.textContent).toContain('Skok w dal');
    expect(dialog.textContent).toContain('4,5 m');
    expect(dialog.textContent).toContain('01.02.2025');
    expect(dialog.textContent).toContain('Zawody');
    expect(dialog.textContent).toContain(
      'Czy na pewno chcesz usunąć ten wynik? Tej operacji nie można cofnąć.',
    );

    (dialog.querySelector('.button--secondary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-delete-result-confirmation')).toBeNull();
    expect(resultsApi.deleteResult).not.toHaveBeenCalled();
    expect(rowTexts()).toHaveLength(3);
    expectChoicesLoadedOnce();
  });

  it('deletes only the selected result after confirmation, with filters/sort unchanged', async () => {
    const deleteResult = vi.fn(() => of(void 0));
    await createPage(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      deleteResult,
    );
    setSelect('[aria-label="Filtruj według zawodnika"]', '1');
    setSelect('[aria-label="Filtruj według rodzaju"]', 'COMPETITION');
    (fixture.nativeElement.querySelector('.sort-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    openDeleteConfirmation(0);

    const confirmButton = fixture.nativeElement.querySelector(
      'app-delete-result-confirmation .button--danger',
    ) as HTMLButtonElement;
    confirmButton.click();
    fixture.detectChanges();

    expect(deleteResult).toHaveBeenCalledTimes(1);
    expect(deleteResult).toHaveBeenCalledWith(1);
    expect(fixture.nativeElement.querySelector('app-delete-result-confirmation')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Wynik został usunięty.');
    expect(rowTexts()).toHaveLength(0);
    expect(fixture.componentInstance.selectedAthleteId()).toBe('1');
    expect(fixture.componentInstance.selectedType()).toBe('COMPETITION');
    expect(fixture.componentInstance.sortDirection()).toBe('asc');
    expectChoicesLoadedOnce();
  });

  it('keeps the result visible and allows retry after a delete API failure', async () => {
    const deleteResult = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 404 })))
      .mockReturnValueOnce(of(void 0));
    await createPage(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      deleteResult,
    );
    openDeleteConfirmation(1);
    (
      fixture.nativeElement.querySelector(
        'app-delete-result-confirmation .button--danger',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-delete-result-confirmation')).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain(
      'Nie znaleziono wyniku. Lista nie została zmieniona.',
    );
    expect(rowTexts()).toHaveLength(3);
    expect(fixture.componentInstance.results()).toHaveLength(3);

    (
      fixture.nativeElement.querySelector(
        'app-delete-result-confirmation .button--danger',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(deleteResult).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('app-delete-result-confirmation')).toBeNull();
    expect(fixture.componentInstance.results()).toHaveLength(2);
    expectChoicesLoadedOnce();
  });

  it('prevents duplicate delete requests while the request is pending', async () => {
    const pending = new Subject<void>();
    const deleteResult = vi.fn(() => pending.asObservable());
    await createPage(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      deleteResult,
    );
    openDeleteConfirmation(2);
    const confirmButton = fixture.nativeElement.querySelector(
      'app-delete-result-confirmation .button--danger',
    ) as HTMLButtonElement;
    confirmButton.click();
    confirmButton.click();
    fixture.detectChanges();

    expect(deleteResult).toHaveBeenCalledTimes(1);
    expect(confirmButton.disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Usuwanie...');
    expect(rowTexts()).toHaveLength(3);
    pending.next();
    pending.complete();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-delete-result-confirmation')).toBeNull();
    expect(fixture.componentInstance.results()).toHaveLength(2);
    expectChoicesLoadedOnce();
  });

  it('shows results read-only to administrators and for athletes the user does not train', async () => {
    const readOnly = athletes.map((athlete) => ({ ...athlete, canTrain: false }));
    await createPage(
      undefined,
      () => of(readOnly),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ['ADMIN'],
    );
    const host = fixture.nativeElement as HTMLElement;
    expect(rowTexts().length).toBeGreaterThan(0);
    expect(host.querySelector('.action-cell')).toBeNull();
    expect(host.querySelectorAll('thead th')).toHaveLength(3);
    expect(host.textContent).not.toContain('Dodaj wynik');
    expect(host.querySelector('[aria-controls="results-group-options"]')).not.toBeNull();
  });
});
