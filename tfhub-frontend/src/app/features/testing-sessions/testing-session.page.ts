import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  EMPTY,
  Subject,
  catchError,
  combineLatest,
  distinctUntilChanged,
  finalize,
  firstValueFrom,
  forkJoin,
  map,
  startWith,
  switchMap,
  throwError,
} from 'rxjs';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { AthleteResponse } from '../athletes/athlete.model';
import { TestsApiService } from '../tests/tests-api.service';
import { TestResponse } from '../tests/test.model';
import { hasRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { ContactMatService } from './contact-mat.service';
import {
  ParticipantStatus,
  TestingAttempt,
  TestingParticipant,
  TestingSession,
  participantStatusLabel,
  sessionGroupNames,
  sessionStatusLabel,
  sessionTestName,
} from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import {
  SessionEndSummary,
  TestingSessionEndConfirmationComponent,
} from './testing-session-end-confirmation.component';
import {
  AttemptAction,
  TestingAttemptConfirmationComponent,
} from './testing-attempt-confirmation.component';
import { TestingSessionOwnerDialogComponent } from './testing-session-owner-dialog.component';
import { isAccessDenied } from '../../shared/access-denied';
import { SearchableSelectDropdownComponent } from '../../shared/searchable-select-dropdown.component';
import { RowMenuComponent } from '../../shared/row-menu.component';
import { keepScreenOn } from '../../shared/keep-screen-on';
import { formatDate, formatValue } from '../../shared/format';

/** One session with the contact mat: measuring, the queue of participants and the results. */
@Component({
  selector: 'app-testing-session-page',
  imports: [
    FormsModule,
    RouterLink,
    RowMenuComponent,
    SearchableSelectDropdownComponent,
    TestingAttemptConfirmationComponent,
    TestingSessionEndConfirmationComponent,
    TestingSessionOwnerDialogComponent,
  ],
  templateUrl: './testing-session.page.html',
  styleUrl: './testing-session.page.scss',
})
export class TestingSessionPage implements OnInit {
  private readonly api = inject(TestingSessionsApiService);
  private readonly athletesApi = inject(AthletesApiService);
  private readonly testsApi = inject(TestsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly reload = new Subject<void>();
  readonly mat = inject(ContactMatService);
  readonly session = signal<TestingSession | null>(null);
  readonly athletes = signal<AthleteResponse[]>([]);
  readonly tests = signal<TestResponse[]>([]);
  readonly error = signal<string | null>(null);
  readonly accessDenied = signal(false);
  readonly busy = signal(false);
  readonly retryRequired = signal(false);
  readonly attemptToClose = signal<{
    attempt: TestingAttempt;
    action: AttemptAction;
    athleteName: string;
  } | null>(null);
  readonly endSummary = signal<SessionEndSummary | null>(null);
  readonly ownerDialogOpen = signal(false);
  sessionGuestName = '';
  addAthleteId = 0;
  private readonly currentParticipantId = signal<number | null>(null);
  get currentId(): number | null {
    return this.currentParticipantId();
  }
  set currentId(id: number | null) {
    this.currentParticipantId.set(id);
  }
  readonly measurementColor = signal<'prepare' | 'valid' | 'invalid'>('prepare');
  readonly formatDate = formatDate;
  readonly formatValue = formatValue;
  readonly statusLabel = sessionStatusLabel;
  readonly groupNames = sessionGroupNames;
  readonly participantStatusLabel = participantStatusLabel;

  constructor() {
    keepScreenOn(
      () =>
        this.mat.connected() && this.session()?.status === 'ACTIVE' && !!this.session()?.canManage,
    );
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
      if (
        !session?.canManage ||
        session.status !== 'ACTIVE' ||
        !attempt ||
        !this.mat.connected() ||
        this.busy() ||
        this.retryRequired() ||
        this.mat.deviceId !== attempt.deviceId
      )
        return;
      if ((status?.pendingId && !attempt.rawJson) || (attempt.rawJson && !attempt.acknowledged)) {
        untracked(() => this.retrieve());
      }
    });
  }

  ngOnInit(): void {
    const id$ = this.route.paramMap.pipe(
      map((params) => params.get('id') ?? ''),
      distinctUntilChanged(),
    );
    combineLatest([id$, this.reload.pipe(startWith(undefined))])
      .pipe(
        switchMap(([id]) => {
          this.session.set(null);
          this.error.set(null);
          this.accessDenied.set(false);
          this.busy.set(true);
          const request =
            !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))
              ? throwError(() => new Error('Nieprawidłowy identyfikator sesji z matą.'))
              : forkJoin({
                  session: this.api.get(Number(id)),
                  athletes: this.athletesApi.getTrainable(),
                  tests: this.testsApi.getAll(),
                });
          return request.pipe(
            catchError((error: unknown) => {
              this.showError(error);
              return EMPTY;
            }),
            finalize(() => this.busy.set(false)),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((data) => {
        this.athletes.set(data.athletes);
        this.tests.set(data.tests);
        this.restore(data.session);
      });
  }
  /** Another trainer of the group may have changed the session in the meantime. */
  @HostListener('document:visibilitychange')
  refresh(): void {
    const s = this.session();
    if (document.visibilityState !== 'visible' || !s || s.status === 'COMPLETED' || this.busy())
      return;
    this.api
      .get(s.id)
      .pipe(
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((session) => {
        if (!this.busy() && this.session()?.id === session.id) this.replace(session);
      });
  }
  private replace(session: TestingSession): void {
    this.session.set(session);
    if (!this.current) this.selectFirst(session);
  }
  get isAdmin(): boolean {
    return hasRole(this.auth.currentUser(), 'ADMIN');
  }
  ownerChanged(session: TestingSession | null): void {
    this.ownerDialogOpen.set(false);
    if (session) this.replace(session);
  }
  retryLoad(): void {
    this.reload.next();
  }
  get testName(): string {
    const session = this.session();
    return session ? sessionTestName(session, this.tests()) : 'Sesja z matą';
  }
  get remainingAthletes(): AthleteResponse[] {
    const existing = new Set(this.session()?.participants.map((p) => p.athleteId) ?? []);
    const groups = this.session()?.groups ?? [];
    return this.athletes().filter(
      (athlete) =>
        !existing.has(athlete.id) &&
        (groups.length === 0 || groups.some((group) => group.id === athlete.trainingGroupId)),
    );
  }
  get remainingAthleteOptions(): { id: number; name: string }[] {
    return this.remainingAthletes.map((a) => ({
      id: a.id,
      name: `${a.firstName} ${a.lastName} (${a.birthYear})`,
    }));
  }
  get current(): TestingParticipant | undefined {
    return this.session()?.participants.find((p) => p.id === this.currentId);
  }
  get unresolved(): TestingAttempt | undefined {
    return this.session()
      ?.participants.flatMap((p) => p.attempts)
      .find((a) => !a.abandoned && (a.decision === null || (!!a.rawJson && !a.acknowledged)));
  }
  get currentAttempt(): TestingAttempt | undefined {
    const id = this.unresolved?.id;
    return this.current?.attempts.find((attempt) => attempt.id === id);
  }
  get unresolvedOwner(): TestingParticipant | undefined {
    const id = this.unresolved?.id;
    return this.session()?.participants.find((p) => p.attempts.some((a) => a.id === id));
  }
  get resultUnit(): string {
    return this.session()?.protocol === 'CMJ'
      ? 'm'
      : this.session()?.protocol === 'DJ'
        ? 'm/s'
        : 's';
  }
  get measurementState(): 'prepare' | 'armed' | 'processing' | 'valid' | 'invalid' {
    const attempt = this.currentAttempt;
    if (attempt?.rawJson && !attempt.decision) return attempt.acceptable ? 'valid' : 'invalid';
    if (
      this.busy() ||
      (attempt && this.mat.status()?.pendingId) ||
      (attempt?.rawJson && !attempt.acknowledged)
    )
      return 'processing';
    if (attempt && this.mat.connected() && (this.mat.status()?.state ?? 0) > 0) return 'armed';
    return 'prepare';
  }
  get canStart(): boolean {
    const p = this.current,
      attempt = this.unresolved,
      status = this.mat.status();
    return (
      !!p &&
      !!this.session()?.canManage &&
      this.session()?.status === 'ACTIVE' &&
      p.status === 'PENDING' &&
      !this.busy() &&
      this.mat.connected() &&
      !!status &&
      status.state === 0 &&
      !status.pendingId &&
      (!attempt ||
        (!!this.currentAttempt && !attempt.rawJson && attempt.deviceId === this.mat.deviceId))
    );
  }
  /** How the open attempt can be closed without the mat, or null while the mat can still finish it. */
  get closeAction(): AttemptAction | null {
    const attempt = this.unresolved,
      status = this.mat.status();
    if (!attempt || !this.session()?.canManage || this.session()?.status !== 'ACTIVE') return null;
    const matCanFinish =
      this.mat.connected() && this.mat.deviceId === attempt.deviceId && !this.retryRequired();
    if (attempt.rawJson) return attempt.acknowledged || matCanFinish ? null : 'CLOSE';
    return matCanFinish && (!status || status.state !== 0 || status.pendingId) ? null : 'CANCEL';
  }
  /** The mat is measuring or holds a result, but no attempt in this session is waiting for it. */
  get matNeedsRestart(): boolean {
    const status = this.mat.status();
    return (
      this.mat.connected() &&
      !this.busy() &&
      !this.unresolved &&
      !!status &&
      (status.state !== 0 || !!status.pendingId)
    );
  }
  askToCloseAttempt(action: AttemptAction): void {
    const attempt = this.unresolved;
    if (attempt)
      this.attemptToClose.set({
        attempt,
        action,
        athleteName: this.unresolvedOwner?.athleteName ?? '',
      });
  }
  attemptDialogClosed(confirmed: boolean): void {
    const s = this.session(),
      pending = this.attemptToClose();
    this.attemptToClose.set(null);
    if (!confirmed || !s || !pending) return;
    this.run(async () => {
      this.session.set(
        await firstValueFrom(
          pending.action === 'CANCEL'
            ? this.api.abandon(s.id, pending.attempt.id)
            : this.api.acknowledge(s.id, pending.attempt.id),
        ),
      );
      this.retryRequired.set(false);
    });
  }
  missingResultText(participant: TestingParticipant): string {
    switch (participant.resultOmittedReason) {
      case 'NOT_TRAINED':
        return 'nie dodano do wyników: zawodnik nie był w grupie trenera';
      case 'INACTIVE':
        return 'nie dodano do wyników: zawodnik był nieaktywny';
      default:
        return 'wynik usunięty lub niedostępny';
    }
  }
  primaryMetric(attempt: TestingAttempt): { value: number; unit: string } | null {
    if (!attempt.rawJson) return null;
    const fields = JSON.parse(attempt.rawJson) as Record<string, unknown>;
    const protocol = this.session()?.protocol;
    const value =
      fields[
        protocol === 'CMJ' ? 'jump_height_m' : protocol === 'DJ' ? 'rsi' : 'average_contact_time_ms'
      ];
    return typeof value === 'number'
      ? {
          value: protocol === 'POGO' ? value / 1000 : value,
          unit: protocol === 'CMJ' ? 'm' : protocol === 'DJ' ? 'm/s' : 's',
        }
      : null;
  }
  best(participant: TestingParticipant): string {
    if (participant.finalValue !== null)
      return formatValue(participant.finalValue, this.resultUnit);
    const values = participant.attempts
      .filter((a) => a.decision === 'ACCEPT')
      .map((a) => this.primaryMetric(a)?.value)
      .filter((value): value is number => value !== undefined);
    if (!values.length) return '—';
    return formatValue(
      this.session()?.protocol === 'POGO' ? Math.min(...values) : Math.max(...values),
      this.resultUnit,
    );
  }
  selectParticipant(participant: TestingParticipant): void {
    this.currentId = participant.id;
  }
  accepted(participant: TestingParticipant): number {
    return participant.attempts.filter((a) => a.decision === 'ACCEPT').length;
  }
  /** The next person who still waits, looking from the current one down and then from the top. */
  get nextParticipant(): TestingParticipant | undefined {
    const participants = this.session()?.participants ?? [];
    const index = participants.findIndex((p) => p.id === this.currentId);
    return [...participants.slice(index + 1), ...participants.slice(0, Math.max(index, 0))].find(
      (p) => p.status === 'PENDING',
    );
  }
  get waitingCount(): number {
    return this.session()?.participants.filter((p) => p.status === 'PENDING').length ?? 0;
  }
  /** Ends the current person's turn: finished with a result, skipped without one. */
  finishCurrent(): void {
    const s = this.session(),
      p = this.current,
      next = this.nextParticipant;
    if (!s || !p || this.unresolved) return;
    this.run(async () => {
      this.session.set(
        await firstValueFrom(
          this.api.participant(s.id, p.id, this.accepted(p) ? 'FINISHED' : 'SKIPPED'),
        ),
      );
      if (next) this.currentId = next.id;
    });
  }
  canRemove(p: TestingParticipant): boolean {
    return (this.session()?.participants.length ?? 0) > 1 && p.attempts.every((a) => a.abandoned);
  }
  remove(p: TestingParticipant): void {
    const s = this.session();
    if (!s) return;
    this.run(async () => {
      const session = await firstValueFrom(this.api.remove(s.id, p.id));
      this.session.set(session);
      if (this.currentId === p.id) this.selectFirst(session);
    });
  }
  move(index: number, step: -1 | 1): void {
    const s = this.session();
    if (!s) return;
    const ids = s.participants.map((p) => p.id);
    [ids[index], ids[index + step]] = [ids[index + step], ids[index]];
    this.update(this.api.reorder(s.id, ids));
  }
  attemptLabel(attempt: TestingAttempt): string {
    if (attempt.abandoned || attempt.measurementStatus === 'CANCELLED') return 'anulowana';
    return attempt.decision === 'ACCEPT'
      ? 'zaakceptowana'
      : attempt.decision === 'DISCARD'
        ? 'odrzucona'
        : 'oczekuje';
  }
  changeDecision(attempt: TestingAttempt): void {
    const s = this.session();
    if (s && attempt.decision)
      this.update(
        this.api.decision(s.id, attempt.id, attempt.decision === 'ACCEPT' ? 'DISCARD' : 'ACCEPT'),
      );
  }
  startSession(): void {
    const s = this.session();
    if (s) this.update(this.api.start(s.id));
  }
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
    const s = this.session(),
      name = this.sessionGuestName.trim();
    if (!s || !name || name.length > 201) return;
    this.run(async () => {
      this.session.set(await firstValueFrom(this.api.addGuest(s.id, name)));
      this.sessionGuestName = '';
    });
  }
  changeStatus(p: TestingParticipant, status: ParticipantStatus): void {
    const s = this.session();
    if (s) this.update(this.api.participant(s.id, p.id, status));
  }
  /** Uses the mat chosen before; `choose` opens the browser's list. */
  connect(choose = false): void {
    this.run(async () => {
      await (choose || !this.mat.known() ? this.mat.connect() : this.mat.reconnect());
      this.retryRequired.set(false);
    });
  }
  disconnect(): void {
    this.mat.disconnect();
  }
  /** The mat answers with a cancelled result, which is saved and discarded like any other. */
  cancelMeasurement(): void {
    this.run(() => this.mat.cancel());
  }
  isSimulated(attempt: TestingAttempt): boolean {
    return (
      !!attempt.rawJson &&
      (JSON.parse(attempt.rawJson) as { simulated?: unknown }).simulated === true
    );
  }
  retry(): void {
    this.run(async () => {
      await this.mat.refreshStatus();
      this.retryRequired.set(false);
    });
  }
  startAttempt(): void {
    const s = this.session(),
      p = this.current;
    const attempt = this.unresolved;
    if (
      !s ||
      !p ||
      !this.canStart ||
      (attempt &&
        (!this.currentAttempt || attempt.rawJson || attempt.deviceId !== this.mat.deviceId))
    )
      return;
    this.run(async () => {
      const status = await this.mat.refreshStatus();
      if (status.state !== 0 || status.pendingId)
        throw new Error('Mata nie jest gotowa lub ma oczekujący wynik.');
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
    const s = this.session(),
      attempt = this.unresolved;
    if (!s || !attempt) return;
    this.run(async () => {
      try {
        if (attempt.deviceId !== this.mat.deviceId)
          throw new Error('Połącz tę samą matę, na której rozpoczęto próbę.');
        const status = await this.mat.refreshStatus();
        if (attempt.rawJson) {
          await this.reconcile(attempt);
          return;
        }
        if (!status.pendingId) throw new Error('Mata nie zgłasza oczekującego wyniku.');
        await this.mat.retrieveAndPersist(status.pendingId, async (raw) => {
          this.session.set(await firstValueFrom(this.api.measurement(s.id, attempt.id, raw)));
        });
        const session = await firstValueFrom(this.api.acknowledge(s.id, attempt.id));
        this.session.set(session);
        const saved = session.participants
          .flatMap((p) => p.attempts)
          .find((a) => a.id === attempt.id);
        // Nothing was measured, so there is no decision for the coach to make.
        if (saved?.measurementStatus === 'CANCELLED' && !saved.decision) {
          this.session.set(await firstValueFrom(this.api.decision(s.id, attempt.id, 'DISCARD')));
        }
      } catch (error) {
        this.retryRequired.set(true);
        throw error;
      }
    });
  }
  private async reconcile(attempt: TestingAttempt): Promise<void> {
    const s = this.session();
    if (!s || !attempt.rawJson || !attempt.deviceResultId)
      throw new Error('Brak zapisanego wyniku do uzgodnienia.');
    if (attempt.deviceId !== this.mat.deviceId)
      throw new Error('Połącz tę samą matę, na której rozpoczęto próbę.');
    await this.mat.reconcileSavedResult(attempt.deviceResultId);
    this.session.set(await firstValueFrom(this.api.acknowledge(s.id, attempt.id)));
  }
  decide(attempt: TestingAttempt, decision: 'ACCEPT' | 'DISCARD'): void {
    const s = this.session();
    if (s && attempt.rawJson && !attempt.decision)
      this.update(this.api.decision(s.id, attempt.id, decision));
  }
  get instruction(): string {
    switch (this.session()?.protocol) {
      case 'CMJ':
        return 'Zawodnik staje na macie i przygotowuje się do wyskoku z zamachem.';
      case 'DJ':
        return 'Zawodnik przygotowuje się do testu drop jump.';
      case 'POGO':
        return 'Zawodnik przygotowuje się do serii 10 skoków.';
      default:
        return '';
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
    ].flatMap((item) =>
      typeof fields[item.key] === 'number'
        ? [{ label: item.label, unit: item.unit, value: fields[item.key] as number }]
        : [],
    );
  }
  end(): void {
    const s = this.session();
    if (!s || this.busy() || this.unresolved) return;
    const withResult = s.participants.filter((p) => this.accepted(p) > 0);
    this.endSummary.set({
      results: withResult.map((p) => ({
        id: p.id,
        name: p.athleteName,
        guest: p.athleteId === null,
        value: `${this.best(p)} ${this.resultUnit}`,
      })),
      withoutResult: s.participants.filter((p) => this.accepted(p) === 0).map((p) => p.athleteName),
      unfinished: withResult.filter((p) => p.status === 'PENDING').map((p) => p.athleteName),
    });
  }
  endDialogClosed(confirmed: boolean): void {
    this.endSummary.set(null);
    const s = this.session();
    if (confirmed && s) this.update(this.api.end(s.id));
  }
  private update(request: ReturnType<TestingSessionsApiService['get']>): void {
    this.run(async () => this.session.set(await firstValueFrom(request)));
  }
  private restore(session: TestingSession): void {
    this.retryRequired.set(false);
    this.session.set(session);
    this.selectFirst(session);
  }
  private selectFirst(session: TestingSession): void {
    this.currentId =
      session.participants.find((p) =>
        p.attempts.some(
          (a) => !a.abandoned && (a.decision === null || (!!a.rawJson && !a.acknowledged)),
        ),
      )?.id ??
      session.participants.find((p) => p.status === 'PENDING')?.id ??
      session.participants[0]?.id ??
      null;
  }
  private run(action: () => Promise<void>): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    action()
      .catch((error: unknown) => this.showError(error))
      .finally(() => this.busy.set(false));
  }
  private showError(error: unknown): void {
    this.accessDenied.set(isAccessDenied(error));
    if (error instanceof HttpErrorResponse) {
      this.error.set(
        error.error?.detail || 'Operacja nie powiodła się. Sprawdź uprawnienia i dane sesji.',
      );
      // A conflict usually means that another trainer changed the session; show its current state.
      if (error.status === 409) setTimeout(() => this.refresh());
    } else this.error.set(error instanceof Error ? error.message : 'Operacja nie powiodła się.');
  }
}
