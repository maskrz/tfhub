import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { EMPTY, Subject, catchError, combineLatest, distinctUntilChanged, finalize, firstValueFrom, forkJoin, map, of, startWith, switchMap, throwError } from 'rxjs';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { AthleteResponse } from '../athletes/athlete.model';
import { TestsApiService } from '../tests/tests-api.service';
import { TestResponse } from '../tests/test.model';
import { hasRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { ContactMatService } from './contact-mat.service';
import { ParticipantStatus, TestingAttempt, TestingParticipant, TestingSession, TestingSessionSummary } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import { TestingSessionDeleteConfirmationComponent } from './testing-session-delete-confirmation.component';
import { TestingSessionEndConfirmationComponent } from './testing-session-end-confirmation.component';
import { AttemptAction, TestingAttemptConfirmationComponent } from './testing-attempt-confirmation.component';
import { SearchableSelectDropdownComponent } from '../../shared/searchable-select-dropdown.component';
import { MultiSelectDropdownComponent } from '../../shared/multi-select-dropdown.component';
import { formatDate, formatValue } from '../../shared/format';
import { FilterBarComponent } from '../../shared/filter-bar.component';
import { TrashIconComponent } from '../../shared/trash-icon.component';
import { TestTabsComponent } from '../../shared/test-tabs.component';

@Component({
  selector: 'app-testing-sessions-page',
  imports: [FilterBarComponent, TestTabsComponent, TrashIconComponent, FormsModule, TestingSessionDeleteConfirmationComponent, TestingAttemptConfirmationComponent,
    TestingSessionEndConfirmationComponent,
    SearchableSelectDropdownComponent, MultiSelectDropdownComponent],
  templateUrl: './testing-sessions.page.html',
  styleUrl: './testing-sessions.page.scss',
})
export class TestingSessionsPage implements OnInit {
  private readonly api = inject(TestingSessionsApiService);
  private readonly athletesApi = inject(AthletesApiService);
  private readonly testsApi = inject(TestsApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reload = new Subject<void>();
  readonly mat = inject(ContactMatService);
  readonly sessions = signal<TestingSessionSummary[]>([]);
  readonly session = signal<TestingSession | null>(null);
  readonly athletes = signal<AthleteResponse[]>([]);
  readonly tests = signal<TestResponse[]>([]);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  readonly retryRequired = signal(false);
  readonly sessionToDelete = signal<TestingSessionSummary | null>(null);
  readonly attemptToClose = signal<{ attempt: TestingAttempt; action: AttemptAction; athleteName: string } | null>(null);
  readonly endConfirmationOpen = signal(false);
  readonly deletionMessage = signal<string | null>(null);
  readonly loaded = signal(false);
  readonly query = signal('');
  readonly statusFilter = signal<'' | TestingSession['status']>('');
  readonly dateFrom = signal('');
  readonly dateTo = signal('');
  readonly sortColumn = signal<'test' | 'date' | 'participants'>('date');
  readonly sortDirection = signal<'asc' | 'desc'>('desc');
  readonly activeFilterCount = computed(() =>
    [this.dateFrom() || this.dateTo(), this.statusFilter()].filter(Boolean).length);
  readonly visibleSessions = computed(() => {
    const terms = this.query().trim().toLocaleLowerCase('pl').split(/\s+/).filter(Boolean);
    const status = this.statusFilter(), from = this.dateFrom(), to = this.dateTo();
    const column = this.sortColumn(), direction = this.sortDirection() === 'asc' ? 1 : -1;
    return this.sessions().filter(session => {
      if (status && session.status !== status) return false;
      if (from && session.date < from) return false;
      if (to && session.date > to) return false;
      const text = `${this.sessionTestName(session)} ${session.protocol} ${session.ownerName}`
        .toLocaleLowerCase('pl');
      return terms.every(term => text.includes(term));
    }).sort((left, right) => {
      let comparison: number;
      if (column === 'participants') comparison = left.participantCount - right.participantCount;
      else if (column === 'date') comparison = left.date.localeCompare(right.date);
      else comparison = this.sessionTestName(left).localeCompare(this.sessionTestName(right), 'pl', {
        sensitivity: 'base', numeric: true,
      });
      return (comparison || left.id - right.id) * direction;
    });
  });
  testId = 0;
  date = this.localDate();
  selected: number[] = [];
  guestNames: string[] = [];
  newGuestName = '';
  sessionGuestName = '';
  addAthleteId = 0;
  private readonly currentParticipantId = signal<number | null>(null);
  get currentId(): number | null { return this.currentParticipantId(); }
  set currentId(id: number | null) { this.currentParticipantId.set(id); }
  creating = false;
  readonly measurementColor = signal<'prepare' | 'valid' | 'invalid'>('prepare');

  constructor() {
    effect(() => {
      const state = this.measurementState;
      if (state !== 'processing') {
        this.measurementColor.set(state === 'armed' ? 'valid' : state);
      }
    });
    effect(() => {
      const session = this.session();
      const attempt = this.unresolved;
      const status = this.mat.status();
      if (!session?.canManage || session.status !== 'ACTIVE' || !attempt || !this.mat.connected() ||
          this.busy() || this.retryRequired() || this.mat.deviceId !== attempt.deviceId) return;
      if ((status?.pendingId && !attempt.rawJson) || (attempt.rawJson && !attempt.acknowledged)) {
        untracked(() => this.retrieve());
      }
    });
  }

  ngOnInit(): void {
    const id$ = this.route.paramMap.pipe(map(params => params.get('id')), distinctUntilChanged());
    combineLatest([id$, this.reload.pipe(startWith(undefined))]).pipe(
      switchMap(([id]) => {
        this.session.set(null);
        this.loaded.set(false);
        this.error.set(null);
        this.busy.set(true);
        const request = id !== null && (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
          ? throwError(() => new Error('Nieprawidłowy identyfikator sesji z matą.'))
          : forkJoin({
            sessions: id === null ? this.api.list() : of([]),
            session: id === null ? of(null) : this.api.get(Number(id)),
            athletes: this.athletesApi.getTrainable(),
            tests: this.testsApi.getAll(),
          });
        return request.pipe(
          map(data => ({ ...data, id })),
          catchError((error: unknown) => { this.showError(error); return EMPTY; }),
          finalize(() => this.busy.set(false)),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(data => {
      this.athletes.set(data.athletes); this.tests.set(data.tests);
      if (data.session) this.restore(data.session);
      else this.sessions.set(data.sessions);
      this.loaded.set(true);
    });
  }
  get canCreate(): boolean { return hasRole(this.auth.currentUser(), 'COACH'); }
  retryLoad(): void { this.reload.next(); }
  get workspace(): boolean { return this.route.snapshot.paramMap.has('id'); }
  sessionTestName(session: Pick<TestingSession, 'testId' | 'protocol'>): string {
    return this.tests().find(test => test.id === session.testId)?.name ?? session.protocol;
  }
  statusLabel(status: TestingSession['status']): string {
    return status === 'DRAFT' ? 'Przygotowanie' : status === 'ACTIVE' ? 'Aktywna' : 'Zakończona';
  }
  readonly formatDate = formatDate;
  readonly formatValue = formatValue;
  sortBy(column: 'test' | 'date' | 'participants'): void {
    if (this.sortColumn() === column) {
      this.sortDirection.update(direction => direction === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortColumn.set(column);
      this.sortDirection.set('asc');
    }
  }
  get filteredTests(): TestResponse[] {
    return this.tests().filter(test => test.active &&
      (test.contactMatCode === 'CMJ' || test.contactMatCode === 'DJ' || test.contactMatCode === 'POGO'));
  }
  get remainingAthletes(): AthleteResponse[] {
    const existing = new Set(this.session()?.participants.map(p => p.athleteId) ?? []);
    return this.athletes().filter(athlete => !existing.has(athlete.id));
  }
  get athleteOptions(): { id: number; name: string }[] {
    return this.athletes().map(a => ({ id: a.id, name: `${a.firstName} ${a.lastName} (${a.birthYear})` }));
  }
  get remainingAthleteOptions(): { id: number; name: string }[] {
    return this.remainingAthletes.map(a => ({ id: a.id, name: `${a.firstName} ${a.lastName} (${a.birthYear})` }));
  }
  get current(): TestingParticipant | undefined {
    return this.session()?.participants.find(p => p.id === this.currentId);
  }
  get unresolved(): TestingAttempt | undefined {
    return this.session()?.participants.flatMap(p => p.attempts)
      .find(a => !a.abandoned && (a.decision === null || (!!a.rawJson && !a.acknowledged)));
  }
  get currentAttempt(): TestingAttempt | undefined {
    const id = this.unresolved?.id;
    return this.current?.attempts.find(attempt => attempt.id === id);
  }
  get unresolvedOwner(): TestingParticipant | undefined {
    const id = this.unresolved?.id;
    return this.session()?.participants.find(p => p.attempts.some(a => a.id === id));
  }
  get testName(): string {
    return this.tests().find(test => test.id === this.session()?.testId)?.name ?? this.session()?.protocol ?? '';
  }
  get resultUnit(): string {
    return this.session()?.protocol === 'CMJ' ? 'm' : this.session()?.protocol === 'DJ' ? 'm/s' : 's';
  }
  get measurementState(): 'prepare' | 'armed' | 'processing' | 'valid' | 'invalid' {
    const attempt = this.currentAttempt;
    if (attempt?.rawJson && !attempt.decision) return attempt.acceptable ? 'valid' : 'invalid';
    if (this.busy() || (attempt && this.mat.status()?.pendingId) || (attempt?.rawJson && !attempt.acknowledged)) return 'processing';
    if (attempt && this.mat.connected() && (this.mat.status()?.state ?? 0) > 0) return 'armed';
    return 'prepare';
  }
  get canStart(): boolean {
    const p = this.current, attempt = this.unresolved, status = this.mat.status();
    return !!p && !!this.session()?.canManage && this.session()?.status === 'ACTIVE' && p.status === 'PENDING' && !this.busy()
      && this.mat.connected() && !!status && status.state === 0 && !status.pendingId
      && (!attempt || (!!this.currentAttempt && !attempt.rawJson && attempt.deviceId === this.mat.deviceId));
  }
  /** How the open attempt can be closed without the mat, or null while the mat can still finish it. */
  get closeAction(): AttemptAction | null {
    const attempt = this.unresolved, status = this.mat.status();
    if (!attempt || !this.session()?.canManage || this.session()?.status !== 'ACTIVE') return null;
    const matCanFinish = this.mat.connected() && this.mat.deviceId === attempt.deviceId && !this.retryRequired();
    if (attempt.rawJson) return attempt.acknowledged || matCanFinish ? null : 'CLOSE';
    return matCanFinish && (!status || status.state !== 0 || status.pendingId) ? null : 'CANCEL';
  }
  /** The mat is measuring or holds a result, but no attempt in this session is waiting for it. */
  get matNeedsRestart(): boolean {
    const status = this.mat.status();
    return this.mat.connected() && !this.busy() && !this.unresolved && !!status && (status.state !== 0 || !!status.pendingId);
  }
  askToCloseAttempt(action: AttemptAction): void {
    const attempt = this.unresolved;
    if (attempt) this.attemptToClose.set({ attempt, action, athleteName: this.unresolvedOwner?.athleteName ?? '' });
  }
  attemptDialogClosed(confirmed: boolean): void {
    const s = this.session(), pending = this.attemptToClose();
    this.attemptToClose.set(null);
    if (!confirmed || !s || !pending) return;
    this.run(async () => {
      this.session.set(await firstValueFrom(pending.action === 'CANCEL'
        ? this.api.abandon(s.id, pending.attempt.id)
        : this.api.acknowledge(s.id, pending.attempt.id)));
      this.retryRequired.set(false);
    });
  }
  missingResultText(participant: TestingParticipant): string {
    switch (participant.resultOmittedReason) {
      case 'NOT_TRAINED': return 'nie dodano do wyników: zawodnik nie był w grupie trenera';
      case 'INACTIVE': return 'nie dodano do wyników: zawodnik był nieaktywny';
      default: return 'wynik usunięty lub niedostępny';
    }
  }
  primaryMetric(attempt: TestingAttempt): { value: number; unit: string } | null {
    if (!attempt.rawJson) return null;
    const fields = JSON.parse(attempt.rawJson) as Record<string, unknown>;
    const protocol = this.session()?.protocol;
    const value = fields[protocol === 'CMJ' ? 'jump_height_m' : protocol === 'DJ' ? 'rsi' : 'average_contact_time_ms'];
    return typeof value === 'number' ? { value: protocol === 'POGO' ? value / 1000 : value,
      unit: protocol === 'CMJ' ? 'm' : protocol === 'DJ' ? 'm/s' : 's' } : null;
  }
  best(participant: TestingParticipant): string {
    if (participant.finalValue !== null) return formatValue(participant.finalValue, this.resultUnit);
    const values = participant.attempts.filter(a => a.decision === 'ACCEPT')
      .map(a => this.primaryMetric(a)?.value).filter((value): value is number => value !== undefined);
    if (!values.length) return '—';
    return formatValue(this.session()?.protocol === 'POGO' ? Math.min(...values) : Math.max(...values), this.resultUnit);
  }
  selectParticipant(participant: TestingParticipant): void { this.currentId = participant.id; }
  accepted(participant: TestingParticipant): number { return participant.attempts.filter(a => a.decision === 'ACCEPT').length; }
  addGuestToDraft(): void {
    const name = this.newGuestName.trim();
    if (!name || name.length > 201) return;
    this.guestNames = [...this.guestNames, name];
    this.newGuestName = '';
  }
  removeGuestFromDraft(index: number): void {
    this.guestNames = this.guestNames.filter((_, i) => i !== index);
  }
  create(): void {
    const code = this.filteredTests.find(test => test.id === Number(this.testId))?.contactMatCode;
    if (!code) { this.error.set('Wybierz test maty kontaktowej.'); return; }
    this.run(async () => {
      const session = await firstValueFrom(this.api.create({ protocol: code, testId: Number(this.testId),
        date: this.date, resultType: 'TRAINING', attemptTarget: 3, athleteIds: this.selected, guestNames: this.guestNames }));
      this.creating = false; this.selected = []; this.guestNames = []; this.newGuestName = '';
      if (!await this.router.navigate(['/testing-sessions', session.id])) {
        throw new Error('Nie udało się otworzyć utworzonej sesji. Otwórz ją z listy.');
      }
    });
  }
  open(session: Pick<TestingSession, 'id'>): void {
    this.run(async () => {
      if (!await this.router.navigate(['/testing-sessions', session.id])) throw new Error('Nie udało się otworzyć sesji.');
    });
  }
  deleted(id: number): void {
    this.sessions.update(sessions => sessions.filter(session => session.id !== id));
    this.sessionToDelete.set(null);
    this.deletionMessage.set('Sesja z matą została usunięta.');
  }
  back(): void {
    this.run(async () => {
      if (!await this.router.navigate(['/testing-sessions'])) throw new Error('Nie udało się wrócić do listy.');
    });
  }
  startSession(): void { const s = this.session(); if (s) this.update(this.api.start(s.id)); }
  changeDate(input: HTMLInputElement): void {
    const s = this.session();
    if (!s) return;
    const value = input.value;
    input.value = s.date;
    if (value && value !== s.date) this.update(this.api.date(s.id, value));
  }
  addAthlete(): void {
    const s = this.session();
    if (!s || !this.addAthleteId) return;
    this.run(async () => {
      this.session.set(await firstValueFrom(this.api.add(s.id, Number(this.addAthleteId))));
      this.addAthleteId = 0;
    });
  }
  addGuest(): void {
    const s = this.session(), name = this.sessionGuestName.trim();
    if (!s || !name || name.length > 201) return;
    this.run(async () => {
      this.session.set(await firstValueFrom(this.api.addGuest(s.id, name)));
      this.sessionGuestName = '';
    });
  }
  changeStatus(p: TestingParticipant, status: ParticipantStatus): void {
    const s = this.session(); if (s) this.update(this.api.participant(s.id, p.id, status));
  }
  connect(): void {
    this.run(async () => {
      await this.mat.connect();
      this.retryRequired.set(false);
    });
  }
  disconnect(): void { this.mat.disconnect(); }
  retry(): void {
    this.run(async () => {
      await this.mat.refreshStatus();
      this.retryRequired.set(false);
    });
  }
  startAttempt(): void {
    const s = this.session(), p = this.current;
    const attempt = this.unresolved;
    if (!s || !p || !this.canStart || (attempt && (!this.currentAttempt || attempt.rawJson || attempt.deviceId !== this.mat.deviceId))) return;
    this.run(async () => {
      const status = await this.mat.refreshStatus();
      if (status.state !== 0 || status.pendingId) throw new Error('Mata nie jest gotowa lub ma oczekujący wynik.');
      const deviceId = this.mat.deviceId;
      if (!deviceId) throw new Error('Połącz matę przed rozpoczęciem pomiaru.');
      if (!attempt) {
        const id = crypto.randomUUID();
        this.session.set(await firstValueFrom(this.api.capture(s.id, p.id, id, deviceId)));
      }
      this.retryRequired.set(false);
      await this.mat.start(s.protocol);
    });
  }
  retrieve(): void {
    const s = this.session(), attempt = this.unresolved;
    if (!s || !attempt) return;
    this.run(async () => {
      try {
      if (attempt.deviceId !== this.mat.deviceId) throw new Error('Połącz tę samą matę, na której rozpoczęto próbę.');
      const status = await this.mat.refreshStatus();
      if (attempt.rawJson) {
        await this.reconcile(attempt);
        return;
      }
      if (!status.pendingId) throw new Error('Mata nie zgłasza oczekującego wyniku.');
      await this.mat.retrieveAndPersist(status.pendingId, async raw => {
        this.session.set(await firstValueFrom(this.api.measurement(s.id, attempt.id, raw)));
      });
      this.session.set(await firstValueFrom(this.api.acknowledge(s.id, attempt.id)));
      } catch (error) {
        this.retryRequired.set(true);
        throw error;
      }
    });
  }
  private async reconcile(attempt: TestingAttempt): Promise<void> {
    const s = this.session();
    if (!s || !attempt.rawJson || !attempt.deviceResultId) throw new Error('Brak zapisanego wyniku do uzgodnienia.');
    if (attempt.deviceId !== this.mat.deviceId) throw new Error('Połącz tę samą matę, na której rozpoczęto próbę.');
    await this.mat.reconcileSavedResult(attempt.deviceResultId);
    this.session.set(await firstValueFrom(this.api.acknowledge(s.id, attempt.id)));
  }
  decide(attempt: TestingAttempt, decision: 'ACCEPT' | 'DISCARD'): void {
    const s = this.session();
    if (s && attempt.rawJson && !attempt.decision) this.update(this.api.decision(s.id, attempt.id, decision));
  }
  get instruction(): string {
    switch (this.session()?.protocol) {
      case 'CMJ': return 'Zawodnik staje na macie i przygotowuje się do wyskoku z zamachem.';
      case 'DJ': return 'Zawodnik przygotowuje się do testu drop jump.';
      case 'POGO': return 'Zawodnik przygotowuje się do serii 10 skoków.';
      default: return '';
    }
  }
  metrics(attempt: TestingAttempt): { label: string; value: number; unit: string }[] {
    if (!attempt.rawJson) return [];
    const payload: unknown = JSON.parse(attempt.rawJson);
    if (!payload || typeof payload !== 'object') return [];
    const fields = payload as Record<string, unknown>;
    return [
      { key: 'jump_height_m', label: 'Wysokość skoku', unit: 'm' },
      { key: 'flight_time_ms', label: 'Czas lotu', unit: 'ms' },
      { key: 'contact_time_ms', label: 'Czas kontaktu', unit: 'ms' },
      { key: 'rsi', label: 'RSI', unit: 'm/s' },
      { key: 'completed_jumps', label: 'Wykonane skoki', unit: '' },
      { key: 'average_contact_time_ms', label: 'Średni czas kontaktu', unit: 'ms' },
      { key: 'average_jump_height_m', label: 'Średnia wysokość skoku', unit: 'm' },
      { key: 'reason_code', label: 'Kod przyczyny', unit: '' },
    ].flatMap(item => typeof fields[item.key] === 'number' ?
      [{ label: item.label, unit: item.unit, value: fields[item.key] as number }] : []);
  }
  end(): void { if (this.session() && !this.busy()) this.endConfirmationOpen.set(true); }
  waitingCount(session: TestingSession): number {
    return session.participants.filter(participant => participant.status === 'PENDING').length;
  }
  endDialogClosed(confirmed: boolean): void {
    this.endConfirmationOpen.set(false);
    const s = this.session();
    if (confirmed && s) this.update(this.api.end(s.id));
  }
  private update(request: ReturnType<TestingSessionsApiService['get']>): void {
    this.run(async () => this.session.set(await firstValueFrom(request)));
  }
  private restore(session: TestingSession): void {
    this.retryRequired.set(false);
    this.session.set(session);
    this.currentId = session.participants.find(p => p.attempts.some(a =>
      !a.abandoned && (a.decision === null || (!!a.rawJson && !a.acknowledged))))?.id ??
      session.participants.find(p => p.status === 'PENDING')?.id ?? session.participants[0]?.id ?? null;
  }
  localDate(): string {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  private run(action: () => Promise<void>): void {
    if (this.busy()) return;
    this.busy.set(true); this.error.set(null);
    action().catch((error: unknown) => this.showError(error)).finally(() => this.busy.set(false));
  }
  private showError(error: unknown): void {
    if (error instanceof HttpErrorResponse) {
      this.error.set(error.error?.detail || 'Operacja nie powiodła się. Sprawdź uprawnienia i dane sesji.');
    } else this.error.set(error instanceof Error ? error.message : 'Operacja nie powiodła się.');
  }
}
