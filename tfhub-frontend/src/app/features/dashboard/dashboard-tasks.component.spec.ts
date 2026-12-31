import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { TestingSessionsApiService } from '../testing-sessions/testing-sessions-api.service';
import { TrainingImportsApiService } from '../training-imports/training-imports-api.service';
import { TrainingListItem } from '../trainings/training.model';
import { TrainingsApiService } from '../trainings/trainings-api.service';
import { DashboardTasksComponent } from './dashboard-tasks.component';

function training(id: number, trainingDate: string | null, overrides: Partial<TrainingListItem> = {}): TrainingListItem {
  return {
    id, trainingDate, name: `Trening ${id}`, trainingGroup: { id: 1, name: 'Sprint' }, definitionCount: 1,
    participantCount: 1, status: 'PLANNED', trainingType: 'TEMPO', assignmentType: 'GROUP', assignedAthleteCount: 0,
    canManage: true, ...overrides,
  };
}

describe('DashboardTasksComponent', () => {
  let fixture: ComponentFixture<DashboardTasksComponent>;
  let trainingsApi: { getAll: ReturnType<typeof vi.fn> };
  let importsApi: { getActive: ReturnType<typeof vi.fn> };
  let sessionsApi: { list: ReturnType<typeof vi.fn> };
  const text = () => fixture.nativeElement.textContent as string;
  const link = (label: string) =>
    fixture.nativeElement.querySelector(`a[aria-label="${label}"]`) as HTMLAnchorElement | null;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 31, 9));
    trainingsApi = { getAll: vi.fn(() => of([])) };
    importsApi = { getActive: vi.fn(() => of([])) };
    sessionsApi = { list: vi.fn(() => of([])) };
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

  it('separates today from overdue and leaves out future and undated trainings', () => {
    trainingsApi.getAll.mockReturnValue(of([
      training(1, '2026-12-31'), training(2, '2026-12-31', { trainingType: 'FREE_TEXT' }),
      training(3, '2026-12-30'), training(4, '2027-01-01'), training(5, null),
    ]));
    create();
    expect(fixture.componentInstance.todayTrainings().map((item) => item.id)).toEqual([1, 2]);
    expect(fixture.componentInstance.overdueTrainings().map((item) => item.id)).toEqual([3]);
    expect(link('Uzupełnij trening: Trening 1')?.getAttribute('href')).toBe('/trainings/1/complete');
    expect(link('Otwórz trening: Trening 2')?.getAttribute('href')).toBe('/trainings/2');
    expect(text()).toContain('Zaległe (1)');
  });

  it('lists the five most recent overdue trainings and links to all planned ones', () => {
    trainingsApi.getAll.mockReturnValue(of([1, 2, 3, 4, 5, 6].map((id) => training(id, `2026-12-0${id}`))));
    create();
    expect(text()).toContain('Zaległe (6)');
    expect(fixture.componentInstance.shownOverdue().map((item) => item.id)).toEqual([6, 5, 4, 3, 2]);
    expect(fixture.nativeElement.querySelector('.task-heading a').getAttribute('href')).toBe('/trainings?status=PLANNED');
  });

  it('shows only the empty message for today when there is nothing to do', () => {
    create();
    expect(text()).toContain('Brak zaplanowanych treningów na dziś.');
    expect(fixture.nativeElement.querySelectorAll('section')).toHaveLength(1);
  });

  it('shows administrators today only, without actions or needless requests', () => {
    trainingsApi.getAll.mockReturnValue(of([
      training(1, '2026-12-31', { canManage: false }), training(2, '2026-12-01', { canManage: false }),
    ]));
    create(['ADMIN']);
    expect(link('Otwórz trening: Trening 1')).toBeTruthy();
    expect(text()).not.toContain('Uzupełnij');
    expect(text()).not.toContain('Zaległe');
    expect(importsApi.getActive).not.toHaveBeenCalled();
    expect(sessionsApi.list).not.toHaveBeenCalled();
  });

  it('counts imports that need the user and links to a running session of their own', () => {
    const item = { canManage: true, trainingGroupId: 1 };
    importsApi.getActive.mockReturnValue(of([
      { ...item, status: 'REVIEW_REQUIRED' }, { ...item, status: 'FAILED' }, { ...item, status: 'PENDING' },
      { ...item, status: 'FAILED', canManage: false },
    ]));
    const session = { date: '2026-12-31', participants: [{}, {}] };
    sessionsApi.list.mockReturnValue(of([
      { ...session, id: 7, status: 'ACTIVE', canManage: true }, { ...session, id: 8, status: 'ACTIVE', canManage: false },
      { ...session, id: 9, status: 'COMPLETED', canManage: true },
    ]));
    create();
    expect(text()).toContain('Importy do weryfikacji (2)');
    const buttons = fixture.nativeElement.querySelectorAll('.task-card--running a') as NodeListOf<HTMLAnchorElement>;
    expect([...buttons].map((button) => button.getAttribute('href'))).toEqual(['/testing-sessions/7']);
  });

  it('applies the group filter, which leaves out trainings of single athletes', () => {
    trainingsApi.getAll.mockReturnValue(of([
      training(1, '2026-12-31'), training(2, '2026-12-31', { trainingGroup: { id: 2, name: 'Skoki' } }),
      training(3, '2026-12-31', { trainingGroup: null }),
    ]));
    create();
    expect(fixture.componentInstance.todayTrainings()).toHaveLength(3);
    fixture.componentRef.setInput('groupIds', [2]);
    fixture.detectChanges();
    expect(fixture.componentInstance.todayTrainings().map((item) => item.id)).toEqual([2]);
    expect(trainingsApi.getAll).toHaveBeenCalledOnce();
  });

  it('keeps the other parts working when one fails, and retries only that one', () => {
    trainingsApi.getAll.mockReturnValueOnce(throwError(() => new Error())).mockReturnValue(of([training(1, '2026-12-31')]));
    importsApi.getActive.mockReturnValue(of([{ canManage: true, trainingGroupId: 1, status: 'FAILED' }]));
    create();
    expect(text()).toContain('Nie udało się pobrać treningów.');
    expect(text()).toContain('Importy do weryfikacji (1)');
    (fixture.nativeElement.querySelector('.task-error button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(text()).toContain('Trening 1');
    expect(importsApi.getActive).toHaveBeenCalledOnce();
  });
});
