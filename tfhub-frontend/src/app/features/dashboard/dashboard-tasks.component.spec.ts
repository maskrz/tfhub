import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { TestingSessionsApiService } from '../testing-sessions/testing-sessions-api.service';
import { TrainingImportsApiService } from '../training-imports/training-imports-api.service';
import { DueTrainings, TrainingListItem } from '../trainings/training.model';
import { TrainingsApiService } from '../trainings/trainings-api.service';
import { DashboardTasksComponent } from './dashboard-tasks.component';

function training(
  id: number,
  trainingDate: string | null,
  overrides: Partial<TrainingListItem> = {},
): TrainingListItem {
  return {
    id,
    trainingDate,
    name: `Trening ${id}`,
    trainingGroup: { id: 1, name: 'Sprint' },
    definitionCount: 1,
    participantCount: 1,
    status: 'PLANNED',
    trainingType: 'TEMPO',
    assignmentType: 'GROUP',
    assignedAthleteCount: 0,
    canManage: true,
    ...overrides,
  };
}

function due(
  today: TrainingListItem[] = [],
  overdue: TrainingListItem[] = [],
  overdueCount = overdue.length,
): DueTrainings {
  return { today, overdue, overdueCount };
}

describe('DashboardTasksComponent', () => {
  let fixture: ComponentFixture<DashboardTasksComponent>;
  let trainingsApi: { getDue: ReturnType<typeof vi.fn> };
  let importsApi: { getActive: ReturnType<typeof vi.fn> };
  let sessionsApi: { running: ReturnType<typeof vi.fn> };
  const text = () => fixture.nativeElement.textContent as string;
  const link = (label: string) =>
    fixture.nativeElement.querySelector(`a[aria-label="${label}"]`) as HTMLAnchorElement | null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 9));
    trainingsApi = { getDue: vi.fn(() => of(due())) };
    importsApi = { getActive: vi.fn(() => of([])) };
    sessionsApi = { running: vi.fn(() => of([])) };
  });
  afterEach(() => vi.useRealTimers());

  function create(roles = ['COACH'], groupIds: number[] = []): void {
    TestBed.configureTestingModule({
      imports: [DashboardTasksComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { currentUser: signal({ roles }) } },
        { provide: TrainingsApiService, useValue: trainingsApi },
        { provide: TrainingImportsApiService, useValue: importsApi },
        { provide: TestingSessionsApiService, useValue: sessionsApi },
      ],
    });
    fixture = TestBed.createComponent(DashboardTasksComponent);
    fixture.componentRef.setInput('groupIds', groupIds);
    fixture.detectChanges();
  }

  it('shows today and overdue trainings with the right action', () => {
    trainingsApi.getDue.mockReturnValue(
      of(
        due(
          [training(1, '2026-12-31'), training(2, '2026-12-31', { trainingType: 'FREE_TEXT' })],
          [training(3, '2026-12-30')],
        ),
      ),
    );
    create();
    expect(trainingsApi.getDue).toHaveBeenCalledExactlyOnceWith('2026-12-31', []);
    expect(link('Uzupełnij trening: Trening 1')?.getAttribute('href')).toBe(
      '/trainings/1/complete',
    );
    expect(link('Otwórz trening: Trening 2')?.getAttribute('href')).toBe('/trainings/2');
    expect(link('Uzupełnij trening: Trening 3')).toBeTruthy();
    expect(text()).toContain('Zaległe (1)');
  });

  it('shows the number of all overdue trainings and links to all planned ones', () => {
    trainingsApi.getDue.mockReturnValue(of(due([], [training(6, '2026-12-06')], 6)));
    create();
    expect(text()).toContain('Zaległe (6)');
    expect(fixture.nativeElement.querySelector('.task-heading a').getAttribute('href')).toBe(
      '/trainings?status=PLANNED',
    );
  });

  it('shows only the empty message for today when there is nothing to do', () => {
    create();
    expect(text()).toContain('Brak zaplanowanych treningów na dziś.');
    expect(fixture.nativeElement.querySelectorAll('section')).toHaveLength(1);
  });

  it('shows administrators today only, without actions or needless requests', () => {
    trainingsApi.getDue.mockReturnValue(of(due([training(1, '2026-12-31', { canManage: false })])));
    create(['ADMIN']);
    expect(link('Otwórz trening: Trening 1')).toBeTruthy();
    expect(text()).not.toContain('Uzupełnij');
    expect(text()).not.toContain('Zaległe');
    expect(importsApi.getActive).not.toHaveBeenCalled();
    expect(sessionsApi.running).not.toHaveBeenCalled();
  });

  it('counts imports that need the user and links to a running session of their own', () => {
    const item = { canManage: true, trainingGroupId: 1 };
    importsApi.getActive.mockReturnValue(
      of([
        { ...item, status: 'REVIEW_REQUIRED' },
        { ...item, status: 'FAILED' },
        { ...item, status: 'PENDING' },
        { ...item, status: 'FAILED', canManage: false },
      ]),
    );
    sessionsApi.running.mockReturnValue(
      of([{ id: 7, date: '2026-12-31', status: 'ACTIVE', participantCount: 2, canManage: true }]),
    );
    create();
    expect(text()).toContain('Importy do weryfikacji (2)');
    expect(text()).toContain('uczestnicy: 2');
    const buttons = fixture.nativeElement.querySelectorAll(
      '.task-card--running a',
    ) as NodeListOf<HTMLAnchorElement>;
    expect([...buttons].map((button) => button.getAttribute('href'))).toEqual([
      '/testing-sessions/7',
    ]);
  });

  it('asks again when the group filter changes, and ignores the late answer for the old groups', () => {
    const first = new Subject<DueTrainings>();
    trainingsApi.getDue
      .mockReturnValueOnce(first)
      .mockReturnValue(of(due([training(2, '2026-12-31')])));
    create();
    expect(text()).toContain('Ładowanie treningów…');
    fixture.componentRef.setInput('groupIds', [2]);
    fixture.detectChanges();
    first.next(due([training(1, '2026-12-31')]));
    fixture.detectChanges();
    expect(trainingsApi.getDue).toHaveBeenLastCalledWith('2026-12-31', [2]);
    expect(text()).toContain('Trening 2');
    expect(text()).not.toContain('Trening 1');
  });

  it('keeps the other parts working when one fails, and retries only that one', () => {
    trainingsApi.getDue
      .mockReturnValueOnce(throwError(() => new Error()))
      .mockReturnValue(of(due([training(1, '2026-12-31')])));
    importsApi.getActive.mockReturnValue(
      of([{ canManage: true, trainingGroupId: 1, status: 'FAILED' }]),
    );
    create();
    expect(text()).toContain('Nie udało się pobrać treningów.');
    expect(text()).toContain('Importy do weryfikacji (1)');
    (fixture.nativeElement.querySelector('.task-error button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(text()).toContain('Trening 1');
    expect(importsApi.getActive).toHaveBeenCalledOnce();
  });
});
