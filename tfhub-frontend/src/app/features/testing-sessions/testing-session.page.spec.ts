import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, ParamMap, convertToParamMap, provideRouter } from '@angular/router';
import { Observable, Subject, defer, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TestsApiService } from '../tests/tests-api.service';
import { AuthService } from '../../core/auth/auth.service';
import { AccountsApiService } from '../accounts/accounts-api.service';
import { ContactMatService } from './contact-mat.service';
import { ParticipantStatus, TestingSession } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import { TestingSessionPage } from './testing-session.page';

describe('testing session recovery', () => {
  const raw = '{"id":"fedcba9876543210"}';
  let session: TestingSession;
  const user = signal({ roles: ['COACH'] });
  let page: TestingSessionPage;
  let route: { snapshot: { paramMap: ParamMap }; paramMap: Observable<ParamMap> };
  let api: {
    get: ReturnType<typeof vi.fn>;
    acknowledge: ReturnType<typeof vi.fn>;
    measurement: ReturnType<typeof vi.fn>;
    capture: ReturnType<typeof vi.fn>;
    decision: ReturnType<typeof vi.fn>;
    participant: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
    reorder: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    owner: ReturnType<typeof vi.fn>;
    abandon: ReturnType<typeof vi.fn>;
    add: ReturnType<typeof vi.fn>;
    addGuest: ReturnType<typeof vi.fn>;
  };
  let mat: {
    connected: ReturnType<typeof signal<boolean>>;
    deviceId: string;
    connect: ReturnType<typeof vi.fn>;
    reconnect: ReturnType<typeof vi.fn>;
    cancel: ReturnType<typeof vi.fn>;
    known: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    supported: boolean;
    status: ReturnType<
      typeof signal<{ state: number; pendingId: string | null; simulated?: boolean } | null>
    >;
    disconnect: ReturnType<typeof vi.fn>;
    refreshStatus: ReturnType<typeof vi.fn>;
    reconcileSavedResult: ReturnType<typeof vi.fn>;
    retrieveAndPersist: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    user.set({ roles: ['COACH'] });
    session = {
      canManage: true,
      canDelete: true,
      groups: [],
      id: 8,
      ownerId: 1,
      ownerName: 'Coach',
      protocol: 'CMJ',
      testId: 1,
      date: '2026-12-21',
      resultType: 'TRAINING',
      attemptTarget: 3,
      status: 'ACTIVE',
      participants: [
        {
          id: 4,
          athleteId: 5,
          athleteName: 'Athlete',
          sequenceNumber: 1,
          status: 'PENDING',
          finalValue: null,
          resultId: null,
          attempts: [
            {
              id: 'attempt',
              sequenceNumber: 1,
              deviceId: 'mat',
              deviceResultId: 'fedcba9876543210',
              rawJson: raw,
              measurementStatus: 'VALID',
              decision: 'ACCEPT',
              createdAt: '',
              receivedAt: '',
              decidedAt: '',
              acceptable: true,
              abandoned: false,
              acknowledged: false,
            },
          ],
        },
      ],
    };
    api = {
      get: vi.fn(() => of(session)),
      acknowledge: vi.fn(() => {
        session.participants[0].attempts[0].acknowledged = true;
        return of(session);
      }),
      measurement: vi.fn(() => of(session)),
      capture: vi.fn(() => of(session)),
      decision: vi.fn(() => of(session)),
      remove: vi.fn(() => of(session)),
      owner: vi.fn(() => of({ ...session, ownerId: 3, ownerName: 'marek' })),
      reorder: vi.fn(() => of(session)),
      end: vi.fn(() => of({ ...session, status: 'COMPLETED' as const })),
      participant: vi.fn((_id: number, participantId: number, status: ParticipantStatus) => {
        session = {
          ...session,
          participants: session.participants.map((p) =>
            p.id === participantId ? { ...p, status } : p,
          ),
        };
        return of(session);
      }),
      abandon: vi.fn(() => {
        session.participants[0].attempts[0].abandoned = true;
        return of({ ...session });
      }),
      add: vi.fn(() => of(session)),
      addGuest: vi.fn(() => of(session)),
    };
    mat = {
      connected: signal(false),
      deviceId: 'mat',
      error: signal<string | null>(null),
      supported: true,
      status: signal({ state: 0, pendingId: null }),
      known: signal(false),
      cancel: vi.fn(async () => {}),
      reconnect: vi.fn(async () => {
        mat.connected.set(true);
      }),
      connect: vi.fn(async () => {
        mat.connected.set(true);
      }),
      disconnect: vi.fn(() => mat.connected.set(false)),
      refreshStatus: vi.fn(async () => ({ state: 0, pendingId: null })),
      reconcileSavedResult: vi.fn(async () => {}),
      retrieveAndPersist: vi.fn(async () => {}),
      start: vi.fn(async () => {}),
    };
    route = {
      snapshot: { paramMap: convertToParamMap({ id: '8' }) },
      paramMap: defer(() => of(route.snapshot.paramMap)),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { currentUser: user } },
        {
          provide: AccountsApiService,
          useValue: {
            getTrainers: () =>
              of([
                { id: 1, username: 'coach', active: true },
                { id: 2, username: 'old', active: false },
                { id: 3, username: 'marek', firstName: 'Marek', lastName: 'Trener', active: true },
              ]),
          },
        },
        { provide: ActivatedRoute, useValue: route },
        { provide: TestingSessionsApiService, useValue: api },
        { provide: AthletesApiService, useValue: { getTrainable: () => of([]) } },
        { provide: TestsApiService, useValue: { getAll: () => of([]) } },
        { provide: ContactMatService, useValue: mat },
      ],
    });
    page = TestBed.runInInjectionContext(() => new TestingSessionPage());
  });

  it('keeps the previous wheel colour while processing and distinguishes a valid result', async () => {
    session.participants[0].attempts = [];
    const fixture = TestBed.createComponent(TestingSessionPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    const component = fixture.componentInstance;
    component.session.set(session);
    component.currentId = 4;
    fixture.detectChanges();
    component.busy.set(true);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.measurement-circle--prepare')?.textContent,
    ).toContain('Przetwarzanie');
    component.busy.set(false);
    session.participants[0].attempts.push({
      id: 'attempt',
      sequenceNumber: 1,
      deviceId: 'mat',
      deviceResultId: null,
      rawJson: null,
      measurementStatus: null,
      decision: null,
      createdAt: '',
      receivedAt: null,
      decidedAt: null,
      acceptable: false,
      abandoned: false,
      acknowledged: false,
    });
    component.session.set({ ...session });
    mat.connected.set(true);
    mat.status.set({ state: 1, pendingId: null });
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.measurement-circle--valid')?.textContent,
    ).toContain('Można skakać');
    component.busy.set(true);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('.measurement-circle--valid')?.textContent,
    ).toContain('Przetwarzanie');
    component.busy.set(false);
    Object.assign(session.participants[0].attempts[0], { rawJson: raw, acceptable: true });
    component.session.set({ ...session });
    fixture.detectChanges();
    const result = fixture.nativeElement.querySelector('.measurement-circle--valid') as HTMLElement;
    expect(result.textContent).toContain('Prawidłowy wynik');
    expect(result.querySelector('span')?.textContent).toBe('✓✓');
  });

  it('adds a guest during an active session and labels a guest result correctly', async () => {
    const guest = {
      ...session.participants[0],
      id: 6,
      athleteId: null,
      athleteName: 'Gość',
      finalValue: 0.2,
      resultId: null,
      attempts: [],
    };
    api.addGuest.mockReturnValue(
      of({ ...session, participants: [...session.participants, guest] }),
    );
    const fixture = TestBed.createComponent(TestingSessionPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.session.set(session);
    component.currentId = 4;
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector(
      'input[placeholder="Imię i nazwisko"]',
    ) as HTMLInputElement;
    input.value = '  Gość  ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const add = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.includes('Dodaj osobę'));
    add?.click();
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    fixture.detectChanges();
    expect(api.addGuest).toHaveBeenCalledWith(8, 'Gość');
    expect(component.session()?.participants).toHaveLength(2);
    expect(fixture.nativeElement.textContent).toContain('Gość');
    expect(fixture.nativeElement.textContent).not.toContain('wynik usunięty lub niedostępny');
  });

  it('searches and adds a registered athlete without listing existing participants', async () => {
    const fixture = TestBed.createComponent(TestingSessionPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.athletes.set([
      {
        id: 5,
        firstName: 'Athlete',
        lastName: 'Existing',
        birthYear: 2000,
        gender: 'MALE',
        active: true,
        canTrain: true,
        trainingGroupId: null,
      },
      {
        id: 7,
        firstName: 'Anna',
        lastName: 'Nowak',
        birthYear: 2001,
        gender: 'FEMALE',
        active: true,
        canTrain: true,
        trainingGroupId: null,
      },
      {
        id: 9,
        firstName: 'Jan',
        lastName: 'Inny',
        birthYear: 2002,
        gender: 'MALE',
        active: true,
        canTrain: true,
        trainingGroupId: null,
      },
    ]);
    component.session.set(session);
    component.currentId = 4;
    fixture.detectChanges();
    const dropdown = fixture.nativeElement.querySelector(
      'app-searchable-select-dropdown[label="Dodaj zawodnika z bazy"]',
    ) as HTMLElement;
    (dropdown.querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(dropdown.textContent).not.toContain('Existing');
    const search = dropdown.querySelector('input[type="search"]') as HTMLInputElement;
    search.value = 'nowak';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(dropdown.querySelectorAll('.option')).toHaveLength(1);
    (dropdown.querySelector('.option') as HTMLButtonElement).click();
    fixture.detectChanges();
    const add = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.trim() === 'Dodaj');
    add?.click();
    await vi.waitFor(() => expect(api.add).toHaveBeenCalledWith(8, 7));
  });

  it('shows workspace loading errors and retries without showing the list', async () => {
    route.snapshot.paramMap = convertToParamMap({ id: '8' });
    api.get
      .mockReturnValueOnce(throwError(() => new Error('Nie udało się otworzyć sesji')))
      .mockReturnValueOnce(of(session));
    const fixture = TestBed.createComponent(TestingSessionPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nie udało się otworzyć sesji');
    const retry = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.includes('Spróbuj ponownie'));
    retry?.click();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    expect(fixture.componentInstance.session()?.id).toBe(8);
  });

  it('restores persisted measurements and decisions after reload and reconciles on reconnect', async () => {
    route.snapshot.paramMap = convertToParamMap({ id: '8' });
    page.ngOnInit();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    expect(api.get).toHaveBeenCalledWith(8);
    expect(page.unresolved?.rawJson).toBe(raw);
    expect(page.unresolved?.decision).toBe('ACCEPT');
    page.connect();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    TestBed.tick();
    await vi.waitFor(() => expect(api.acknowledge).toHaveBeenCalled());
    expect(mat.reconcileSavedResult).toHaveBeenCalledWith('fedcba9876543210');
    expect(api.acknowledge).toHaveBeenCalledWith(8, 'attempt');
    expect(page.unresolved).toBeUndefined();
  });

  it('restores a previously acknowledged attempt and its decision after reload', async () => {
    session.participants[0].attempts[0].acknowledged = true;
    route.snapshot.paramMap = convertToParamMap({ id: '8' });
    page.ngOnInit();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    expect(page.session()?.participants[0].attempts[0]).toMatchObject({
      rawJson: raw,
      decision: 'ACCEPT',
      acknowledged: true,
    });
    expect(page.unresolved).toBeUndefined();
  });

  it('restores an unacknowledged capture and retrieves the pending result', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.rawJson = null;
    attempt.deviceResultId = null;
    attempt.decision = null;
    mat.refreshStatus.mockResolvedValue({ state: 0, pendingId: 'fedcba9876543210' });
    mat.status.set({ state: 0, pendingId: 'fedcba9876543210' });
    mat.retrieveAndPersist.mockImplementation(
      async (_id: string, persist: (payload: string) => Promise<void>) => {
        await persist(raw);
      },
    );
    route.snapshot.paramMap = convertToParamMap({ id: '8' });
    page.ngOnInit();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    page.connect();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    TestBed.tick();
    await vi.waitFor(() => expect(api.acknowledge).toHaveBeenCalled());
    expect(api.measurement).toHaveBeenCalledWith(8, 'attempt', raw);
    expect(api.acknowledge).toHaveBeenCalledWith(8, 'attempt');
  });

  it('keeps the saved attempt open when reconciliation fails', async () => {
    mat.reconcileSavedResult.mockRejectedValue(new Error('Different pending result'));
    route.snapshot.paramMap = convertToParamMap({ id: '8' });
    page.ngOnInit();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    page.connect();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    TestBed.tick();
    await vi.waitFor(() => expect(page.error()).toContain('Different pending result'));
    expect(page.unresolved?.rawJson).toBe(raw);
    expect(api.acknowledge).not.toHaveBeenCalled();
    expect(page.error()).toContain('Different pending result');
    page.startAttempt();
    expect(api.capture).not.toHaveBeenCalled();
    expect(mat.start).not.toHaveBeenCalled();
  });

  it('starts only on the primary action and automatically saves a notified result before a decision', async () => {
    session.participants[0].attempts = [];
    api.capture.mockImplementation(
      (_sessionId: number, _participantId: number, attemptId: string) => {
        session.participants[0].attempts = [
          {
            id: attemptId,
            sequenceNumber: 1,
            deviceId: 'mat',
            deviceResultId: null,
            rawJson: null,
            measurementStatus: null,
            decision: null,
            createdAt: '',
            receivedAt: null,
            decidedAt: null,
            acceptable: false,
            abandoned: false,
            acknowledged: false,
          },
        ];
        return of({ ...session });
      },
    );
    api.measurement.mockImplementation((_sessionId: number, _attemptId: string, value: string) => {
      Object.assign(session.participants[0].attempts[0], {
        rawJson: value,
        deviceResultId: 'fedcba9876543210',
        measurementStatus: 'VALID',
        acceptable: true,
      });
      return of({ ...session });
    });
    api.decision.mockImplementation((_sessionId: number, _attemptId: string, decision: string) => {
      session.participants[0].attempts[0].decision = decision as 'ACCEPT' | 'DISCARD';
      return of({ ...session });
    });
    mat.retrieveAndPersist.mockImplementation(
      async (_id: string, persist: (payload: string) => Promise<void>) => {
        await persist(raw);
        expect(api.decision).not.toHaveBeenCalled();
        mat.status.set({ state: 0, pendingId: null });
      },
    );
    const fixture = TestBed.createComponent(TestingSessionPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.session.set(session);
    component.currentId = 4;
    mat.connected.set(true);
    fixture.detectChanges();
    expect(mat.start).not.toHaveBeenCalled();
    const buttons = () =>
      Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>);
    expect(buttons().map((button) => button.textContent)).not.toContain(
      'Pobierz i zapisz wynik / potwierdź ACK',
    );
    buttons()
      .find((button) => button.textContent?.includes('Gotowy do próby'))
      ?.click();
    await vi.waitFor(() => expect(mat.start).toHaveBeenCalledWith('CMJ'));
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    mat.status.set({ state: 1, pendingId: null });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Pomiar w toku');
    mat.refreshStatus.mockResolvedValue({ state: 0, pendingId: 'fedcba9876543210' });
    mat.status.set({ state: 0, pendingId: 'fedcba9876543210' });
    fixture.detectChanges();
    await vi.waitFor(() => expect(api.acknowledge).toHaveBeenCalled());
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    expect(api.measurement).toHaveBeenCalled();
    expect(api.decision).not.toHaveBeenCalled();
    fixture.detectChanges();
    buttons()
      .find((button) => button.textContent?.includes('Akceptuj'))
      ?.click();
    await vi.waitFor(() => expect(api.decision).toHaveBeenCalled());
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    fixture.detectChanges();
    expect(
      buttons().find((button) => button.textContent?.includes('Gotowy do próby'))?.disabled,
    ).toBe(false);
  });

  it('shows a start failure and allows the existing capture to be retried', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.rawJson = null;
    attempt.deviceResultId = null;
    attempt.decision = null;
    mat.start.mockRejectedValueOnce(new Error('Nie udało się rozpocząć pomiaru.'));
    page.session.set(session);
    page.currentId = 4;
    mat.connected.set(true);
    page.startAttempt();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    expect(page.error()).toContain('Nie udało się rozpocząć');
    page.startAttempt();
    await vi.waitFor(() => expect(mat.start).toHaveBeenCalledTimes(2));
    expect(api.capture).not.toHaveBeenCalled();
  });

  it('offers retry after automatic result persistence fails without deciding the attempt', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.rawJson = null;
    attempt.deviceResultId = null;
    attempt.decision = null;
    mat.status.set({ state: 0, pendingId: 'fedcba9876543210' });
    mat.refreshStatus.mockResolvedValue({ state: 0, pendingId: 'fedcba9876543210' });
    mat.retrieveAndPersist.mockImplementation(
      async (_id: string, persist: (payload: string) => Promise<void>) => {
        await persist(raw);
        mat.status.set({ state: 0, pendingId: null });
      },
    );
    mat.retrieveAndPersist.mockRejectedValueOnce(new Error('Nie udało się zapisać wyniku.'));
    page.session.set(session);
    page.currentId = 4;
    mat.connected.set(true);
    TestBed.tick();
    await vi.waitFor(() => expect(page.retryRequired()).toBe(true));
    expect(page.error()).toContain('Nie udało się zapisać');
    expect(api.acknowledge).not.toHaveBeenCalled();
    expect(api.decision).not.toHaveBeenCalled();
    page.retry();
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    TestBed.tick();
    await vi.waitFor(() => expect(mat.retrieveAndPersist).toHaveBeenCalledTimes(2));
  });

  async function openWorkspace() {
    route.snapshot.paramMap = convertToParamMap({ id: '8' });
    const fixture = TestBed.createComponent(TestingSessionPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    const click = (text: string, scope = 'main') => {
      const button = Array.from(
        fixture.nativeElement.querySelectorAll(`${scope} button`) as NodeListOf<HTMLButtonElement>,
      ).find((item) => item.textContent?.includes(text));
      if (!button) throw new Error(`Missing button: ${text}`);
      button.click();
      fixture.detectChanges();
    };
    return { fixture, page: fixture.componentInstance, click };
  }

  it('cancels an attempt whose measurement never arrived, after confirmation', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.rawJson = null;
    attempt.deviceResultId = null;
    attempt.decision = null;
    const view = await openWorkspace();

    view.click('Anuluj próbę');
    view.click('Wróć', 'dialog');
    expect(api.abandon).not.toHaveBeenCalled();
    view.click('Anuluj próbę');
    view.click('Anuluj próbę', 'dialog');

    await vi.waitFor(() => expect(view.page.unresolved).toBeUndefined());
    expect(api.abandon).toHaveBeenCalledWith(8, 'attempt');
    expect(view.page.closeAction).toBeNull();
  });

  it('closes a saved measurement without the mat', async () => {
    const view = await openWorkspace();

    view.click('Zamknij pomiar bez maty');
    view.click('Zamknij pomiar', 'dialog');

    await vi.waitFor(() => expect(api.acknowledge).toHaveBeenCalledWith(8, 'attempt'));
    await vi.waitFor(() => expect(view.page.unresolved).toBeUndefined());
    expect(mat.reconcileSavedResult).not.toHaveBeenCalled();
  });

  it('does not offer to close an attempt that the connected mat can still finish', () => {
    const attempt = session.participants[0].attempts[0];
    attempt.rawJson = null;
    attempt.deviceResultId = null;
    attempt.decision = null;
    page.session.set(session);
    mat.connected.set(true);
    mat.status.set({ state: 1, pendingId: null });
    expect(page.closeAction).toBeNull();
    mat.status.set({ state: 0, pendingId: 'fedcba9876543210' });
    expect(page.closeAction).toBeNull();

    page.retryRequired.set(true);
    expect(page.closeAction).toBe('CANCEL');
    page.retryRequired.set(false);
    mat.status.set({ state: 0, pendingId: null });
    expect(page.closeAction).toBe('CANCEL');
    mat.status.set({ state: 1, pendingId: null });
    mat.deviceId = 'other-mat';
    expect(page.closeAction).toBe('CANCEL');
    page.session.set({ ...session, canManage: false });
    expect(page.closeAction).toBeNull();
  });

  it('explains that the mat must be restarted when it holds a result of no open attempt', async () => {
    session.participants[0].attempts = [];
    mat.connected.set(true);
    mat.status.set({ state: 0, pendingId: 'fedcba9876543210' });
    const view = await openWorkspace();
    expect(view.fixture.nativeElement.textContent).toContain('Wyłącz ją i włącz ponownie');
    expect(view.page.measurementState).toBe('prepare');
    expect(view.page.canStart).toBe(false);
  });

  it('explains why a final value was not added to the results', async () => {
    session.status = 'COMPLETED';
    Object.assign(session.participants[0], { finalValue: 0.3, resultOmittedReason: 'NOT_TRAINED' });
    const view = await openWorkspace();
    expect(view.fixture.nativeElement.textContent).toContain(
      'nie dodano do wyników: zawodnik nie był w grupie trenera',
    );
  });

  it('shows an invalid saved result and only allows discarding it', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.measurementStatus = 'INVALID';
    attempt.acceptable = false;
    attempt.decision = null;
    attempt.acknowledged = true;
    const fixture = TestBed.createComponent(TestingSessionPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.session.set(session);
    component.currentId = 4;
    fixture.detectChanges();
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    );
    expect(fixture.nativeElement.textContent).toContain('nieprawidłowy lub niepełny');
    expect(buttons.find((button) => button.textContent?.includes('Akceptuj'))?.disabled).toBe(true);
    buttons.find((button) => button.textContent?.includes('Odrzuć'))?.click();
    await vi.waitFor(() => expect(api.decision).toHaveBeenCalledWith(8, 'attempt', 'DISCARD'));
  });

  it.each(['CMJ', 'DJ', 'POGO'] as const)(
    'starts the stored %s protocol only after the coach action',
    async (protocol) => {
      session.protocol = protocol;
      session.participants[0].attempts = [];
      page.session.set(session);
      page.currentId = 4;
      mat.connected.set(true);
      expect(mat.start).not.toHaveBeenCalled();
      page.startAttempt();
      await vi.waitFor(() => expect(mat.start).toHaveBeenCalledWith(protocol));
    },
  );

  it('switches athletes without losing an unresolved attempt or starting it for the wrong athlete', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.decision = null;
    session.participants.push({
      id: 6,
      athleteId: 7,
      athleteName: 'Second',
      sequenceNumber: 2,
      status: 'PENDING',
      finalValue: null,
      resultId: null,
      attempts: [],
    });
    page.session.set(session);
    page.currentId = 4;
    mat.connected.set(true);
    page.selectParticipant(session.participants[1]);
    expect(page.current?.athleteName).toBe('Second');
    expect(page.canStart).toBe(false);
    page.startAttempt();
    expect(api.capture).not.toHaveBeenCalled();
    expect(mat.start).not.toHaveBeenCalled();
    page.selectParticipant(session.participants[0]);
    expect(page.currentAttempt?.id).toBe('attempt');
    expect(page.measurementState).toBe('valid');
  });

  it('is read-only for staff who do not own the session', () => {
    session.status = 'ACTIVE';
    session.canManage = false;
    mat.connected.set(true);
    page.session.set(session);
    page.currentId = 4;
    expect(page.canStart).toBe(false);
  });

  it('counts accepted attempts only and selects the correct best result', () => {
    session.participants[0].attempts = [
      {
        ...session.participants[0].attempts[0],
        rawJson: '{"jump_height_m":0.2}',
        decision: 'ACCEPT',
      },
      {
        ...session.participants[0].attempts[0],
        id: '2',
        rawJson: '{"jump_height_m":0.8}',
        decision: 'DISCARD',
      },
      {
        ...session.participants[0].attempts[0],
        id: '3',
        rawJson: '{"jump_height_m":0.3}',
        decision: 'ACCEPT',
      },
    ];
    page.session.set(session);
    expect(page.accepted(session.participants[0])).toBe(2);
    expect(page.best(session.participants[0])).toBe('0,3');
    session.protocol = 'POGO';
    session.participants[0].attempts[0].rawJson = '{"average_contact_time_ms":200}';
    session.participants[0].attempts[2].rawJson = '{"average_contact_time_ms":100}';
    expect(page.best(session.participants[0])).toBe('0,10');
  });

  const second = () => ({
    id: 6,
    athleteId: null,
    athleteName: 'Jan Gość',
    sequenceNumber: 2,
    status: 'PENDING' as const,
    finalValue: null,
    resultId: null,
    attempts: [],
  });
  const accepted = () => ({
    ...session.participants[0].attempts[0],
    acknowledged: true,
    rawJson: '{"jump_height_m":0.31}',
  });

  it('shows the number of attempts and the best result, and moves to the next person only when asked', async () => {
    session.participants[0].attempts = [accepted()];
    session.participants.push(second());
    const view = await openWorkspace();
    const card = () => view.fixture.nativeElement.querySelector('.measurement') as HTMLElement;
    expect(card().textContent).toContain('Próby: 1');
    expect(card().textContent).toContain('0,31 m');
    expect(card().textContent).toContain('Następna osoba: Jan Gość');

    view.click('Następny zawodnik');
    await vi.waitFor(() => expect(view.page.busy()).toBe(false));
    view.fixture.detectChanges();
    expect(api.participant).toHaveBeenCalledWith(8, 4, 'FINISHED');
    expect(card().querySelector('h2')?.textContent).toBe('Jan Gość');

    view.click('Pomiń zawodnika');
    await vi.waitFor(() => expect(view.page.busy()).toBe(false));
    view.fixture.detectChanges();
    expect(api.participant).toHaveBeenCalledWith(8, 6, 'SKIPPED');
    expect(card().textContent).toContain('Nikt już nie czeka');
    view.click('Przywróć do kolejki');
    expect(api.participant).toHaveBeenLastCalledWith(8, 6, 'PENDING');
  });

  it('selects anyone from the queue without starting an attempt while another one is open', async () => {
    session.participants[0].attempts[0].decision = null;
    session.participants.push(second());
    const view = await openWorkspace();
    const people = view.fixture.nativeElement.querySelectorAll(
      '.queue-person',
    ) as NodeListOf<HTMLButtonElement>;
    expect(people[0].getAttribute('aria-pressed')).toBe('true');
    people[1].click();
    view.fixture.detectChanges();
    expect(view.page.current?.athleteName).toBe('Jan Gość');
    expect(people[1].getAttribute('aria-pressed')).toBe('true');
    expect(view.page.unresolved?.id).toBe('attempt');
    expect(view.page.canStart).toBe(false);
  });

  it('changes a decision and reorders, skips or removes people from the queue menu', async () => {
    session.participants[0].attempts = [accepted()];
    session.participants.push(second());
    const view = await openWorkspace();
    view.click('Odrzuć', '.attempts');
    expect(api.decision).toHaveBeenCalledWith(8, 'attempt', 'DISCARD');
    await vi.waitFor(() => expect(view.page.busy()).toBe(false));

    const menu = (index: number) => {
      (
        view.fixture.nativeElement.querySelectorAll('.queue app-row-menu > button')[
          index
        ] as HTMLButtonElement
      ).click();
      view.fixture.detectChanges();
      return view.fixture.nativeElement.querySelector('.queue app-row-menu .panel')
        .textContent as string;
    };
    expect(menu(0)).not.toContain('Usuń z sesji');
    view.click('Przesuń niżej', '.queue');
    expect(api.reorder).toHaveBeenCalledWith(8, [6, 4]);
    await vi.waitFor(() => expect(view.page.busy()).toBe(false));
    view.fixture.detectChanges();
    expect(menu(1)).toContain('Pomiń');
    view.click('Usuń z sesji', '.queue');
    expect(api.remove).toHaveBeenCalledWith(8, 6);
  });

  it('shows the queue in a draft, and only the results and a copy link after the end', async () => {
    session.participants.push(second());
    session.status = 'DRAFT';
    const view = await openWorkspace();
    expect(view.fixture.nativeElement.querySelectorAll('.queue-row')).toHaveLength(2);
    expect(view.fixture.nativeElement.querySelector('.measurement')).toBeNull();
    expect(view.fixture.nativeElement.querySelector('.participant-additions')).not.toBeNull();
    view.page.session.set({ ...session, status: 'COMPLETED' });
    view.fixture.detectChanges();
    expect(view.fixture.nativeElement.querySelector('.queue')).toBeNull();
    const copy = Array.from(
      view.fixture.nativeElement.querySelectorAll('a') as NodeListOf<HTMLAnchorElement>,
    ).find((link) => link.textContent?.includes('Nowa sesja z tymi zawodnikami'));
    expect(copy?.getAttribute('href')).toBe('/testing-sessions/new?from=8');
  });

  it('lists what will be saved before ending the session', async () => {
    session.participants[0].attempts = [accepted()];
    session.participants.push(second());
    const view = await openWorkspace();
    view.click('Zakończ sesję');
    const dialog = () => view.fixture.nativeElement.querySelector('dialog') as HTMLElement;
    expect(dialog().querySelector('li')?.textContent).toContain('Athlete: 0,31 m');
    expect(dialog().textContent).toContain('Bez zaakceptowanej próby: Jan Gość');
    expect(dialog().textContent).toContain('Nieoznaczeni jako zakończeni: Athlete');
    view.click('Wróć', 'dialog');
    expect(api.end).not.toHaveBeenCalled();
    view.click('Zakończ sesję');
    view.click('Zakończ sesję', 'dialog');
    expect(api.end).toHaveBeenCalledWith(8);
  });

  it('is read-only for people who cannot manage the session', async () => {
    session.canManage = false;
    const view = await openWorkspace();
    expect(view.fixture.nativeElement.textContent).toContain('Możesz tylko przeglądać tę sesję');
    expect(view.fixture.nativeElement.querySelectorAll('main button:not(:disabled)')).toHaveLength(
      0,
    );
  });

  it('shows the current state after a conflict with another trainer', async () => {
    session.participants[0].attempts = [accepted()];
    const view = await openWorkspace();
    api.participant.mockReturnValue(
      throwError(
        () => new HttpErrorResponse({ status: 409, error: { detail: 'Zmieniono sesję.' } }),
      ),
    );
    api.get.mockReturnValue(of({ ...session, participants: [...session.participants, second()] }));
    view.click('Zakończ zawodnika');
    await vi.waitFor(() => expect(view.page.session()?.participants).toHaveLength(2));
    expect(view.page.error()).toBe('Zmieniono sesję.');
    expect(view.page.currentId).toBe(4);
  });

  it('offers only athletes of the session groups', async () => {
    session.groups = [{ id: 1, name: 'Młodzicy' }];
    const view = await openWorkspace();
    const person = {
      firstName: 'Anna',
      lastName: 'Nowak',
      birthYear: 2008,
      gender: 'FEMALE' as const,
      active: true,
      canTrain: true,
    };
    view.page.athletes.set([
      { ...person, id: 7, trainingGroupId: 1 },
      { ...person, id: 9, trainingGroupId: 2 },
    ]);
    expect(view.page.remainingAthletes.map((athlete) => athlete.id)).toEqual([7]);
    expect(view.fixture.nativeElement.querySelector('.session-details').textContent).toContain(
      'Młodzicy',
    );
  });

  it('lets an administrator hand the session to another active trainer', async () => {
    user.set({ roles: ['ADMIN'] });
    session.canManage = false;
    const view = await openWorkspace();
    view.click('Zmień prowadzącego');
    view.click('Wybierz trenera', 'dialog');
    const options = view.fixture.nativeElement.querySelectorAll(
      'dialog .option',
    ) as NodeListOf<HTMLButtonElement>;
    expect([...options].map((option) => option.textContent?.trim())).toEqual([
      'Marek Trener (marek)',
    ]);
    options[0].click();
    view.fixture.detectChanges();
    view.click('Zapisz', 'dialog');
    expect(api.owner).toHaveBeenCalledWith(8, 3);
    expect(view.page.session()?.ownerName).toBe('marek');
    expect(view.fixture.nativeElement.querySelector('dialog')).toBeNull();
  });

  it('connects a known mat again without the list, which stays available', async () => {
    session.participants[0].attempts = [];
    mat.known.set(true);
    const view = await openWorkspace();
    view.click('Połącz ponownie');
    await vi.waitFor(() => expect(view.page.busy()).toBe(false));
    expect(mat.reconnect).toHaveBeenCalled();
    expect(mat.connect).not.toHaveBeenCalled();
    mat.connected.set(false);
    view.fixture.detectChanges();
    view.click('Wybierz matę z listy');
    await vi.waitFor(() => expect(mat.connect).toHaveBeenCalled());
  });

  it('cancels a running measurement on the mat and discards the cancelled result by itself', async () => {
    const attempt = session.participants[0].attempts[0];
    Object.assign(attempt, {
      rawJson: null,
      deviceResultId: null,
      decision: null,
      measurementStatus: null,
    });
    mat.connected.set(true);
    mat.status.set({ state: 1, pendingId: null });
    api.acknowledge.mockImplementation(() => {
      Object.assign(attempt, {
        rawJson: raw,
        measurementStatus: 'CANCELLED',
        acceptable: false,
        acknowledged: true,
      });
      return of({ ...session });
    });
    const view = await openWorkspace();
    view.click('Anuluj pomiar');
    await vi.waitFor(() => expect(mat.cancel).toHaveBeenCalled());
    await vi.waitFor(() => expect(view.page.busy()).toBe(false));
    mat.refreshStatus.mockResolvedValue({ state: 0, pendingId: 'fedcba9876543210' });
    mat.status.set({ state: 0, pendingId: 'fedcba9876543210' });
    view.fixture.detectChanges();
    await vi.waitFor(() => expect(api.decision).toHaveBeenCalledWith(8, 'attempt', 'DISCARD'));
  });

  it('labels simulated measurements', async () => {
    session.participants[0].attempts = [
      { ...accepted(), rawJson: '{"jump_height_m":0.31,"simulated":true}' },
    ];
    mat.connected.set(true);
    mat.status.set({ state: 0, pendingId: null, simulated: true });
    const view = await openWorkspace();
    expect(view.fixture.nativeElement.querySelector('.attempts').textContent).toContain(
      'Symulacja',
    );
    expect(view.fixture.nativeElement.querySelector('.mat-status').textContent).toContain(
      'symulacja',
    );
    view.page.session.set({ ...session, status: 'COMPLETED' });
    view.fixture.detectChanges();
    expect(view.fixture.nativeElement.querySelector('table').textContent).toContain(
      'zaakceptowana, symulacja',
    );
  });
});
