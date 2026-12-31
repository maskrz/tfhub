import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { EMPTY, catchError, finalize, firstValueFrom, forkJoin, of } from 'rxjs';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { AthleteResponse } from '../athletes/athlete.model';
import { TestsApiService } from '../tests/tests-api.service';
import { TestResponse } from '../tests/test.model';
import {
  TrainingGroup,
  TrainingGroupsApiService,
} from '../training-groups/training-groups-api.service';
import { MultiSelectDropdownComponent } from '../../shared/multi-select-dropdown.component';
import { trackUnsavedChanges } from '../../shared/unsaved-changes';
import { TestingSession } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';

function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** A new session; `?from=<id>` starts with the people of an earlier one. */
@Component({
  selector: 'app-testing-session-create-page',
  imports: [FormsModule, MultiSelectDropdownComponent, RouterLink],
  templateUrl: './testing-session-create.page.html',
  styleUrl: './testing-session-create.page.scss',
})
export class TestingSessionCreatePage implements OnInit {
  private readonly api = inject(TestingSessionsApiService);
  private readonly athletesApi = inject(AthletesApiService);
  private readonly testsApi = inject(TestsApiService);
  private readonly groupsApi = inject(TrainingGroupsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly athletes = signal<AthleteResponse[]>([]);
  readonly groups = signal<TrainingGroup[]>([]);
  /** The groups decide who can be chosen and which trainers can run the session. */
  readonly groupIds = signal<number[]>([]);
  readonly tests = signal<TestResponse[]>([]);
  readonly loaded = signal(false);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  /** People of the copied session whom the user can no longer add. */
  readonly leftOut = signal<string[]>([]);
  readonly matTests = computed(() =>
    this.tests().filter((test) => test.active && test.contactMatCode),
  );
  readonly groupAthletes = computed(() =>
    this.athletes().filter(
      (a) => a.trainingGroupId != null && this.groupIds().includes(a.trainingGroupId),
    ),
  );
  readonly athleteOptions = computed(() =>
    this.groupAthletes().map((a) => ({
      id: a.id,
      name: `${a.firstName} ${a.lastName} (${a.birthYear})`,
    })),
  );
  testId = 0;
  date = today();
  selected: number[] = [];
  guestNames: string[] = [];
  newGuestName = '';
  private readonly unsaved = trackUnsavedChanges(() => [
    this.groupIds(),
    this.testId,
    this.date,
    this.selected,
    this.guestNames,
    this.newGuestName.trim(),
  ]);

  ngOnInit(): void {
    this.load();
  }
  hasUnsavedChanges(): boolean {
    return this.unsaved.changed();
  }

  load(): void {
    if (this.loading()) return;
    this.loading.set(true);
    this.error.set(null);
    const from = this.route.snapshot.queryParamMap.get('from') ?? '';
    forkJoin({
      athletes: this.athletesApi.getTrainable(),
      groups: this.groupsApi.getAssigned(),
      tests: this.testsApi.getAll(),
      source: /^[1-9]\d*$/.test(from) ? this.api.get(Number(from)) : of(null),
    })
      .pipe(
        catchError((error: unknown) => {
          this.showError(error, 'Nie udało się pobrać danych. Spróbuj ponownie.');
          return EMPTY;
        }),
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ athletes, groups, tests, source }) => {
        this.athletes.set(athletes);
        this.tests.set(tests);
        this.groups.set(groups);
        if (groups.length === 1) this.groupIds.set([groups[0].id]);
        if (source) this.copyPeople(source);
        this.loaded.set(true);
        this.unsaved.markSaved();
      });
  }
  private copyPeople(source: TestingSession): void {
    // Sessions from before the groups existed take the groups of their athletes.
    const ids = source.groups.length
      ? source.groups.map((group) => group.id)
      : this.athletes()
          .filter((a) => source.participants.some((p) => p.athleteId === a.id))
          .map((a) => a.trainingGroupId);
    this.groupIds.set(
      this.groups()
        .map((group) => group.id)
        .filter((id) => ids.includes(id)),
    );
    const available = new Set(this.groupAthletes().map((athlete) => athlete.id));
    const isAvailable = (id: number | null): id is number => id !== null && available.has(id);
    this.selected = source.participants.map((p) => p.athleteId).filter(isAvailable);
    this.guestNames = source.participants
      .filter((p) => p.athleteId === null)
      .map((p) => p.athleteName);
    this.leftOut.set(
      source.participants
        .filter((p) => p.athleteId !== null && !available.has(p.athleteId))
        .map((p) => p.athleteName),
    );
  }
  selectGroups(ids: number[]): void {
    this.groupIds.set(ids);
    const available = new Set(this.groupAthletes().map((athlete) => athlete.id));
    this.selected = this.selected.filter((id) => available.has(id));
  }
  selectWholeGroup(): void {
    this.selected = this.groupAthletes().map((athlete) => athlete.id);
  }
  addGuest(): void {
    const name = this.newGuestName.trim();
    if (!name || name.length > 201) return;
    this.guestNames = [...this.guestNames, name];
    this.newGuestName = '';
  }
  removeGuest(index: number): void {
    this.guestNames = this.guestNames.filter((_, i) => i !== index);
  }
  get canSave(): boolean {
    return (
      !this.saving() &&
      this.groupIds().length > 0 &&
      !!this.testId &&
      !!this.date &&
      (this.selected.length > 0 || this.guestNames.length > 0)
    );
  }
  async save(start: boolean): Promise<void> {
    const code = this.matTests().find((test) => test.id === Number(this.testId))?.contactMatCode;
    if (!this.canSave || !code) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      const session = await firstValueFrom(
        this.api.create({
          protocol: code,
          testId: Number(this.testId),
          date: this.date,
          resultType: 'TRAINING',
          attemptTarget: 3,
          athleteIds: this.selected,
          guestNames: this.guestNames,
          groupIds: this.groupIds(),
        }),
      );
      this.unsaved.markSaved();
      // The session is saved already; if starting fails, it opens with its own start button.
      if (start) await firstValueFrom(this.api.start(session.id)).catch(() => undefined);
      await this.router.navigate(['/testing-sessions', session.id], { replaceUrl: true });
    } catch (error) {
      this.showError(error, 'Nie udało się dodać sesji. Spróbuj ponownie.');
    } finally {
      this.saving.set(false);
    }
  }
  private showError(error: unknown, fallback: string): void {
    this.error.set((error instanceof HttpErrorResponse && error.error?.detail) || fallback);
  }
}
