import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { TrainingGroupsApiService } from '../training-groups/training-groups-api.service';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TestsApiService } from '../tests/tests-api.service';
import { DashboardPage } from './dashboard.page';
import { TestingSessionsApiService } from '../testing-sessions/testing-sessions-api.service';
import { TrainingImportsApiService } from '../training-imports/training-imports-api.service';
import { TrainingsApiService } from '../trainings/trainings-api.service';
import { StatisticsApiService } from './statistics-api.service';
import { ClubRecords, DashboardOverview } from './statistics.model';

const overview: DashboardOverview = {
  activeAthleteCount: 3,
  availableTests: [
    { id: 8, name: 'Bieg 100 m', category: 'TIME', unit: 's', active: false },
    { id: 9, name: 'Skok w dal', category: 'DISTANCE', unit: 'm', active: true },
  ],
  availableSeasons: [2025, 2024],
  recentResults: [
    {
      id: 44,
      resultDate: '2025-06-12',
      athleteId: 5,
      athleteName: 'Anna Kowalska',
      testId: 8,
      testName: 'Bieg 100 m',
      value: 12.34,
      unit: 's',
      type: 'COMPETITION',
    },
  ],
};

const records = (testId: number): ClubRecords => ({
  testId,
  season: null,
  FEMALE: [
    {
      place: 1,
      athleteId: 5,
      athleteName: 'Anna Kowalska',
      value: 12.34,
      unit: 's',
      resultDate: '2025-06-12',
    },
  ],
  MALE: [],
});

describe('DashboardPage', () => {
  let statistics: {
    getDashboardOverview: ReturnType<typeof vi.fn>;
    getClubRecords: ReturnType<typeof vi.fn>;
  };
  let athletesApi: { getTrainable: ReturnType<typeof vi.fn> };
  let testsApi: { getAll: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    statistics = {
      getDashboardOverview: vi.fn(() => of(overview)),
      getClubRecords: vi.fn((testId: number) => of(records(testId))),
    };
    athletesApi = { getTrainable: vi.fn(() => of([])) };
    testsApi = { getAll: vi.fn(() => of([])) };
    TestBed.configureTestingModule({
      imports: [DashboardPage],
      providers: [
        { provide: StatisticsApiService, useValue: statistics },
        { provide: AthletesApiService, useValue: athletesApi },
        { provide: TestsApiService, useValue: testsApi },
        {
          provide: TrainingsApiService,
          useValue: { getDue: () => of({ today: [], overdue: [], overdueCount: 0 }) },
        },
        { provide: TrainingImportsApiService, useValue: { getActive: () => of([]) } },
        { provide: TestingSessionsApiService, useValue: { running: () => of([]) } },
        provideRouter([]),
      ],
    });
  });

  it('loads the overview, selects its first test and renders returned values', () => {
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();

    expect(statistics.getDashboardOverview).toHaveBeenCalledTimes(1);
    expect(statistics.getClubRecords).toHaveBeenCalledWith(8, null, []);
    expect(fixture.nativeElement.textContent).toContain('Aktywni zawodnicy');
    expect(fixture.nativeElement.textContent).toContain('Anna Kowalska');
    expect(fixture.nativeElement.querySelectorAll('.record-card table thead th').length).toBe(8);
    const tableRegions = fixture.nativeElement.querySelectorAll(
      '.table-scroll[role="region"][tabindex="0"]',
    ) as NodeListOf<HTMLElement>;
    expect([...tableRegions].map((region) => region.getAttribute('aria-label'))).toEqual([
      'Ranking kobiet',
      'Ranking mężczyzn',
      'Ostatnie wyniki',
    ]);
    const recent = fixture.nativeElement.querySelectorAll(
      '.recent-section th',
    ) as NodeListOf<HTMLElement>;
    expect([...recent].map((cell) => cell.textContent)).toEqual([
      'Data',
      'Zawodnik',
      'Wynik',
      'Test',
    ]);
    expect(fixture.nativeElement.querySelector('app-result-form-modal')).toBeNull();
  });

  it('requests records with the selected test and season, omitting season for all time', () => {
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();

    const testInput = fixture.nativeElement.querySelector('#dashboard-test') as HTMLInputElement;
    testInput.value = 'skok';
    testInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const options = fixture.nativeElement.querySelectorAll('app-searchable-select [role="option"]');
    expect(options).toHaveLength(1);
    (options[0] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(statistics.getClubRecords).toHaveBeenLastCalledWith(9, null, []);

    const seasonSelect = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    seasonSelect.value = '2024';
    seasonSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(statistics.getClubRecords).toHaveBeenLastCalledWith(9, 2024, []);
  });

  it('preserves valid test and season selections when refreshing the overview', () => {
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    fixture.componentInstance.selectedTestId.set('9');
    fixture.componentInstance.selectedSeason.set('2024');

    fixture.componentInstance.refreshOverview();

    expect(fixture.componentInstance.selectedTestId()).toBe('9');
    expect(fixture.componentInstance.selectedSeason()).toBe('2024');
    expect(statistics.getClubRecords).toHaveBeenLastCalledWith(9, 2024, []);
  });

  it('ignores stale record responses after the selection changes', () => {
    const first = new Subject<ClubRecords>();
    const latest = new Subject<ClubRecords>();
    statistics.getClubRecords.mockReturnValueOnce(first).mockReturnValueOnce(latest);
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();

    const testInput = fixture.nativeElement.querySelector('#dashboard-test') as HTMLInputElement;
    testInput.value = 'skok';
    testInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (
      fixture.nativeElement.querySelector('[role="option"][data-value="9"]') as HTMLButtonElement
    ).click();
    latest.next(records(9));
    first.next(records(8));
    fixture.detectChanges();

    expect(fixture.componentInstance.records()?.testId).toBe(9);
  });

  it('does not request records when no tests are available', () => {
    statistics.getDashboardOverview.mockReturnValue(
      of({
        activeAthleteCount: 0,
        availableTests: [],
        availableSeasons: [],
        recentResults: [],
      }),
    );
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    expect(statistics.getClubRecords).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Brak testów z zarejestrowanymi wynikami.');
  });

  it('shows a useful error when records cannot be loaded and allows retry', () => {
    statistics.getClubRecords.mockReturnValue(
      throwError(() => new HttpErrorResponse({ status: 500 })),
    );
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    expect(fixture.componentInstance.recordsError()).toContain('Nie udało się pobrać rekordów');
    expect(fixture.componentInstance.records()).toBeNull();
    fixture.componentInstance.retryRecords();
    expect(statistics.getClubRecords).toHaveBeenCalledTimes(2);
  });

  it('opens the existing athlete form without requesting result lookups', () => {
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    fixture.componentInstance.openAthleteForm();
    fixture.detectChanges();
    expect(fixture.componentInstance.isAthleteFormOpen()).toBe(true);
    expect(athletesApi.getTrainable).not.toHaveBeenCalled();
    expect(testsApi.getAll).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('app-athlete-form-modal')).toBeTruthy();
  });

  it('loads athlete and test choices once and opens the existing result forms', () => {
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();

    fixture.componentInstance.openResultForm();
    fixture.detectChanges();
    expect(athletesApi.getTrainable).toHaveBeenCalledTimes(1);
    expect(testsApi.getAll).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.isResultFormOpen()).toBe(true);

    fixture.componentInstance.closeResultForm();
    fixture.componentInstance.openMultipleResultForm();
    fixture.detectChanges();
    expect(athletesApi.getTrainable).toHaveBeenCalledTimes(1);
    expect(testsApi.getAll).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.isMultipleResultFormOpen()).toBe(true);
  });

  it('refreshes overview and records after successful result creation', () => {
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    fixture.componentInstance.onResultCreated({
      id: 45,
      athleteId: 5,
      testId: 8,
      resultDate: '2025-06-13',
      value: 12.2,
      type: 'TRAINING',
      testName: 'Bieg',
      unit: 's',
    });
    expect(statistics.getDashboardOverview).toHaveBeenCalledTimes(2);
    expect(statistics.getClubRecords).toHaveBeenCalledTimes(2);
  });

  it('shows the overview when the group list cannot be loaded', () => {
    TestBed.overrideProvider(AuthService, {
      useValue: { currentUser: signal({ roles: ['COACH'] }) },
    });
    TestBed.overrideProvider(TrainingGroupsApiService, {
      useValue: { getAccessible: () => throwError(() => new HttpErrorResponse({ status: 500 })) },
    });
    const fixture = TestBed.createComponent(DashboardPage);
    fixture.detectChanges();
    expect(statistics.getDashboardOverview).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.textContent).toContain('Anna Kowalska');
  });
});
