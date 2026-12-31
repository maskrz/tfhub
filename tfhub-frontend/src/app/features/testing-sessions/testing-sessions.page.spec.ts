import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, ParamMap, Router, convertToParamMap } from '@angular/router';
import { Observable, Subject, defer, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TestsApiService } from '../tests/tests-api.service';
import { AuthService } from '../../core/auth/auth.service';
import { ContactMatService } from './contact-mat.service';
import { TestingSession } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import { TestTabsComponent } from '../../shared/test-tabs.component';
import { TestingSessionsPage } from './testing-sessions.page';

describe('testing session recovery', () => {
  const raw = '{"id":"fedcba9876543210"}';
  let session: TestingSession;
  let page: TestingSessionsPage;
  let route: { snapshot: { paramMap: ParamMap }; paramMap: Observable<ParamMap> };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let api: { list: ReturnType<typeof vi.fn>; get: ReturnType<typeof vi.fn>; acknowledge: ReturnType<typeof vi.fn>;
    measurement: ReturnType<typeof vi.fn>; capture: ReturnType<typeof vi.fn>; decision: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>;
    abandon: ReturnType<typeof vi.fn>; add: ReturnType<typeof vi.fn>; addGuest: ReturnType<typeof vi.fn> };
  let mat: { connected: ReturnType<typeof signal<boolean>>; deviceId: string; connect: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof signal<string | null>>; supported: boolean;
    status: ReturnType<typeof signal<{ state: number; pendingId: string | null } | null>>;
    disconnect: ReturnType<typeof vi.fn>;
    refreshStatus: ReturnType<typeof vi.fn>; reconcileSavedResult: ReturnType<typeof vi.fn>;
    retrieveAndPersist: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    sessionStorage.clear();
    session = { canManage: true,
      id: 8, ownerId: 1, ownerName: 'Coach', protocol: 'CMJ', testId: 1, date: '2026-12-21',
      resultType: 'TRAINING', attemptTarget: 3, status: 'ACTIVE', participants: [{
        id: 4, athleteId: 5, athleteName: 'Athlete', sequenceNumber: 1, status: 'PENDING',
        finalValue: null, resultId: null, attempts: [{
          id: 'attempt', sequenceNumber: 1, deviceId: 'mat', deviceResultId: 'fedcba9876543210',
          rawJson: raw, measurementStatus: 'VALID', decision: 'ACCEPT', createdAt: '', receivedAt: '',
          decidedAt: '', acceptable: true, abandoned: false, acknowledged: false,
        }],
      }],
    };
    api = {
      list: vi.fn(() => of([{ ...session, participantCount: session.participants.length }])), get: vi.fn(() => of(session)),
      acknowledge: vi.fn(() => {
        session.participants[0].attempts[0].acknowledged = true;
        return of(session);
      }),
      measurement: vi.fn(() => of(session)), capture: vi.fn(() => of(session)),
      decision: vi.fn(() => of(session)), create: vi.fn(() => of(session)), delete: vi.fn(() => of(undefined)),
      abandon: vi.fn(() => {
        session.participants[0].attempts[0].abandoned = true;
        return of({ ...session });
      }),
      add: vi.fn(() => of(session)), addGuest: vi.fn(() => of(session)),
    };
    mat = {
      connected: signal(false), deviceId: 'mat', error: signal<string | null>(null), supported: true,
      status: signal({ state: 0, pendingId: null }),
      connect: vi.fn(async () => { mat.connected.set(true); }), disconnect: vi.fn(() => mat.connected.set(false)),
      refreshStatus: vi.fn(async () => ({ state: 0, pendingId: null })),
      reconcileSavedResult: vi.fn(async () => {}), retrieveAndPersist: vi.fn(async () => {}),
      start: vi.fn(async () => {}),
    };
    route = { snapshot: { paramMap: convertToParamMap({}) },
      paramMap: defer(() => of(route.snapshot.paramMap)) };
    router = { navigate: vi.fn(async () => true) };
    // The tabs need a real router and have their own tests.
    TestBed.overrideComponent(TestTabsComponent, { set: { imports: [], template: '' } });
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: route },
      { provide: Router, useValue: router },
      { provide: AuthService, useValue: { currentUser: signal({ roles: ['COACH'] }) } },
      { provide: TestingSessionsApiService, useValue: api },
      { provide: AthletesApiService, useValue: { getTrainable: () => of([]) } },
      { provide: TestsApiService, useValue: { getAll: () => of([]) } },
      { provide: ContactMatService, useValue: mat },
    ] });
    page = TestBed.runInInjectionContext(() => new TestingSessionsPage());
  });

  afterEach(() => sessionStorage.clear());

  it('creates a guest-only session using the draft guest controls', async () => {
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.tests.set([{ id: 1, name: 'Skok', unit: 'm', category: 'DISTANCE',
      higherIsBetter: true, active: true, contactMatCode: 'CMJ' }]);
    component.creating = true;
    component.testId = 1;
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input[placeholder="Imię i nazwisko"]') as HTMLInputElement;
    input.value = '  Jan Gość  '; input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const add = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Dodaj osobę'));
    add?.click(); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Jan Gość');
    const create = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Dodaj sesję'));
    expect(create?.disabled).toBe(false);
    create?.click();
    await vi.waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      athleteIds: [], guestNames: ['Jan Gość'],
    })));
  });

  it('switches participant tiles without losing a pending attempt and synchronizes the results table', async () => {
    session.participants[0].attempts[0].decision = null;
    session.participants.push({ id: 6, athleteId: null, athleteName: 'Jan Gość', sequenceNumber: 2,
      status: 'PENDING', finalValue: null, resultId: null, attempts: [] });
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.session.set(session); component.currentId = 4;
    fixture.detectChanges();
    const tiles = fixture.nativeElement.querySelectorAll('.athlete-card') as NodeListOf<HTMLButtonElement>;
    expect(tiles).toHaveLength(2);
    expect(tiles[0].getAttribute('aria-pressed')).toBe('true');
    tiles[1].click(); fixture.detectChanges();
    expect(component.current?.athleteName).toBe('Jan Gość');
    expect(component.unresolved?.id).toBe('attempt');
    expect(component.canStart).toBe(false);
    const athleteLink = Array.from(fixture.nativeElement.querySelectorAll('.athlete-link') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Athlete'));
    athleteLink?.click(); fixture.detectChanges();
    expect(component.current?.athleteName).toBe('Athlete');
    expect(tiles[0].getAttribute('aria-pressed')).toBe('true');
    expect(tiles[1].getAttribute('aria-pressed')).toBe('false');
    const content = fixture.nativeElement as HTMLElement;
    expect(content.querySelector('.connection')!.compareDocumentPosition(content.querySelector('.measurement')!)
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(content.querySelector('.measurement')!.compareDocumentPosition(content.querySelector('.participants')!)
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(content.textContent).not.toContain('Zmień kolejność zawodników');
  });

  it('keeps participant tiles visible in draft and completed sessions', async () => {
    session.participants.push({ id: 6, athleteId: null, athleteName: 'Jan Gość', sequenceNumber: 2,
      status: 'PENDING', finalValue: null, resultId: null, attempts: [] });
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.componentInstance.session.set({ ...session, status: 'DRAFT' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.athlete-card')).toHaveLength(2);
    expect(fixture.nativeElement.textContent).toContain('Jan Gość');
    expect(fixture.nativeElement.querySelector('.participant-additions')).not.toBeNull();
    fixture.componentInstance.session.set({ ...session, status: 'COMPLETED' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.athlete-card')).toHaveLength(2);
    expect(fixture.nativeElement.querySelector('.participant-additions')).toBeNull();
  });

  it('shows accepted attempt counts without a target', async () => {
    session.participants[0].attempts[0].acknowledged = true;
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.componentInstance.session.set(session);
    fixture.componentInstance.currentId = 4;
    fixture.detectChanges();
    const content = fixture.nativeElement as HTMLElement;
    expect(content.querySelector('.measurement')?.textContent).toContain('Próba 2');
    expect(content.querySelector('.measurement')?.textContent).not.toContain('z 3');
    expect(content.querySelector('.athlete-card')?.textContent).toContain('Zaakceptowane próby');
    expect(content.textContent).not.toContain('/ 3');
    expect(content.textContent).not.toContain('Cel osiągnięty');
    expect(content.querySelector('section.card:last-of-type tbody td:last-child')?.textContent?.trim()).toBe('1');
  });

  it('keeps the previous wheel colour while processing and distinguishes a valid result', async () => {
    session.participants[0].attempts = [];
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    const component = fixture.componentInstance;
    component.session.set(session);
    component.currentId = 4;
    fixture.detectChanges();
    component.busy.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.measurement-circle--prepare')?.textContent).toContain('Przetwarzanie');
    component.busy.set(false);
    session.participants[0].attempts.push({
      id: 'attempt', sequenceNumber: 1, deviceId: 'mat', deviceResultId: null, rawJson: null,
      measurementStatus: null, decision: null, createdAt: '', receivedAt: null, decidedAt: null,
      acceptable: false, abandoned: false, acknowledged: false,
    });
    component.session.set({ ...session });
    mat.connected.set(true);
    mat.status.set({ state: 1, pendingId: null });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.measurement-circle--valid')?.textContent).toContain('Można skakać');
    component.busy.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.measurement-circle--valid')?.textContent).toContain('Przetwarzanie');
    component.busy.set(false);
    Object.assign(session.participants[0].attempts[0], { rawJson: raw, acceptable: true });
    component.session.set({ ...session });
    fixture.detectChanges();
    const result = fixture.nativeElement.querySelector('.measurement-circle--valid') as HTMLElement;
    expect(result.textContent).toContain('Prawidłowy wynik');
    expect(result.querySelector('span')?.textContent).toBe('✓✓');
  });

  it('adds a guest during an active session and labels a guest result correctly', async () => {
    const guest = { ...session.participants[0], id: 6, athleteId: null, athleteName: 'Gość',
      finalValue: 0.2, resultId: null, attempts: [] };
    api.addGuest.mockReturnValue(of({ ...session, participants: [...session.participants, guest] }));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.session.set(session); component.currentId = 4; fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('input[placeholder="Imię i nazwisko"]') as HTMLInputElement;
    input.value = '  Gość  '; input.dispatchEvent(new Event('input')); fixture.detectChanges();
    const add = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Dodaj osobę'));
    add?.click();
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    fixture.detectChanges();
    expect(api.addGuest).toHaveBeenCalledWith(8, 'Gość');
    expect(component.session()?.participants).toHaveLength(2);
    expect(fixture.nativeElement.textContent).toContain('Gość');
    expect(fixture.nativeElement.textContent).not.toContain('wynik usunięty lub niedostępny');
  });

  it('searches and adds a registered athlete without listing existing participants', async () => {
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.athletes.set([
      { id: 5, firstName: 'Athlete', lastName: 'Existing', birthYear: 2000, gender: 'MALE', active: true, canTrain: true, trainingGroupId: null },
      { id: 7, firstName: 'Anna', lastName: 'Nowak', birthYear: 2001, gender: 'FEMALE', active: true, canTrain: true, trainingGroupId: null },
      { id: 9, firstName: 'Jan', lastName: 'Inny', birthYear: 2002, gender: 'MALE', active: true, canTrain: true, trainingGroupId: null },
    ]);
    component.session.set(session); component.currentId = 4;
    fixture.detectChanges();
    const dropdown = fixture.nativeElement.querySelector('app-searchable-select-dropdown[label="Dodaj zawodnika z bazy"]') as HTMLElement;
    (dropdown.querySelector('button') as HTMLButtonElement).click(); fixture.detectChanges();
    expect(dropdown.textContent).not.toContain('Existing');
    const search = dropdown.querySelector('input[type="search"]') as HTMLInputElement;
    search.value = 'nowak'; search.dispatchEvent(new Event('input')); fixture.detectChanges();
    expect(dropdown.querySelectorAll('.option')).toHaveLength(1);
    (dropdown.querySelector('.option') as HTMLButtonElement).click(); fixture.detectChanges();
    const add = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.trim() === 'Dodaj');
    add?.click();
    await vi.waitFor(() => expect(api.add).toHaveBeenCalledWith(8, 7));
  });

  it('confirms deletion before removing a session and its stored selection', async () => {
    const pending = new Subject<void>();
    api.delete.mockReturnValue(pending.asObservable());
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.delete-session-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.delete).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('wszystkie próby i powiązane wyniki');
    expect(fixture.nativeElement.textContent).toContain('Usunięcie nie zatrzyma pomiaru na macie');
    (fixture.nativeElement.querySelector('dialog .button--secondary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.delete).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('dialog')).toBeNull();
    (fixture.nativeElement.querySelector('.delete-session-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const confirm = fixture.nativeElement.querySelector('dialog .button--danger') as HTMLButtonElement;
    confirm.click();
    fixture.detectChanges();
    expect(api.delete).toHaveBeenCalledWith(8);
    expect(confirm.disabled).toBe(true);
    expect((fixture.nativeElement.querySelector('dialog .button--secondary') as HTMLButtonElement).disabled).toBe(true);
    expect(component.sessions()).toHaveLength(1);
    pending.next(); pending.complete();
    fixture.detectChanges();
    expect(component.sessions()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('dialog')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Sesja z matą została usunięta.');
  });

  it('keeps the session and dialog when deletion fails, and permits retry', async () => {
    api.delete.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 403 })))
      .mockReturnValueOnce(of(undefined));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.delete-session-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('dialog .button--danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Brak dostępu do usunięcia sesji lub jej wyników.');
    expect(fixture.componentInstance.sessions()).toHaveLength(1);
    (fixture.nativeElement.querySelector('dialog .button--danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.delete).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.sessions()).toHaveLength(0);
  });

  it('renders, searches, filters and sorts sessions using test definitions and protocol fallback', async () => {
    const older: TestingSession = { ...session, id: 2, testId: 2, protocol: 'DJ',
      date: '2026-01-15', ownerName: 'Anna', status: 'COMPLETED', participants: [] };
    const sameDate: TestingSession = { ...session, id: 9, testId: 3, protocol: 'POGO',
      ownerName: 'Jan', status: 'DRAFT', participants: [] };
    api.list.mockReturnValue(of([older, session, sameDate]));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.tests.set([{ id: 1, name: 'Wyskok pionowy', unit: 'm', category: 'DISTANCE',
      higherIsBetter: true, active: true, contactMatCode: 'CMJ' }]);
    fixture.detectChanges();
    const rows = () => Array.from(fixture.nativeElement.querySelectorAll('.session-list tbody tr') as NodeListOf<HTMLTableRowElement>);
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('POGO'), expect.stringContaining('Wyskok pionowy'), expect.stringContaining('DJ'),
    ]);
    expect(rows()[1].textContent).toContain('21.12.2026');
    expect(rows()[2].textContent).toContain('Zakończona');

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type="search"]');
    input.value = 'wyskok COACH';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Wyskok pionowy');
    input.value = 'pogo'; input.dispatchEvent(new Event('input')); fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    component.query.set('');
    component.statusFilter.set('COMPLETED');
    component.dateFrom.set('2026-01-01');
    component.dateTo.set('2026-01-31');
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Anna');
    component.statusFilter.set('');
    component.dateFrom.set(''); component.dateTo.set('');
    component.sortBy('test');
    fixture.detectChanges();
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('DJ'), expect.stringContaining('POGO'), expect.stringContaining('Wyskok pionowy'),
    ]);
    component.query.set('brak');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nie znaleziono sesji pasujących do filtrów.');
  });

  it('shows loading and empty states without presenting an empty list prematurely', async () => {
    const response = new Subject<TestingSession[]>();
    api.list.mockReturnValue(response.asObservable());
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ładowanie sesji z matą');
    expect(fixture.nativeElement.textContent).not.toContain('Brak sesji z matą');
    expect((fixture.nativeElement.querySelector('.new-session') as HTMLButtonElement).disabled).toBe(true);
    response.next([]); response.complete();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Brak sesji z matą do wyświetlenia.');
  });

  it('shows a load error and retries the list request', async () => {
    api.list.mockReturnValueOnce(throwError(() => new Error('Błąd ładowania'))).mockReturnValueOnce(of([session]));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Błąd ładowania');
    expect(fixture.nativeElement.textContent).not.toContain('Brak sesji z matą');
    const retry = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Spróbuj ponownie'));
    retry?.click();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelectorAll('.session-list tbody tr')).toHaveLength(1);
  });

  it('does not reopen a stored session when loading the list', async () => {
    sessionStorage.setItem('tfhub.testing-session', '8');
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    expect(api.get).not.toHaveBeenCalled();
    expect(fixture.componentInstance.session()).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.session-list tbody tr')).toHaveLength(1);
    expect((fixture.nativeElement.querySelector('.new-session') as HTMLButtonElement).disabled).toBe(false);
  });

  it('navigates from the list to the selected session URL', async () => {
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.session-actions button') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    expect(router.navigate).toHaveBeenCalledWith(['/testing-sessions', 8]);
    expect(api.get).not.toHaveBeenCalled();
  });

  it('shows workspace loading errors and retries without showing the list', async () => {
    route.snapshot.paramMap = convertToParamMap({ id: '8' });
    api.get.mockReturnValueOnce(throwError(() => new Error('Nie udało się otworzyć sesji')))
      .mockReturnValueOnce(of(session));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nie udało się otworzyć sesji');
    expect(fixture.nativeElement.querySelector('.session-list')).toBeNull();
    const retry = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Spróbuj ponownie'));
    retry?.click();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    expect(fixture.componentInstance.session()?.id).toBe(8);
    fixture.componentInstance.back();
    await vi.waitFor(() => expect(router.navigate).toHaveBeenCalledWith(['/testing-sessions']));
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
      rawJson: raw, decision: 'ACCEPT', acknowledged: true,
    });
    expect(page.unresolved).toBeUndefined();
  });

  it('restores an unacknowledged capture and retrieves the pending result', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.rawJson = null; attempt.deviceResultId = null; attempt.decision = null;
    mat.refreshStatus.mockResolvedValue({ state: 0, pendingId: 'fedcba9876543210' });
    mat.status.set({ state: 0, pendingId: 'fedcba9876543210' });
    mat.retrieveAndPersist.mockImplementation(async (_id: string, persist: (payload: string) => Promise<void>) => {
      await persist(raw);
    });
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
    api.capture.mockImplementation((_sessionId: number, _participantId: number, attemptId: string) => {
      session.participants[0].attempts = [{
        id: attemptId, sequenceNumber: 1, deviceId: 'mat', deviceResultId: null, rawJson: null,
        measurementStatus: null, decision: null, createdAt: '', receivedAt: null, decidedAt: null,
        acceptable: false, abandoned: false, acknowledged: false,
      }];
      return of({ ...session });
    });
    api.measurement.mockImplementation((_sessionId: number, _attemptId: string, value: string) => {
      Object.assign(session.participants[0].attempts[0], {
        rawJson: value, deviceResultId: 'fedcba9876543210', measurementStatus: 'VALID', acceptable: true,
      });
      return of({ ...session });
    });
    api.decision.mockImplementation((_sessionId: number, _attemptId: string, decision: string) => {
      session.participants[0].attempts[0].decision = decision as 'ACCEPT' | 'DISCARD';
      return of({ ...session });
    });
    mat.retrieveAndPersist.mockImplementation(async (_id: string, persist: (payload: string) => Promise<void>) => {
      await persist(raw);
      expect(api.decision).not.toHaveBeenCalled();
      mat.status.set({ state: 0, pendingId: null });
    });
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.session.set(session);
    component.currentId = 4;
    mat.connected.set(true);
    fixture.detectChanges();
    expect(mat.start).not.toHaveBeenCalled();
    const buttons = () => Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>);
    expect(buttons().map(button => button.textContent)).not.toContain('Pobierz i zapisz wynik / potwierdź ACK');
    buttons().find(button => button.textContent?.includes('Gotowy do próby'))?.click();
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
    buttons().find(button => button.textContent?.includes('Akceptuj'))?.click();
    await vi.waitFor(() => expect(api.decision).toHaveBeenCalled());
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    fixture.detectChanges();
    expect(buttons().find(button => button.textContent?.includes('Gotowy do próby'))?.disabled).toBe(false);
  });

  it('shows a start failure and allows the existing capture to be retried', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.rawJson = null; attempt.deviceResultId = null; attempt.decision = null;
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
    attempt.rawJson = null; attempt.deviceResultId = null; attempt.decision = null;
    mat.status.set({ state: 0, pendingId: 'fedcba9876543210' });
    mat.refreshStatus.mockResolvedValue({ state: 0, pendingId: 'fedcba9876543210' });
    mat.retrieveAndPersist.mockImplementation(async (_id: string, persist: (payload: string) => Promise<void>) => {
      await persist(raw);
      mat.status.set({ state: 0, pendingId: null });
    });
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
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    const click = (text: string, scope = 'main') => {
      const button = Array.from(fixture.nativeElement.querySelectorAll(`${scope} button`) as NodeListOf<HTMLButtonElement>)
        .find(item => item.textContent?.includes(text));
      if (!button) throw new Error(`Missing button: ${text}`);
      button.click();
      fixture.detectChanges();
    };
    return { fixture, page: fixture.componentInstance, click };
  }

  it('cancels an attempt whose measurement never arrived, after confirmation', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.rawJson = null; attempt.deviceResultId = null; attempt.decision = null;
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
    attempt.rawJson = null; attempt.deviceResultId = null; attempt.decision = null;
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
    expect(view.fixture.nativeElement.textContent).toContain('nie dodano do wyników: zawodnik nie był w grupie trenera');
  });

  it('shows an invalid saved result and only allows discarding it', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.measurementStatus = 'INVALID'; attempt.acceptable = false;
    attempt.decision = null; attempt.acknowledged = true;
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.busy()).toBe(false));
    component.session.set(session);
    component.currentId = 4;
    fixture.detectChanges();
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>);
    expect(fixture.nativeElement.textContent).toContain('nieprawidłowy lub niepełny');
    expect(buttons.find(button => button.textContent?.includes('Akceptuj'))?.disabled).toBe(true);
    buttons.find(button => button.textContent?.includes('Odrzuć'))?.click();
    await vi.waitFor(() => expect(api.decision).toHaveBeenCalledWith(8, 'attempt', 'DISCARD'));
  });

  it.each(['CMJ', 'DJ', 'POGO'] as const)('creates a TRAINING session using the selected %s test code', async code => {
    page.tests.set([{ id: 2, name: 'Test', unit: code === 'CMJ' ? 'm' : code === 'DJ' ? 'm/s' : 's',
      category: 'DISTANCE', higherIsBetter: true, active: true, contactMatCode: code }]);
    page.testId = 2;
    page.selected = [5];
    page.create();
    await vi.waitFor(() => expect(api.create).toHaveBeenCalledWith(expect.objectContaining({
      testId: 2, protocol: code, resultType: 'TRAINING', attemptTarget: 3,
    })));
  });

  it.each(['CMJ', 'DJ', 'POGO'] as const)('starts the stored %s protocol only after the coach action', async protocol => {
    session.protocol = protocol;
    session.participants[0].attempts = [];
    page.session.set(session);
    page.currentId = 4;
    mat.connected.set(true);
    expect(mat.start).not.toHaveBeenCalled();
    page.startAttempt();
    await vi.waitFor(() => expect(mat.start).toHaveBeenCalledWith(protocol));
  });

  it('switches athletes without losing an unresolved attempt or starting it for the wrong athlete', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.decision = null;
    session.participants.push({ id: 6, athleteId: 7, athleteName: 'Second', sequenceNumber: 2,
      status: 'PENDING', finalValue: null, resultId: null, attempts: [] });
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

  it('counts accepted attempts only and selects the correct best result', () => {
    session.participants[0].attempts = [
      { ...session.participants[0].attempts[0], rawJson: '{"jump_height_m":0.2}', decision: 'ACCEPT' },
      { ...session.participants[0].attempts[0], id: '2', rawJson: '{"jump_height_m":0.8}', decision: 'DISCARD' },
      { ...session.participants[0].attempts[0], id: '3', rawJson: '{"jump_height_m":0.3}', decision: 'ACCEPT' },
    ];
    page.session.set(session);
    expect(page.accepted(session.participants[0])).toBe(2);
    expect(page.best(session.participants[0])).toBe('0,3');
    session.protocol = 'POGO';
    session.participants[0].attempts[0].rawJson = '{"average_contact_time_ms":200}';
    session.participants[0].attempts[2].rawJson = '{"average_contact_time_ms":100}';
    expect(page.best(session.participants[0])).toBe('0,10');
  });

  it('is read-only for staff who do not own the session', () => {
    session.status = 'ACTIVE';
    session.canManage = false;
    mat.connected.set(true);
    page.session.set(session);
    page.currentId = 4;
    expect(page.canStart).toBe(false);
  });

  it('ends a session only after confirmation', async () => {
    const attempt = session.participants[0].attempts[0];
    attempt.acknowledged = true;
    const end = vi.fn(() => of({ ...session, status: 'COMPLETED' as const }));
    Object.assign(api, { end });
    const view = await openWorkspace();

    view.click('Zakończ sesję');
    expect(view.fixture.nativeElement.querySelector('dialog').textContent).toContain('nie skończyli: 1');
    view.click('Wróć', 'dialog');
    expect(end).not.toHaveBeenCalled();
    view.click('Zakończ sesję');
    view.click('Zakończ sesję', 'dialog');
    expect(end).toHaveBeenCalledWith(8);
  });
});
