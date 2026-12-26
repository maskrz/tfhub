import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { EMPTY, catchError, finalize, take } from 'rxjs';
import { ModalDialogDirective } from '../../shared/modal-dialog.directive';
import { ManagedTrainingGroup, TrainingGroupsApiService } from './training-groups-api.service';

@Component({
  imports: [ReactiveFormsModule, ModalDialogDirective],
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
    return this.groups().filter((group) =>
      group.name.toLocaleLowerCase('pl').includes(query)
      || (group.coachName ?? '').toLocaleLowerCase('pl').includes(query));
  });
  readonly form = new FormGroup({
    name: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.maxLength(150)] }),
    coachName: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(150)] }),
  });

  private readonly api = inject(TrainingGroupsApiService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.listError.set(null);
    this.api.getAll().pipe(
      take(1),
      catchError(() => {
        this.listError.set('Nie udało się pobrać listy grup. Spróbuj ponownie.');
        return EMPTY;
      }),
      finalize(() => this.loading.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((groups) => this.groups.set(groups));
  }

  onSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.query.set(event.target.value);
  }

  openForm(group: ManagedTrainingGroup | null): void {
    this.selectedGroup.set(group);
    this.form.reset({ name: group?.name ?? '', coachName: group?.coachName ?? '' });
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
    if (this.form.invalid || !name) {
      this.formError.set('Podaj nazwę grupy i zachowaj limit 150 znaków dla każdego pola.');
      return;
    }
    const request = { name, coachName: this.form.controls.coachName.value.trim() || null };
    const group = this.selectedGroup();
    this.saving.set(true);
    this.formError.set(null);
    const operation = group ? this.api.update(group.id, request) : this.api.create(request);
    operation.pipe(
      take(1),
      catchError((error: unknown) => {
        this.formError.set(this.messageFor(error, 'Nie udało się zapisać grupy.'));
        return EMPTY;
      }),
      finalize(() => this.saving.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => {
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
    this.api.delete(group.id).pipe(
      take(1),
      catchError((error: unknown) => {
        this.deleteError.set(error instanceof HttpErrorResponse && error.status === 409
          ? 'Nie można usunąć grupy, do której przypisane są inne dane.'
          : this.messageFor(error, 'Nie udało się usunąć grupy.'));
        return EMPTY;
      }),
      finalize(() => this.deleting.set(false)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(() => {
      this.pendingDelete.set(null);
      this.successMessage.set('Grupa została usunięta.');
      this.load();
    });
  }

  private messageFor(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 401) return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
      if (error.status === 403) return 'Brak uprawnień do zarządzania grupami.';
      if (error.status === 404) return 'Nie znaleziono grupy. Odśwież listę i spróbuj ponownie.';
    }
    return fallback;
  }
}
