import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { ConfirmService } from '../../shared/confirm.service';
import { AuthService } from '../../core/auth/auth.service';
import { AccountResponse } from './account.model';
import { AccountsApiService } from './accounts-api.service';
import { AccountsPage } from './accounts.page';

describe('AccountsPage', () => {
  let fixture: ComponentFixture<AccountsPage>;
  let api: {
    getAll: ReturnType<typeof vi.fn>;
    changeStatus: ReturnType<typeof vi.fn>;
  };
  let auth: {
    currentUser: ReturnType<
      typeof signal<{
        userId: number;
        username: string;
        roles: 'ADMIN'[];
        authenticated: true;
        athleteId: null;
      } | null>
    >;
    clearSession: ReturnType<typeof vi.fn>;
  };
  let router: { navigate: ReturnType<typeof vi.fn> };
  const accounts: AccountResponse[] = [
    {
      id: 1,
      username: 'admin',
      firstName: null,
      lastName: null,
      roles: ['ADMIN'],
      active: true,
      trainingGroups: [],
      athlete: null,
    },
    {
      id: 2,
      username: 'coach',
      firstName: null,
      lastName: null,
      roles: ['COACH'],
      active: true,
      trainingGroups: [{ id: 3, name: 'Sprint', mainTrainer: true }],
      athlete: null,
    },
    {
      id: 4,
      username: 'athlete',
      firstName: null,
      lastName: null,
      roles: ['ATHLETE'],
      active: false,
      trainingGroups: [],
      athlete: {
        id: 5,
        firstName: 'Anna',
        lastName: 'Nowak',
        birthYear: 2005,
        trainingGroupId: 3,
        trainingGroupName: 'Sprint',
      },
    },
  ];

  beforeEach(async () => {
    api = {
      getAll: vi.fn(() => of(accounts)),
      changeStatus: vi.fn(() => of({ ...accounts[2], active: true })),
    };
    auth = {
      currentUser: signal({
        userId: 1,
        username: 'admin',
        roles: ['ADMIN'],
        authenticated: true,
        athleteId: null,
      }),
      clearSession: vi.fn(),
    };
    router = { navigate: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [AccountsPage],
      providers: [
        { provide: AccountsApiService, useValue: api },
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AccountsPage);
    fixture.detectChanges();
  });

  it('loads and displays account roles, statuses, and role-specific assignments', () => {
    expect(api.getAll).toHaveBeenCalledOnce();
    expect(fixture.nativeElement.textContent).toContain('Sprint (trener główny)');
    expect(fixture.nativeElement.textContent).toContain('Anna Nowak (2005)');
    expect(fixture.nativeElement.textContent).toContain('Administrator');
    expect(fixture.nativeElement.textContent).toContain('Nieaktywne');
  });

  it('filters the full account list locally without another backend request', () => {
    fixture.componentInstance.usernameFilter.set('COA');
    fixture.componentInstance.roleFilter.set('COACH');
    fixture.componentInstance.activeFilter.set('false');
    fixture.detectChanges();

    expect(api.getAll).toHaveBeenCalledOnce();
    expect(fixture.componentInstance.visibleAccounts()).toEqual([]);

    fixture.componentInstance.activeFilter.set('true');
    expect(fixture.componentInstance.visibleAccounts().map((account) => account.username)).toEqual([
      'coach',
    ]);
  });

  it('updates account filters immediately as the user types or changes selections', () => {
    const input = fixture.nativeElement.querySelector(
      '[aria-label="Filtruj według nazwy użytkownika, imienia lub nazwiska"]',
    ) as HTMLInputElement;
    input.value = 'ath';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('tbody').textContent).toContain('athlete');
    expect(fixture.nativeElement.textContent).not.toContain('Filtruj</button>');
    expect(fixture.nativeElement.textContent).not.toContain('Wyczyść');
  });

  it('requires confirmation before deactivation and refreshes after status changes succeed', () => {
    const confirm = TestBed.inject(ConfirmService);
    const toggles = fixture.nativeElement.querySelectorAll(
      '.status-toggle',
    ) as NodeListOf<HTMLButtonElement>;
    expect([...toggles].map((toggle) => toggle.getAttribute('aria-checked'))).toEqual([
      'true',
      'true',
      'false',
    ]);

    toggles[1].click();
    expect(confirm.question()?.title).toBe('Dezaktywować konto „coach”?');
    confirm.answer(false);
    expect(api.changeStatus).not.toHaveBeenCalled();

    toggles[1].click();
    confirm.answer(true);
    expect(api.changeStatus).toHaveBeenCalledWith(2, { active: false });

    fixture.componentInstance.toggleStatus(accounts[2]);
    expect(confirm.question()).toBeNull();
    expect(api.changeStatus).toHaveBeenCalledWith(4, { active: true });
    expect(api.getAll).toHaveBeenCalledTimes(3);
    expect(fixture.componentInstance.successMessage()).toContain('aktywowane');
  });

  it('translates backend protection when deactivation would remove the last active ADMIN', () => {
    api.changeStatus.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 409,
            error: {
              title: 'Administrator required',
              detail: 'The system must have at least one active ADMIN account',
            },
          }),
      ),
    );
    fixture.componentInstance.toggleStatus(accounts[0]);
    TestBed.inject(ConfirmService).answer(true);

    expect(fixture.componentInstance.statusError()).toBe(
      'Nie można dezaktywować ostatniego aktywnego administratora.',
    );
    expect(api.getAll).toHaveBeenCalledOnce();
  });

  it('shows loading and error feedback when list requests fail', () => {
    api.getAll.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    fixture.componentInstance.retry();
    fixture.detectChanges();

    expect(fixture.componentInstance.errorMessage()).toContain('Nie udało się pobrać listy kont');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeTruthy();
  });

  it('returns to login after resetting the current administrator password', () => {
    fixture.componentInstance.resetAccount.set(accounts[0]);
    fixture.componentInstance.onPasswordReset();

    expect(auth.clearSession).toHaveBeenCalledOnce();
    expect(router.navigate).toHaveBeenCalledWith(['/login'], {
      queryParams: { notice: 'account-password-reset' },
    });
    expect(fixture.componentInstance.resetAccount()).toBeNull();
  });

  it('shows a loading state until the backend list response arrives', () => {
    const pending = new Subject<AccountResponse[]>();
    api.getAll.mockReturnValue(pending);
    fixture.componentInstance.retry();
    fixture.detectChanges();
    expect(fixture.componentInstance.loading()).toBe(true);
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain(
      'Ładowanie kont',
    );

    pending.next(accounts);
    pending.complete();
    fixture.detectChanges();
    expect(fixture.componentInstance.loading()).toBe(false);
  });

  it('explains that a main trainer must be replaced before deactivation', () => {
    api.changeStatus.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 409,
            error: { title: 'Main trainer required' },
          }),
      ),
    );
    fixture.componentInstance.toggleStatus(accounts[1]);
    TestBed.inject(ConfirmService).answer(true);
    expect(fixture.componentInstance.statusError()).toContain(
      'Najpierw wybierz innego trenera głównego',
    );
  });

  it('shows and filters accounts that combine roles', () => {
    fixture.componentInstance.accounts.set([
      {
        ...accounts[2],
        firstName: 'Anna',
        lastName: 'Nowak',
        roles: ['ADMIN', 'COACH', 'ATHLETE'],
      },
    ]);
    fixture.componentInstance.roleFilter.set('COACH');
    fixture.componentInstance.usernameFilter.set('nowak');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('tbody').textContent).toContain(
      'Administrator, Trener, Zawodnik',
    );
  });
});
