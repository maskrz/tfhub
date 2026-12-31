import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { Observable, Subject, map, of, throwError } from 'rxjs';
import { UserRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { ListStateService } from '../../shared/list-state.service';
import { TrainingGroupsApiService } from '../training-groups/training-groups-api.service';
import { TrainingFilters, TrainingListItem } from './training.model';
import { TrainingsApiService } from './trainings-api.service';
import { TrainingsPage } from './trainings.page';
import { TrainingImportsApiService } from '../training-imports/training-imports-api.service';
import {
  TrainingImportListItem,
  TrainingImportStatusResponse,
} from '../training-imports/training-import.model';

const trainings: TrainingListItem[] = [
  {
    canManage: true,
    id: 1,
    name: 'Trening wytrzymałościowy',
    trainingDate: '2026-11-10',
    trainingGroup: { id: 2, name: 'Średni dystans' },
    definitionCount: 2,
    participantCount: 5,
    status: 'PLANNED',
    trainingType: 'TEMPO',
    assignmentType: 'GROUP',
    assignedAthleteCount: 0,
  },
  {
    canManage: true,
    id: 2,
    name: 'Sprint',
    trainingDate: '2026-11-12',
    trainingGroup: { id: 1, name: 'Sprint' },
    definitionCount: 1,
    participantCount: 0,
    status: 'PLANNED',
    trainingType: 'TEMPO',
    assignmentType: 'GROUP',
    assignedAthleteCount: 0,
  },
];

const completedTraining: TrainingListItem = {
  canManage: true,
  id: 3,
  name: 'Trening techniczny',
  trainingDate: '2026-11-09',
  trainingGroup: { id: 1, name: 'Sprint' },
  definitionCount: 1,
  participantCount: 2,
  status: 'COMPLETED',
  trainingType: 'TEMPO',
  assignmentType: 'GROUP',
  assignedAthleteCount: 0,
};

const freeTextTraining: TrainingListItem = {
  canManage: true,
  id: 4,
  name: 'Trening techniczny',
  trainingDate: '2026-11-13',
  trainingGroup: { id: 1, name: 'Sprint' },
  definitionCount: 0,
  participantCount: 0,
  status: 'PLANNED',
  trainingType: 'FREE_TEXT',
  assignmentType: 'GROUP',
  assignedAthleteCount: 0,
};

const pendingImport: TrainingImportListItem = {
  canManage: true,
  id: 21,
  trainingGroupId: 1,
  trainingGroupName: 'Sprint',
  trainingType: 'TEMPO',
  status: 'PENDING',
  nextRetryAt: null,
  createdAt: '2026-11-12T10:00:00Z',
  possibleDuplicate: true,
  name: null,
  trainingDate: null,
  failureMessage: null,
};

/** Filters and sorts like the server. */
function serverSearch(all: TrainingListItem[], filters: TrainingFilters): TrainingListItem[] {
  const terms = filters.query.toLocaleLowerCase('pl').split(/\s+/).filter(Boolean);
  const direction = filters.ascending ? 1 : -1;
  return all
    .filter(
      (item) =>
        (!filters.status || item.status === filters.status) &&
        (!filters.trainingType || item.trainingType === filters.trainingType) &&
        (!filters.groupIds.length || filters.groupIds.includes(item.trainingGroup?.id ?? 0)) &&
        (!filters.fromDate || (item.trainingDate ?? '') >= filters.fromDate) &&
        (!filters.toDate || (item.trainingDate !== null && item.trainingDate <= filters.toDate)) &&
        terms.every((term) =>
          `${item.name} ${item.trainingGroup?.name}`.toLocaleLowerCase('pl').includes(term),
        ),
    )
    .sort((left, right) =>
      left.trainingDate === null
        ? -1
        : right.trainingDate === null
          ? 1
          : left.trainingDate.localeCompare(right.trainingDate) * direction,
    );
}

describe('TrainingsPage', () => {
  let fixture: ComponentFixture<TrainingsPage>;
  let api: {
    search: ReturnType<typeof vi.fn>;
    getCalendarMonth: ReturnType<typeof vi.fn>;
    deleteTraining: ReturnType<typeof vi.fn>;
    bulkComplete: ReturnType<typeof vi.fn>;
    exportJson: ReturnType<typeof vi.fn>;
    validateJsonImport: ReturnType<typeof vi.fn>;
    importJson: ReturnType<typeof vi.fn>;
  };
  let importsApi: {
    getActive: ReturnType<typeof vi.fn>;
    retry: ReturnType<typeof vi.fn>;
    reject: ReturnType<typeof vi.fn>;
  };

  async function createPage(
    getTrainings: () => Observable<TrainingListItem[]> = () => of(trainings),
    waitForResponse = true,
    getImports: () => Observable<TrainingImportListItem[]> = () => of([]),
  ): Promise<void> {
    api = {
      search: vi.fn((filters: TrainingFilters, offset: number, limit: number) =>
        getTrainings().pipe(
          map((all) => {
            const found = serverSearch(all, filters);
            return { items: found.slice(offset, offset + limit), total: found.length };
          }),
        ),
      ),
      getCalendarMonth: vi.fn(() => of(trainings)),
      deleteTraining: vi.fn(() => of(void 0)),
      bulkComplete: vi.fn(() =>
        of({ completedIds: [], alreadyCompletedIds: [], skippedUndatedIds: [] }),
      ),
      exportJson: vi.fn(() => of(new Blob(['{}'], { type: 'application/json' }))),
      validateJsonImport: vi.fn(() => of({ formatVersion: 1, trainings: [] })),
      importJson: vi.fn(() => of({ createdTrainingIds: [], createdCount: 0 })),
    };
    importsApi = {
      getActive: vi.fn(getImports),
      retry: vi.fn(() => of({})),
      reject: vi.fn(() => of({ importId: 21, status: 'REJECTED' })),
    };
    await TestBed.configureTestingModule({
      imports: [TrainingsPage],
      providers: [
        provideRouter([]),
        { provide: TrainingsApiService, useValue: api },
        { provide: TrainingImportsApiService, useValue: importsApi },
        {
          provide: TrainingGroupsApiService,
          useValue: {
            getAccessible: () =>
              of([
                { id: 1, name: 'Sprint' },
                { id: 2, name: 'Średni dystans' },
              ]),
          },
        },
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({
              authenticated: true,
              userId: 1,
              username: 'coach',
              firstName: null,
              lastName: null,
              roles: ['COACH'],
              athleteId: null,
            }),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TrainingsPage);
    fixture.detectChanges();
    if (waitForResponse) {
      await fixture.whenStable();
      fixture.detectChanges();
    }
  }

  async function setSearch(value: string): Promise<void> {
    const requests = api.search.mock.calls.length;
    const input = fixture.nativeElement.querySelector('input[type="search"]') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(api.search).toHaveBeenCalledTimes(requests + 1));
    fixture.detectChanges();
  }

  function openRowMenu(): void {
    (fixture.nativeElement.querySelector('tbody app-row-menu button') as HTMLButtonElement).click();
    fixture.detectChanges();
  }

  function visibleNames(): string[] {
    return Array.from(fixture.nativeElement.querySelectorAll('tbody tr')).map(
      (row) => (row as HTMLElement).querySelector('td strong')?.textContent?.trim() ?? '',
    );
  }

  it('defaults to List and preserves the shared filters when switching views', async () => {
    await createPage();
    const page = fixture.componentInstance;
    page.calendarMonth.set('2026-11');

    expect(page.view()).toBe('list');
    expect(fixture.nativeElement.querySelector('.table-surface')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('app-training-calendar')).toBeNull();

    page.selectedGroupIds.set([1]);
    page.statusFilter.set('COMPLETED');
    page.trainingTypeFilter.set('FREE_TEXT');
    page.query.set('Sprint');
    page.trainingDateFrom.set('2026-11-01');
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector(
        'button[aria-pressed="false"]:last-child',
      ) as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(page.view()).toBe('calendar');
    expect(api.getCalendarMonth).toHaveBeenCalledOnce();
    expect(api.getCalendarMonth).toHaveBeenCalledWith('2026-11');
    expect(fixture.nativeElement.querySelector('input[type="search"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[aria-label="Data treningu od"]')).toBeNull();
    expect(page.activeFilterCount()).toBe(2);
    expect(page.selectedGroupIds()).toEqual([1]);
    expect(page.statusFilter()).toBe('COMPLETED');
    expect(page.trainingTypeFilter()).toBe('FREE_TEXT');

    (
      fixture.nativeElement.querySelector('button[aria-pressed="false"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect(page.view()).toBe('list');
    expect(
      (fixture.nativeElement.querySelector('input[type="search"]') as HTMLInputElement).value,
    ).toBe('Sprint');
    expect(page.query()).toBe('Sprint');
    expect(page.trainingDateFrom()).toBe('2026-11-01');
    expect(page.activeFilterCount()).toBe(3);
    expect(page.selectedGroupIds()).toEqual([1]);
    expect(api.getCalendarMonth).toHaveBeenCalledOnce();
    expect(api.search).toHaveBeenCalledOnce();
  });

  it('applies filters changed in the calendar to the list only when it is shown again', async () => {
    await createPage();
    const page = fixture.componentInstance;
    page.setView('calendar');
    page.onGroupIdsChange([1]);
    page.onGroupIdsChange([2]);
    expect(api.search).toHaveBeenCalledOnce();
    page.setView('list');
    fixture.detectChanges();
    expect(api.search).toHaveBeenCalledTimes(2);
    expect(visibleNames()).toEqual(['Trening wytrzymałościowy']);
  });

  it('loads the next part, keeps the selection and selects only loaded trainings', async () => {
    const many = Array.from({ length: 60 }, (_, index) => ({
      ...trainings[0],
      id: 100 - index,
      name: `T${index}`,
    }));
    await createPage(() => of(many));
    const host = fixture.nativeElement as HTMLElement;
    const more = () => host.querySelector('app-load-more button') as HTMLButtonElement;
    const header = () => host.querySelector('#select-visible-trainings') as HTMLInputElement;
    expect(host.querySelector('.list-count')?.textContent?.trim()).toBe('Pokazano 25 z 60');
    header().click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedIds()).toHaveLength(25);

    api.search.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    more().click();
    fixture.detectChanges();
    expect(host.querySelector('app-load-more [role="alert"]')).toBeTruthy();
    more().click();
    fixture.detectChanges();
    expect(api.search).toHaveBeenLastCalledWith(expect.anything(), 25, 25);
    expect(visibleNames()).toHaveLength(50);
    expect(fixture.componentInstance.selectedIds()).toHaveLength(25);
    expect(header().indeterminate).toBe(true);
    more().click();
    fixture.detectChanges();
    expect(visibleNames()).toHaveLength(60);
    expect(more()).toBeNull();

    fixture.componentInstance.onTrainingDeleted();
    expect(api.search).toHaveBeenLastCalledWith(expect.anything(), 0, 60);
  });

  it('clears a selection that the filters hide', async () => {
    await createPage();
    fixture.componentInstance.selectedIds.set([1, 2]);
    fixture.componentInstance.onGroupIdsChange([99]);
    fixture.detectChanges();
    const clear = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.bulk-actions button'),
    ).find((button) => button.textContent?.trim() === 'Odznacz') as HTMLButtonElement;
    clear.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedIds()).toEqual([]);
    expect(fixture.nativeElement.querySelector('.bulk-actions')).toBeNull();
  });

  it('sends one request while typing, none for reversed dates and replaces an older request', async () => {
    await createPage();
    const page = fixture.componentInstance;
    const slow = new Subject<{ items: TrainingListItem[]; total: number }>();
    api.search.mockReturnValueOnce(slow);
    page.sortBy('NAME');
    fixture.detectChanges();
    expect(visibleNames()).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('.table-surface').getAttribute('aria-busy')).toBe(
      'true',
    );
    page.sortBy('PARTICIPANTS');
    expect(slow.observed).toBe(false);

    vi.useFakeTimers();
    try {
      const requests = api.search.mock.calls.length;
      page.onQueryChange('s');
      page.onQueryChange('sp');
      vi.advanceTimersByTime(300);
      expect(api.search).toHaveBeenCalledTimes(requests + 1);
      expect(api.search.mock.lastCall![0].query).toBe('sp');
      page.trainingDateFrom.set('2026-12-01');
      page.trainingDateTo.set('2026-11-01');
      page.onQueryChange('');
      vi.advanceTimersByTime(300);
      expect(api.search).toHaveBeenCalledTimes(requests + 1);
      expect(page.list.total()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns to the same filters, length and view, and remembers them when left', async () => {
    const filters: TrainingFilters = {
      query: 'tr',
      status: 'PLANNED',
      trainingType: 'TEMPO',
      fromDate: '2026-11-01',
      toDate: '',
      groupIds: [2],
      sort: 'NAME',
      ascending: true,
    };
    const saved = {
      filters,
      rowCount: 75,
      scrollY: 0,
      view: 'list',
      calendarMonth: '2026-11',
      calendarDate: null,
    };
    const restore = vi.spyOn(ListStateService.prototype, 'restore').mockReturnValue(saved);
    const save = vi.spyOn(ListStateService.prototype, 'save');
    await createPage();
    expect(api.search).toHaveBeenCalledExactlyOnceWith(filters, 0, 75);
    expect(
      (fixture.nativeElement.querySelector('input[type="search"]') as HTMLInputElement).value,
    ).toBe('tr');
    fixture.destroy();
    expect(save).toHaveBeenCalledWith('trainings', { ...saved, rowCount: 1 });

    restore.mockReturnValue({ ...saved, view: 'calendar', calendarDate: '2026-11-12' });
    fixture = TestBed.createComponent(TrainingsPage);
    fixture.detectChanges();
    expect(api.getCalendarMonth).toHaveBeenCalledWith('2026-11');
    expect(fixture.componentInstance.selectedCalendarDate()).toBe('2026-11-12');
    expect(api.search).toHaveBeenCalledOnce();
    restore.mockRestore();
    save.mockRestore();
  });

  it('updates Calendar with the existing group, status, and type filters without extra requests', async () => {
    await createPage();
    const page = fixture.componentInstance;
    page.calendarMonth.set('2026-11');
    api.getCalendarMonth.mockReturnValue(
      of([
        ...trainings,
        completedTraining,
        freeTextTraining,
        {
          ...trainings[0],
          id: 5,
          name: 'Undated',
          trainingDate: null,
          trainingGroup: { id: 1, name: 'Sprint' },
          status: 'COMPLETED',
        },
      ]),
    );
    page.setView('calendar');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(
      fixture.nativeElement
        .querySelector('[aria-label^="2026-11-10"] .calendar-day-count')
        ?.textContent?.trim(),
    ).toBe('1');
    page.onGroupIdsChange([1]);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[aria-label^="2026-11-10"] .calendar-day-count'),
    ).toBeNull();
    expect(
      fixture.nativeElement
        .querySelector('[aria-label^="2026-11-12"] .calendar-day-count')
        ?.textContent?.trim(),
    ).toBe('1');

    page.statusFilter.set('COMPLETED');
    page.trainingTypeFilter.set('TEMPO');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[aria-label^="2026-11-12"] .calendar-day-count'),
    ).toBeNull();
    expect(fixture.nativeElement.querySelector('.undated-section a')?.textContent?.trim()).toBe(
      'Undated',
    );
    expect(api.getCalendarMonth).toHaveBeenCalledOnce();
  });

  it('loads one month request on navigation and keeps filter state', async () => {
    await createPage();
    const page = fixture.componentInstance;
    page.calendarMonth.set('2026-11');
    page.selectedGroupIds.set([1]);
    page.statusFilter.set('PLANNED');
    page.trainingTypeFilter.set('TEMPO');
    page.setView('calendar');
    await fixture.whenStable();
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector('[aria-label="Następny miesiąc"]') as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.getCalendarMonth).toHaveBeenCalledTimes(2);
    expect(api.getCalendarMonth).toHaveBeenNthCalledWith(1, '2026-11');
    expect(api.getCalendarMonth).toHaveBeenNthCalledWith(2, '2026-12');
    expect(page.selectedGroupIds()).toEqual([1]);
    expect(page.statusFilter()).toBe('PLANNED');
    expect(page.trainingTypeFilter()).toBe('TEMPO');
  });

  it('updates the selected-day list when a calendar date is clicked', async () => {
    await createPage();
    const page = fixture.componentInstance;
    page.calendarMonth.set('2026-11');
    page.setView('calendar');
    await fixture.whenStable();
    fixture.detectChanges();

    (
      fixture.nativeElement.querySelector('[aria-label^="2026-11-12"]') as HTMLButtonElement
    ).click();
    fixture.detectChanges();

    expect(page.selectedCalendarDate()).toBe('2026-11-12');
    const selectedDay = fixture.nativeElement.querySelector(
      '[aria-labelledby="selected-day-heading"]',
    ) as HTMLElement;
    expect(selectedDay.querySelector('a')?.getAttribute('href')).toBe('/trainings/2');
    expect(selectedDay.textContent).toContain('Sprint');
  });

  it('selects today when it is in the displayed month, otherwise the first day with trainings', async () => {
    await createPage();
    const page = fixture.componentInstance;
    page.calendarMonth.set('2026-11');
    page.setView('calendar');
    await fixture.whenStable();

    const today = new Date();
    const expected = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    expect(page.selectedCalendarDate()).toBe(
      expected.slice(0, 7) === '2026-11' ? expected : '2026-11-10',
    );
  });

  it('refreshes the month data after trainings are imported while Calendar is active', async () => {
    await createPage();
    const page = fixture.componentInstance;
    page.calendarMonth.set('2026-11');
    const importedTraining: TrainingListItem = {
      ...trainings[0],
      id: 5,
      name: 'Nowy trening',
      trainingDate: '2026-11-15',
    };
    api.getCalendarMonth
      .mockReturnValueOnce(of(trainings))
      .mockReturnValueOnce(of([...trainings, importedTraining]));
    page.setView('calendar');
    await fixture.whenStable();
    fixture.detectChanges();

    page.onJsonTrainingsImported({ createdTrainingIds: [5], createdCount: 1 });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.getCalendarMonth).toHaveBeenCalledTimes(2);
    expect(
      fixture.nativeElement
        .querySelector('[aria-label^="2026-11-15"] .calendar-day-count')
        ?.textContent?.trim(),
    ).toBe('1');
  });

  it('shows bulk actions directly above the table only while trainings are selected', async () => {
    await createPage();
    expect(fixture.nativeElement.querySelector('.bulk-actions')).toBeNull();
    const checkbox = fixture.nativeElement.querySelector(
      '[aria-label="Zaznacz trening: Sprint"]',
    ) as HTMLInputElement;
    checkbox.click();
    fixture.detectChanges();
    const actions = fixture.nativeElement.querySelector('.bulk-actions') as HTMLElement;
    expect(actions.textContent).toContain('Zaznaczone: 1');
    expect(actions.textContent).toContain('Akcje');
    expect(actions.nextElementSibling?.classList.contains('table-surface')).toBe(true);

    checkbox.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.bulk-actions')).toBeNull();
  });

  it('selects and deselects visible trainings without changing hidden selections', async () => {
    await createPage();
    const header = fixture.nativeElement.querySelector(
      '#select-visible-trainings',
    ) as HTMLInputElement;
    expect(header.checked).toBe(false);
    expect(header.indeterminate).toBe(false);
    const first = fixture.nativeElement.querySelector(
      '[aria-label="Zaznacz trening: Sprint"]',
    ) as HTMLInputElement;
    first.click();
    fixture.detectChanges();
    expect(header.indeterminate).toBe(true);
    header.click();
    fixture.detectChanges();
    expect([...fixture.componentInstance.selectedIds()].sort()).toEqual([1, 2]);
    expect(header.checked).toBe(true);
    expect(header.indeterminate).toBe(false);
    await setSearch('ŚREDNI');
    expect(header.checked).toBe(true);
    header.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedIds()).toEqual([2]);
    expect(header.checked).toBe(false);
    expect(header.indeterminate).toBe(false);
    await setSearch('');
    expect(header.indeterminate).toBe(true);
    header.click();
    fixture.detectChanges();
    expect([...fixture.componentInstance.selectedIds()].sort()).toEqual([1, 2]);
    fixture.componentInstance.actionsOpen.set(true);
    header.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedIds()).toEqual([]);
    expect(fixture.componentInstance.actionsOpen()).toBe(false);
    expect(fixture.nativeElement.querySelector('.bulk-actions')).toBeNull();
  });

  it('offers selection only for visible trainings and never for imports', async () => {
    await createPage(
      () => of(trainings),
      true,
      () => of([pendingImport]),
    );
    const header = () =>
      fixture.nativeElement.querySelector('#select-visible-trainings') as HTMLInputElement | null;
    await setSearch('no matching training');
    fixture.detectChanges();
    expect(header()).toBeNull();
    await setSearch('');
    fixture.detectChanges();
    header()!.click();
    fixture.detectChanges();
    expect([...fixture.componentInstance.selectedIds()].sort()).toEqual([1, 2]);
    expect(fixture.nativeElement.querySelector('.import-row input[type="checkbox"]')).toBeNull();
  });

  it('hides the table but keeps the selection when trainings cannot be loaded', async () => {
    await createPage(
      () => of(trainings),
      true,
      () => of([pendingImport]),
    );
    const page = fixture.componentInstance;
    const header = () =>
      fixture.nativeElement.querySelector('#select-visible-trainings') as HTMLInputElement | null;
    page.selectedIds.set([1, 2]);
    fixture.detectChanges();
    expect(header()!.checked).toBe(true);

    api.search.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    page.retry();
    fixture.detectChanges();
    expect(header()).toBeNull();
    expect(fixture.nativeElement.querySelector('.import-row')).toBeTruthy();

    page.retry();
    fixture.detectChanges();
    expect(page.selectedIds()).toEqual([1, 2]);
    expect(header()!.checked).toBe(true);
  });

  it('retains hidden selections and completes only after an explicit action', async () => {
    await createPage();
    const first = fixture.nativeElement.querySelector(
      '[aria-label="Zaznacz trening: Sprint"]',
    ) as HTMLInputElement;
    first.click();
    fixture.detectChanges();
    await setSearch('ŚREDNI');
    expect(fixture.componentInstance.selectedIds()).toEqual([2]);
    expect(fixture.nativeElement.textContent).toContain('Zaznaczone: 1');
    await setSearch('nieznany');
    expect(fixture.nativeElement.querySelector('.bulk-actions')).toBeTruthy();
    expect(api.bulkComplete).not.toHaveBeenCalled();
    api.bulkComplete.mockReturnValue(
      of({ completedIds: [], alreadyCompletedIds: [], skippedUndatedIds: [2] }),
    );
    fixture.componentInstance.completeSelected();
    fixture.detectChanges();
    expect(api.bulkComplete).toHaveBeenCalledWith([2]);
    expect(fixture.componentInstance.selectedIds()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('Bez daty, pominięto: Sprint');
  });

  it('does not expose write actions to athletes', async () => {
    await createPage();
    const auth = TestBed.inject(AuthService);
    auth.currentUser.set({
      authenticated: true,
      userId: 2,
      username: 'athlete',
      firstName: null,
      lastName: null,
      roles: ['ATHLETE'],
      athleteId: 1,
    });
    fixture.componentInstance.selectedIds.set([1]);
    fixture.componentInstance.actionsOpen.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Drukuj');
    expect(fixture.nativeElement.querySelector('.bulk-delete-button')).toBeNull();
    expect(fixture.nativeElement.querySelector('tbody app-row-menu')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Oznacz jako zakończony');
    expect(fixture.nativeElement.textContent).not.toContain('Eksportuj do JSON');
    expect(fixture.nativeElement.querySelector('.page-actions app-row-menu')).toBeNull();
  });

  it('offers per-training deletion to trainers but never in the bulk menu', async () => {
    await createPage();
    const auth = TestBed.inject(AuthService);
    for (const roles of [['COACH'], ['ADMIN', 'COACH']] satisfies UserRole[][]) {
      auth.currentUser.set({
        authenticated: true,
        userId: 1,
        username: 'staff',
        firstName: null,
        lastName: null,
        roles,
        athleteId: null,
      });
      fixture.componentInstance.selectedIds.set([1, 2]);
      fixture.componentInstance.actionsOpen.set(true);
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll('tbody app-row-menu')).toHaveLength(2);
      expect(fixture.nativeElement.querySelector('.bulk-menu')?.textContent).not.toContain('Usuń');
      expect(fixture.nativeElement.querySelector('.bulk-menu')?.textContent).toContain('Drukuj');
      expect(fixture.nativeElement.querySelector('.bulk-menu')?.textContent).toContain(
        'Eksportuj do JSON',
      );
      expect(fixture.nativeElement.querySelector('.bulk-menu')?.textContent).toContain(
        'Oznacz jako zakończony',
      );
    }
  });

  it('exports the current selected IDs from the staff bulk menu', async () => {
    await createPage();
    const createObjectURL = vi.fn(() => 'blob:training-export');
    const revokeObjectURL = vi.fn();
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const page = fixture.componentInstance;
    page.selectedIds.set([2, 1]);
    page.actionsOpen.set(true);
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll(
      'button',
    ) as NodeListOf<HTMLButtonElement>;
    const exportButton = Array.from(buttons).find((button) =>
      button.textContent?.includes('Eksportuj do JSON'),
    );
    expect(exportButton).toBeDefined();
    exportButton?.click();
    fixture.detectChanges();

    expect(api.exportJson).toHaveBeenCalledWith([2, 1]);
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:training-export');
    expect(page.successMessage()).toContain('Wyeksportowano treningi: 2');
    anchorClick.mockRestore();
    vi.unstubAllGlobals();
  });

  it('keeps JSON import separate from selected-items bulk actions', async () => {
    await createPage();
    const importMenu = fixture.nativeElement.querySelector(
      '.page-actions app-row-menu',
    ) as HTMLElement;
    importMenu.querySelector('button')!.click();
    fixture.detectChanges();
    expect(importMenu.textContent).toContain('Z pliku JSON');
    expect(fixture.nativeElement.querySelector('.bulk-actions')).toBeNull();
    expect(importMenu.textContent).toContain('Ze zdjęcia');
  });

  it('sorts undated sessions first and excludes them from date ranges', async () => {
    const undated: TrainingListItem = {
      ...trainings[0],
      id: 8,
      name: 'Bez terminu',
      trainingDate: null,
    };
    await createPage(() => of([...trainings, undated]));
    const page = fixture.componentInstance;
    expect(page.list.items()[0].id).toBe(8);
    expect(fixture.nativeElement.textContent).toContain('Bez daty');
    page.sortBy('DATE');
    expect(page.list.items()[0].id).toBe(8);
    page.trainingDateFrom.set('2026-11-01');
    page.retry();
    expect(page.list.items().some((training) => training.id === 8)).toBe(false);
  });

  it('shows loading while the API request is pending', async () => {
    const response = new Subject<TrainingListItem[]>();
    await createPage(() => response, false);

    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain(
      'Ładowanie',
    );
    response.next(trainings);
    response.complete();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(visibleNames()).toHaveLength(2);
  });

  it('shows the empty state when the API returns no trainings', async () => {
    await createPage(() => of([]));

    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain(
      'Brak treningów do wyświetlenia',
    );
  });

  it('shows an error and retries the list request', async () => {
    let attempt = 0;
    await createPage(() => {
      attempt += 1;
      return attempt === 1
        ? throwError(() => new HttpErrorResponse({ status: 500 }))
        : of(trainings);
    });

    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain(
      'Nie udało się pobrać listy treningów',
    );
    (fixture.nativeElement.querySelector('.retry-button') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.search).toHaveBeenCalledTimes(2);
    expect(visibleNames()).toHaveLength(2);
  });

  it('displays response fields, including a zero participant count, in newest-first order', async () => {
    await createPage();
    const region = fixture.nativeElement.querySelector(
      '.table-surface[role="region"]',
    ) as HTMLElement;
    expect(region.getAttribute('aria-label')).toBe('Lista treningów');
    expect(region.getAttribute('tabindex')).toBe('0');

    expect(visibleNames()).toEqual(['Sprint', 'Trening wytrzymałościowy']);
    expect(fixture.nativeElement.textContent).toContain('Średni dystans');
    expect(fixture.nativeElement.textContent).toContain('12.11.2026');
    expect(fixture.nativeElement.textContent).toContain('0');
    expect(fixture.nativeElement.querySelector('a[href="/trainings/2"]')).toBeTruthy();
    openRowMenu();
    expect(
      fixture.nativeElement.querySelector('a[href="/trainings/2/edit"]')?.textContent,
    ).toContain('Edytuj');
    expect(
      fixture.nativeElement.querySelector('a[href="/trainings/2/complete"]')?.textContent,
    ).toContain('Uzupełnij');
    expect(fixture.nativeElement.querySelector('a[href="/trainings/new"]')?.textContent).toContain(
      'Dodaj trening',
    );
  });

  it('shows all statuses by default and filters planned and completed trainings', async () => {
    await createPage(() => of([...trainings, completedTraining]));

    expect(visibleNames()).toHaveLength(3);
    const badges = [...fixture.nativeElement.querySelectorAll('.status-badge')] as HTMLElement[];
    expect(
      badges.some(
        (badge) =>
          badge.textContent.trim() === 'Planowany' &&
          !badge.classList.contains('status-badge--completed'),
      ),
    ).toBe(true);
    expect(
      badges.some(
        (badge) =>
          badge.textContent.trim() === 'Zakończony' &&
          badge.classList.contains('status-badge--completed'),
      ),
    ).toBe(true);

    const statusFilter = fixture.nativeElement.querySelector(
      '[aria-label="Filtruj według statusu"]',
    ) as HTMLSelectElement;
    statusFilter.value = 'COMPLETED';
    statusFilter.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(visibleNames()).toEqual(['Trening techniczny']);
    expect(fixture.nativeElement.querySelector('.status-badge')?.textContent.trim()).toBe(
      'Zakończony',
    );
    openRowMenu();
    expect(fixture.nativeElement.querySelector('.edit-training-link')).toBeTruthy();
    const completeLink = fixture.nativeElement.querySelector(
      '.complete-training-link',
    ) as HTMLElement;
    expect(completeLink.textContent).toBe('Popraw wyniki');
    expect(completeLink.classList).toContain('button--secondary');
    expect(fixture.nativeElement.querySelector('.delete-training-button')).toBeTruthy();

    statusFilter.value = 'PLANNED';
    statusFilter.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(visibleNames()).toHaveLength(2);

    statusFilter.value = '';
    statusFilter.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(visibleNames()).toHaveLength(3);
  });

  it('displays both training types and filters the unified diary by type', async () => {
    await createPage(() => of([...trainings, freeTextTraining]));

    expect(visibleNames()).toHaveLength(3);
    expect(fixture.nativeElement.textContent).toContain('Trening ogólny');
    const typeFilter = fixture.nativeElement.querySelector(
      '[aria-label="Filtruj według rodzaju treningu"]',
    ) as HTMLSelectElement;
    typeFilter.value = 'FREE_TEXT';
    typeFilter.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(visibleNames()).toEqual(['Trening techniczny']);
    expect(fixture.nativeElement.querySelector('.edit-training-link')?.getAttribute('href')).toBe(
      '/trainings/4/free-text/edit',
    );
    expect(fixture.nativeElement.querySelector('.complete-training-link')).toBeNull();
    expect(
      fixture.nativeElement.querySelector('[data-label="Uczestnicy"]')?.textContent?.trim(),
    ).toBe('—');

    typeFilter.value = '';
    typeFilter.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(visibleNames()).toHaveLength(3);
  });

  it('requires explicit confirmation and leaves a training unchanged when cancelled', async () => {
    await createPage(() => of([...trainings, completedTraining]));
    const statusFilter = fixture.nativeElement.querySelector(
      '[aria-label="Filtruj według statusu"]',
    ) as HTMLSelectElement;
    statusFilter.value = 'COMPLETED';
    statusFilter.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    openRowMenu();
    (fixture.nativeElement.querySelector('.delete-training-button') as HTMLButtonElement).click();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('app-training-delete-confirmation');
    expect(dialog.textContent).toContain('trwale usunąć');
    expect(dialog.textContent).toContain(completedTraining.name);
    expect(dialog.textContent).toContain('wszystkie zapisane wyniki');
    expect(dialog.textContent).toContain('nie można cofnąć');
    (dialog.querySelector('.button--secondary') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-training-delete-confirmation')).toBeNull();
    expect(api.deleteTraining).not.toHaveBeenCalled();
    expect(visibleNames()).toEqual(['Trening techniczny']);
  });

  it('deletes only after explicit confirmation and removes the training from the list', async () => {
    let remaining = [...trainings, completedTraining];
    await createPage(() => of(remaining));
    api.deleteTraining.mockImplementation(() => {
      remaining = trainings;
      return of(void 0);
    });
    const statusFilter = fixture.nativeElement.querySelector(
      '[aria-label="Filtruj według statusu"]',
    ) as HTMLSelectElement;
    statusFilter.value = 'COMPLETED';
    statusFilter.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    fixture.componentInstance.selectedIds.set([trainings[0].id, completedTraining.id]);
    openRowMenu();
    (fixture.nativeElement.querySelector('.delete-training-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector(
        'app-training-delete-confirmation .button--danger',
      ) as HTMLButtonElement
    ).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.deleteTraining).toHaveBeenCalledWith(completedTraining.id);
    expect(fixture.componentInstance.selectedIds()).toEqual([trainings[0].id]);
    expect(
      fixture.componentInstance.list
        .items()
        .some((training) => training.id === completedTraining.id),
    ).toBe(false);
    expect(visibleNames()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('Trening został trwale usunięty.');
  });

  it('keeps the training visible and allows retry after a delete API failure', async () => {
    let remaining = trainings;
    const deleteTraining = vi
      .fn()
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 404 })))
      .mockImplementationOnce(() => {
        remaining = [trainings[0]];
        return of(void 0);
      });
    await createPage(() => of(remaining), true);
    api.deleteTraining = deleteTraining;
    fixture.componentInstance.openDeletionConfirmation(trainings[1]);
    fixture.detectChanges();
    const confirmButton = fixture.nativeElement.querySelector(
      'app-training-delete-confirmation .button--danger',
    ) as HTMLButtonElement;
    confirmButton.click();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-training-delete-confirmation')).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain(
      'Nie znaleziono treningu lub brak dostępu.',
    );
    expect(visibleNames()).toHaveLength(2);

    confirmButton.click();
    fixture.detectChanges();
    expect(deleteTraining).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('app-training-delete-confirmation')).toBeNull();
    expect(visibleNames()).toEqual(['Trening wytrzymałościowy']);
  });

  it('prevents duplicate deletion submissions while the request is pending', async () => {
    const response = new Subject<void>();
    await createPage();
    api.deleteTraining.mockReturnValue(response.asObservable());
    fixture.componentInstance.selectedIds.set([2]);
    fixture.componentInstance.openDeletionConfirmation(trainings[1]);
    fixture.detectChanges();
    const confirmButton = fixture.nativeElement.querySelector(
      'app-training-delete-confirmation .button--danger',
    ) as HTMLButtonElement;
    confirmButton.click();
    confirmButton.click();
    fixture.detectChanges();

    expect(api.deleteTraining).toHaveBeenCalledTimes(1);
    expect(confirmButton.disabled).toBe(true);
    expect(fixture.componentInstance.list.items()).toHaveLength(2);

    response.next();
    response.complete();
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedIds()).toHaveLength(0);
  });

  it('searches by training name or group and filters by date range', async () => {
    await createPage();
    await setSearch('  ŚREDNI  ');

    expect(visibleNames()).toEqual(['Trening wytrzymałościowy']);

    await setSearch('');
    const from = fixture.nativeElement.querySelector(
      '[aria-label="Data treningu od"]',
    ) as HTMLInputElement;
    from.value = '2026-11-11';
    from.dispatchEvent(new Event('input'));
    const to = fixture.nativeElement.querySelector(
      '[aria-label="Data treningu do"]',
    ) as HTMLInputElement;
    to.value = '2026-11-12';
    to.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(api.search.mock.lastCall![0].toDate).toBe('2026-11-12'));
    fixture.detectChanges();

    expect(visibleNames()).toEqual(['Sprint']);
  });

  it('filters by multiple selected training groups', async () => {
    await createPage();

    const groupFilter = fixture.nativeElement.querySelector('app-multi-select-dropdown');
    (groupFilter.querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const checkbox = groupFilter.querySelector('input[type="checkbox"]') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(visibleNames()).toEqual(['Sprint']);
    expect(groupFilter.textContent).toContain('Sprint');
  });

  it('provides sort controls for the returned training data', async () => {
    await createPage();

    const dateSort = Array.from(fixture.nativeElement.querySelectorAll('thead th button')).find(
      (button) => (button as HTMLButtonElement).textContent?.includes('Data'),
    ) as HTMLButtonElement;
    dateSort.click();
    fixture.detectChanges();

    expect(visibleNames()).toEqual(['Trening wytrzymałościowy', 'Sprint']);
    expect(dateSort.closest('th')?.getAttribute('aria-sort')).toBe('ascending');
  });

  it('starts with the status given in the address', async () => {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { queryParamMap: convertToParamMap({ status: 'PLANNED' }) } },
    });
    await createPage();
    expect(fixture.componentInstance.statusFilter()).toBe('PLANNED');
    expect(
      fixture.componentInstance.list.items().every((training) => training.status === 'PLANNED'),
    ).toBe(true);
  });

  it('shows imports in their own section even when training filters exclude all trainings', async () => {
    const review = {
      ...pendingImport,
      id: 22,
      status: 'REVIEW_REQUIRED' as const,
      name: 'Rozpoznany trening',
      trainingDate: '2026-11-11',
    };
    await createPage(
      () => of(trainings),
      true,
      () => of([review, pendingImport]),
    );
    await setSearch('nieznany');
    expect(fixture.nativeElement.querySelector('tbody tr')).toBeNull();
    expect(fixture.nativeElement.querySelector('#imports-heading').textContent.trim()).toBe(
      'Do weryfikacji (1)',
    );
    const rows = fixture.nativeElement.querySelectorAll('.import-row') as NodeListOf<HTMLElement>;
    expect(rows).toHaveLength(2);
    expect(rows[0].querySelector('.status-badge--warning')).toBeTruthy();
    expect(rows[0].textContent).toContain('Rozpoznany trening');
    expect(rows[0].textContent).toContain('Zweryfikuj import');
    expect(rows[0].querySelector('a')?.getAttribute('href')).toContain(
      '/training-imports/22/review',
    );
    expect(rows[1].textContent).toContain('Możliwy duplikat');
    expect(rows[1].textContent).toContain('Oczekuje na przetworzenie');
  });

  it('shows the import section only when there are imports and puts those waiting for a person first', async () => {
    await createPage(
      () => of(trainings),
      true,
      () => of([]),
    );
    expect(fixture.nativeElement.querySelector('.import-section')).toBeNull();

    fixture.componentInstance.imports.set([pendingImport]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#imports-heading').textContent.trim()).toBe(
      'Importy w toku',
    );

    fixture.componentInstance.imports.set([
      pendingImport,
      { ...pendingImport, id: 30, status: 'FAILED' },
    ]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#imports-heading').textContent.trim()).toBe(
      'Do weryfikacji (1)',
    );
    const first = fixture.nativeElement.querySelector('.import-row') as HTMLElement;
    expect(first.textContent).toContain('Import nr 30');
    expect(first.querySelector('.status-badge--error')).toBeTruthy();
  });

  it('keeps training actions inside table cells with separate button containers', async () => {
    const review = { ...pendingImport, status: 'REVIEW_REQUIRED' as const };
    await createPage(
      () => of(trainings),
      true,
      () => of([review]),
    );
    expect(fixture.nativeElement.querySelector('.import-row a.button')).toBeTruthy();

    const cells = fixture.nativeElement.querySelectorAll(
      'td.training-actions',
    ) as NodeListOf<HTMLTableCellElement>;
    expect(cells.length).toBeGreaterThan(1);
    for (const cell of cells) {
      expect(cell.querySelector(':scope > .training-action-buttons')).toBeTruthy();
    }
    expect(cells[0].querySelectorAll('.training-action-buttons .button')).toHaveLength(1);
    expect(cells[0].querySelector('.training-action-buttons app-row-menu')).toBeTruthy();
  });

  it('refreshes only imports every five seconds until processing finishes', async () => {
    vi.useFakeTimers();
    try {
      let request = 0;
      await createPage(
        () => of(trainings),
        false,
        () => {
          request++;
          return of(
            request === 1 ? [pendingImport] : [{ ...pendingImport, status: 'REVIEW_REQUIRED' }],
          );
        },
      );
      expect(importsApi.getActive).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(4999);
      expect(importsApi.getActive).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      fixture.detectChanges();
      expect(importsApi.getActive).toHaveBeenCalledTimes(2);
      expect(api.search).toHaveBeenCalledOnce();
      expect(fixture.nativeElement.textContent).toContain('Wymaga weryfikacji');
      await vi.advanceTimersByTimeAsync(10000);
      expect(importsApi.getActive).toHaveBeenCalledTimes(2);
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });

  it('continues polling failed imports with an automatic retry and stops on destruction', async () => {
    vi.useFakeTimers();
    try {
      await createPage(
        () => of(trainings),
        false,
        () =>
          of([
            {
              ...pendingImport,
              status: 'FAILED',
              nextRetryAt: '2026-11-12T10:00:30Z',
            },
          ]),
      );
      await vi.advanceTimersByTimeAsync(5000);
      expect(importsApi.getActive).toHaveBeenCalledTimes(2);
      fixture.destroy();
      await vi.advanceTimersByTimeAsync(10000);
      expect(importsApi.getActive).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves rows after a refresh error and retries the failed fetch without overlapping', async () => {
    vi.useFakeTimers();
    try {
      const request = new Subject<TrainingImportListItem[]>();
      let call = 0;
      await createPage(
        () => of(trainings),
        false,
        () => {
          call++;
          return call === 1 ? of([pendingImport]) : request;
        },
      );
      await vi.advanceTimersByTimeAsync(5000);
      fixture.componentInstance.refreshImports();
      expect(importsApi.getActive).toHaveBeenCalledTimes(2);
      request.error(new HttpErrorResponse({ status: 500 }));
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Import nr 21');
      expect(fixture.nativeElement.textContent).toContain(
        'Nie udało się pobrać importów treningów.',
      );
      expect(importsApi.getActive).toHaveBeenCalledTimes(3);
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });

  it('retries failed imports once while pending and refreshes the list on success', async () => {
    const failed = {
      ...pendingImport,
      status: 'FAILED' as const,
      failureMessage: 'Bezpieczny błąd',
    };
    const retry = new Subject<TrainingImportStatusResponse>();
    await createPage(
      () => of(trainings),
      true,
      () => of([failed]),
    );
    importsApi.retry.mockReturnValue(retry);
    const button = fixture.nativeElement.querySelector('.import-row button') as HTMLButtonElement;
    expect(fixture.nativeElement.textContent).toContain('Bezpieczny błąd');
    button.click();
    button.click();
    fixture.detectChanges();
    expect(importsApi.retry).toHaveBeenCalledOnce();
    expect(importsApi.retry).toHaveBeenCalledWith(21);
    expect(button.disabled).toBe(true);
    retry.next({
      id: 21,
      trainingGroupId: 1,
      status: 'PROCESSING',
      nextRetryAt: null,
      createdAt: pendingImport.createdAt,
      possibleDuplicate: true,
      latestAttempt: null,
    });
    retry.complete();
    expect(importsApi.getActive).toHaveBeenCalledTimes(2);
  });

  it('rejects a failed import only after confirmation and removes it from the list', async () => {
    const failed = { ...pendingImport, status: 'FAILED' as const };
    let calls = 0;
    await createPage(
      () => of(trainings),
      true,
      () => of(calls++ === 0 ? [failed] : []),
    );
    const click = (text: string, root = fixture.nativeElement as HTMLElement) => {
      (
        Array.from(root.querySelectorAll('button')).find(
          (item) => item.textContent?.trim() === text,
        ) as HTMLButtonElement
      ).click();
      fixture.detectChanges();
    };
    const dialog = () =>
      fixture.nativeElement.querySelector('app-training-import-reject-confirmation') as HTMLElement;
    const openImportMenu = () => {
      (
        fixture.nativeElement.querySelector('.import-row app-row-menu button') as HTMLButtonElement
      ).click();
      fixture.detectChanges();
    };

    openImportMenu();
    click('Odrzuć import');
    expect(importsApi.reject).not.toHaveBeenCalled();
    click('Anuluj', dialog());
    expect(dialog()).toBeNull();
    openImportMenu();
    click('Odrzuć import');
    importsApi.reject.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })));
    click('Odrzuć import', dialog());
    expect(dialog().textContent).toContain('Nie udało się odrzucić importu.');
    click('Odrzuć import', dialog());

    expect(importsApi.reject).toHaveBeenLastCalledWith(21);
    expect(dialog()).toBeNull();
    expect(fixture.nativeElement.querySelector('.import-row')).toBeNull();
  });

  it('keeps a failed import and displays an error if its retry fails', async () => {
    const failed = {
      ...pendingImport,
      status: 'FAILED' as const,
      failureMessage: 'Bezpieczny błąd',
    };
    await createPage(
      () => of(trainings),
      true,
      () => of([failed]),
    );
    importsApi.retry.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    (fixture.nativeElement.querySelector('.import-row button') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Nie udało się ponowić przetwarzania.');
    expect(fixture.nativeElement.textContent).toContain('Bezpieczny błąd');
    expect(
      (fixture.nativeElement.querySelector('.import-row button') as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(importsApi.getActive).toHaveBeenCalledOnce();
  });

  it('keeps polling after retry succeeds even when the immediate refresh fails', async () => {
    vi.useFakeTimers();
    try {
      let request = 0;
      const failed = { ...pendingImport, status: 'FAILED' as const };
      await createPage(
        () => of(trainings),
        false,
        () => {
          request++;
          if (request === 2) return throwError(() => new HttpErrorResponse({ status: 500 }));
          return of(request === 1 ? [failed] : [{ ...pendingImport, status: 'PROCESSING' }]);
        },
      );
      importsApi.retry.mockReturnValue(
        of({
          id: 21,
          trainingGroupId: 1,
          status: 'PROCESSING',
          nextRetryAt: null,
          createdAt: pendingImport.createdAt,
          possibleDuplicate: true,
          latestAttempt: null,
        }),
      );
      fixture.componentInstance.retryImport(failed);
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Przetwarzanie');
      expect(fixture.nativeElement.textContent).toContain(
        'Nie udało się pobrać importów treningów.',
      );
      await vi.advanceTimersByTimeAsync(5000);
      expect(importsApi.getActive).toHaveBeenCalledTimes(3);
    } finally {
      fixture.destroy();
      vi.useRealTimers();
    }
  });

  it('refreshes imports after upload without navigating away', async () => {
    await createPage();
    fixture.componentInstance.onTrainingImportUploaded({
      id: 21,
      trainingGroupId: 1,
      status: 'PENDING',
      possibleDuplicate: true,
    });
    fixture.detectChanges();
    expect(importsApi.getActive).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('Możliwy duplikat');
  });

  it('gives administrators a read-only list with printing and export', async () => {
    await createPage();
    const page = fixture.componentInstance;
    TestBed.inject(AuthService).currentUser.set({
      authenticated: true,
      userId: 1,
      username: 'admin',
      firstName: null,
      lastName: null,
      roles: ['ADMIN'],
      athleteId: null,
    });
    api.search.mockReturnValue(
      of({ items: trainings.map((item) => ({ ...item, canManage: false })), total: 2 }),
    );
    page.retry();
    page.selectedIds.set([1]);
    page.actionsOpen.set(true);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('tbody app-row-menu')).toBeNull();
    expect(host.querySelector('.edit-training-link')).toBeNull();
    expect(host.textContent).not.toContain('Dodaj trening');
    expect(host.querySelector('.bulk-menu')?.textContent).toContain('Drukuj');
    expect(host.querySelector('.bulk-menu')?.textContent).toContain('Eksportuj do JSON');
    expect(host.querySelector('.bulk-menu')?.textContent).not.toContain('Oznacz jako zakończony');
  });

  it('completes only the selected trainings the user may manage', async () => {
    await createPage();
    const page = fixture.componentInstance;
    api.search.mockReturnValue(
      of({ items: trainings.map((item) => ({ ...item, canManage: item.id === 1 })), total: 2 }),
    );
    page.retry();
    page.selectedIds.set([1, 2]);
    page.completeSelected();
    expect(api.bulkComplete).toHaveBeenCalledWith([1]);
    expect(page.successMessage()).toContain('Pominięto treningi innych trenerów: 1.');
  });
});
