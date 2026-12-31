import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { EMPTY, catchError, finalize, take } from 'rxjs';
import { displayName } from '../../core/auth/auth.model';
import { AccountsApiService } from '../accounts/accounts-api.service';
import {
  MultiSelectDropdownComponent,
  MultiSelectOption,
} from '../../shared/multi-select-dropdown.component';
import { TrashIconComponent } from '../../shared/trash-icon.component';
import { ModalDialogDirective } from '../../shared/modal-dialog.directive';
import {
  GroupTrainer,
  ManagedTrainingGroup,
  TrainingGroupsApiService,
} from './training-groups-api.service';
import { FilterBarComponent } from '../../shared/filter-bar.component';

@Component({
  imports: [
    FilterBarComponent,
    ReactiveFormsModule,
    TrashIconComponent,
    ModalDialogDirective,
    MultiSelectDropdownComponent,
  ],
  selector: 'app-training-groups-page',
  templateUrl: './training-groups.page.html',
  styleUrl: './training-groups.page.scss',
})
export class TrainingGroupsPage implements OnInit {
  readonly groups = signal<ManagedTrainingGroup[]>([]);
  readonly loading = signal(false);
  readonly listError = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly deleteError = signal<string | null>(null);
  readonly successMessage = signal<string | null>(null);
  readonly saving = signal(false);
  readonly deleting = signal(false);
  readonly formOpen = signal(false);
  readonly selectedGroup = signal<ManagedTrainingGroup | null>(null);
  readonly pendingDelete = signal<ManagedTrainingGroup | null>(null);
  readonly query = signal('');
  readonly visibleGroups = computed(() => {
    const query = this.query().trim().toLocaleLowerCase('pl');
    return this.groups().filter(
      (group) =>
        group.name.toLocaleLowerCase('pl').includes(query) ||
        group.trainers.some((trainer) =>
          `${displayName(trainer)} ${trainer.username}`.toLocaleLowerCase('pl').includes(query),
        ),
    );
  });
  readonly hasGroupInUse = computed(() => this.visibleGroups().some((group) => !group.canDelete));
  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(150)],
    }),
    trainerIds: new FormControl<number[]>([], {
      nonNullable: true,
      validators: [Validators.required],
    }),
    mainTrainerId: new FormControl<number | null>(null, { validators: [Validators.required] }),
  });
  readonly trainers = signal<GroupTrainer[]>([]);
  readonly trainersError = signal<string | null>(null);
  readonly displayName = displayName;

  private readonly api = inject(TrainingGroupsApiService);
  private readonly accountsApi = inject(AccountsApiService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.load();
    this.loadTrainers();
  }

  mainTrainer(group: ManagedTrainingGroup): string {
    const trainer = group.trainers.find((item) => item.id === group.mainTrainerId);
    return trainer ? displayName(trainer) : '—';
  }

  otherTrainers(group: ManagedTrainingGroup): string {
    return (
      group.trainers
        .filter((trainer) => trainer.id !== group.mainTrainerId)
        .map((trainer) =>
          trainer.active ? displayName(trainer) : `${displayName(trainer)} (nieaktywny)`,
        )
        .join(', ') || '—'
    );
  }

  /** Active trainers, plus inactive ones already assigned to the edited group. */
  get trainerOptions(): MultiSelectOption[] {
    const assigned = new Set(this.selectedGroup()?.trainers.map((trainer) => trainer.id) ?? []);
    return this.trainers()
      .filter((trainer) => trainer.active || assigned.has(trainer.id))
      .map((trainer) => ({
        id: trainer.id,
        name: trainer.active ? displayName(trainer) : `${displayName(trainer)} (nieaktywny)`,
      }));
  }

  get mainTrainerOptions(): GroupTrainer[] {
    const selected = this.form.controls.trainerIds.value;
    return this.trainers().filter((trainer) => trainer.active && selected.includes(trainer.id));
  }

  onTrainerIdsChange(ids: number[]): void {
    this.form.controls.trainerIds.setValue(ids);
    const main = this.form.controls.mainTrainerId;
    const options = this.mainTrainerOptions;
    if (!options.some((trainer) => trainer.id === main.value)) {
      main.setValue(options.length === 1 ? options[0].id : null);
    }
  }

  load(): void {
    this.loading.set(true);
    this.listError.set(null);
    this.api
      .getAll()
      .pipe(
        take(1),
        catchError(() => {
          this.listError.set('Nie udało się pobrać listy grup. Spróbuj ponownie.');
          return EMPTY;
        }),
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((groups) => this.groups.set(groups));
  }

  loadTrainers(): void {
    this.trainersError.set(null);
    this.accountsApi
      .getTrainers()
      .pipe(
        take(1),
        catchError(() => {
          this.trainersError.set('Nie udało się pobrać listy trenerów.');
          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((trainers) => this.trainers.set(trainers));
  }

  openForm(group: ManagedTrainingGroup | null): void {
    this.selectedGroup.set(group);
    this.form.reset({
      name: group?.name ?? '',
      trainerIds: group?.trainers.map((trainer) => trainer.id) ?? [],
      mainTrainerId: group?.mainTrainerId ?? null,
    });
    this.formError.set(null);
    this.successMessage.set(null);
    this.formOpen.set(true);
  }

  closeForm(): void {
    if (!this.saving()) this.formOpen.set(false);
  }

  save(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    const name = this.form.controls.name.value.trim();
    const mainTrainerId = this.form.controls.mainTrainerId.value;
    if (this.form.invalid || !name || mainTrainerId === null) {
      this.formError.set('Podaj nazwę grupy (do 150 znaków) i wybierz trenera głównego.');
      return;
    }
    const request = { name, trainerIds: this.form.controls.trainerIds.value, mainTrainerId };
    const group = this.selectedGroup();
    this.saving.set(true);
    this.formError.set(null);
    const operation = group ? this.api.update(group.id, request) : this.api.create(request);
    operation
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.formError.set(this.messageFor(error, 'Nie udało się zapisać grupy.'));
          return EMPTY;
        }),
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.formOpen.set(false);
        this.successMessage.set(group ? 'Zmiany grupy zostały zapisane.' : 'Grupa została dodana.');
        this.load();
      });
  }

  askDelete(group: ManagedTrainingGroup): void {
    this.successMessage.set(null);
    this.deleteError.set(null);
    this.pendingDelete.set(group);
  }

  cancelDelete(): void {
    if (!this.deleting()) this.pendingDelete.set(null);
  }

  delete(): void {
    const group = this.pendingDelete();
    if (!group || this.deleting()) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    this.api
      .delete(group.id)
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.deleteError.set(
            error instanceof HttpErrorResponse && error.status === 409
              ? 'Nie można usunąć grupy, do której przypisane są inne dane.'
              : this.messageFor(error, 'Nie udało się usunąć grupy.'),
          );
          return EMPTY;
        }),
        finalize(() => this.deleting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.pendingDelete.set(null);
        this.successMessage.set('Grupa została usunięta.');
        this.load();
      });
  }

  private messageFor(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 400)
        return 'Sprawdź nazwę i trenerów. Trenerzy muszą mieć aktywne konta z rolą trenera.';
      if (error.status === 401) return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
      if (error.status === 403) return 'Brak uprawnień do zarządzania grupami.';
      if (error.status === 404) return 'Nie znaleziono grupy. Odśwież listę i spróbuj ponownie.';
    }
    return fallback;
  }
}
