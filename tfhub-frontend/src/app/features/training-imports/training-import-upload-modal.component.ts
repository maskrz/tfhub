import { HttpErrorResponse } from '@angular/common/http';
import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { EMPTY, catchError, finalize, take } from 'rxjs';
import {
  TrainingGroup,
  TrainingGroupsApiService,
} from '../training-groups/training-groups-api.service';
import { TrainingImportUploadResponse } from './training-import.model';
import { TrainingImportsApiService } from './training-imports-api.service';
import { TrainingType } from '../trainings/training.model';
import { AthleteResponse } from '../athletes/athlete.model';
import { AthletesApiService } from '../athletes/athletes-api.service';

const SUPPORTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png']);
const SUPPORTED_IMAGE_EXTENSIONS = /\.(jpe?g|png)$/i;

@Component({
  imports: [ReactiveFormsModule],
  selector: 'app-training-import-upload-modal',
  styleUrl: './training-import-upload-modal.component.scss',
  templateUrl: './training-import-upload-modal.component.html',
})
export class TrainingImportUploadModalComponent implements AfterViewInit {
  @Output() uploaded = new EventEmitter<TrainingImportUploadResponse>();
  @Output() cancelled = new EventEmitter<void>();
  @ViewChild('dialog') private dialog!: ElementRef<HTMLDialogElement>;

  readonly groups = signal<TrainingGroup[]>([]);
  readonly groupsLoading = signal(false);
  readonly uploading = signal(false);
  readonly attemptedSubmit = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly groupsError = signal<string | null>(null);
  readonly imageError = signal<string | null>(null);
  readonly selectedImage = signal<File | null>(null);
  readonly trainingType = signal<TrainingType>('TEMPO');
  readonly assignmentType = signal<'GROUP' | 'ATHLETES'>('GROUP');
  readonly athletes = signal<AthleteResponse[]>([]);
  readonly athletesLoading = signal(false);
  readonly athletesError = signal<string | null>(null);
  readonly athleteId = new FormControl<number | null>(null, Validators.required);
  readonly trainingGroupId = new FormControl<number | null>(null, Validators.required);

  private readonly groupsApi = inject(TrainingGroupsApiService);
  private readonly athletesApi = inject(AthletesApiService);
  private readonly importsApi = inject(TrainingImportsApiService);
  private readonly destroyRef = inject(DestroyRef);

  ngAfterViewInit(): void {
    const dialog = this.dialog.nativeElement;
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    this.loadGroups();
  }

  get canSubmit(): boolean {
    const groupId = this.trainingGroupId.value;
    const assignmentValid =
      this.assignmentType() === 'GROUP'
        ? groupId !== null && this.groups().some((group) => group.id === groupId)
        : this.athleteId.value !== null &&
          this.athletes().some((athlete) => athlete.id === this.athleteId.value);
    return !this.uploading() && assignmentValid && this.selectedImage() !== null;
  }

  onGroupChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const groupId = select.value === '' ? null : Number(select.value);
    if (groupId !== null && !this.groups().some((group) => group.id === groupId)) return;
    this.trainingGroupId.setValue(groupId);
    this.errorMessage.set(null);
  }

  onTrainingTypeChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    if (select.value === 'TEMPO' || select.value === 'FREE_TEXT') {
      this.trainingType.set(select.value);
      if (select.value === 'TEMPO') this.assignmentType.set('GROUP');
    }
  }

  onAssignmentTypeChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    if (select.value !== 'GROUP' && select.value !== 'ATHLETES') return;
    this.assignmentType.set(select.value);
    this.errorMessage.set(null);
    if (select.value === 'ATHLETES') this.loadAthletes();
  }

  onAthleteChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const athleteId = select.value === '' ? null : Number(select.value);
    if (athleteId !== null && !this.athletes().some((athlete) => athlete.id === athleteId)) return;
    this.athleteId.setValue(athleteId);
    this.errorMessage.set(null);
  }

  onImageChange(event: Event): void {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const image = input.files?.item(0) ?? null;
    this.imageError.set(null);
    this.errorMessage.set(null);
    if (!image) {
      this.selectedImage.set(null);
      return;
    }

    const supportedType =
      image.type === ''
        ? SUPPORTED_IMAGE_EXTENSIONS.test(image.name)
        : SUPPORTED_IMAGE_TYPES.has(image.type.toLowerCase());
    if (!supportedType) {
      this.selectedImage.set(null);
      this.imageError.set('Wybierz zdjęcie w formacie JPG, JPEG lub PNG.');
      input.value = '';
      return;
    }
    if (image.size === 0) {
      this.selectedImage.set(null);
      this.imageError.set('Wybrane zdjęcie jest puste.');
      input.value = '';
      return;
    }
    this.selectedImage.set(image);
  }

  retryLoadingGroups(): void {
    this.loadGroups();
  }

  retryLoadingAthletes(): void {
    this.loadAthletes();
  }

  submit(): void {
    if (this.uploading()) return;
    this.attemptedSubmit.set(true);
    this.errorMessage.set(null);
    this.trainingGroupId.markAsTouched();
    this.athleteId.markAsTouched();
    if (!this.canSubmit) return;

    const groupId = this.trainingGroupId.value;
    const image = this.selectedImage();
    if (image === null) return;

    this.uploading.set(true);
    const upload =
      this.assignmentType() === 'GROUP'
        ? this.importsApi.upload(groupId, image, this.trainingType())
        : this.importsApi.upload(null, image, this.trainingType(), this.athleteId.value);
    upload
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.errorMessage.set(this.getUploadErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.uploading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((response) => {
        this.closeDialog();
        this.uploaded.emit(response);
      });
  }

  cancel(): void {
    if (this.uploading()) return;
    this.closeDialog();
    this.cancelled.emit();
  }

  onDialogCancel(event: Event): void {
    event.preventDefault();
    this.cancel();
  }

  private loadGroups(): void {
    this.groupsLoading.set(true);
    this.groupsError.set(null);
    this.groupsApi
      .getAssigned()
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.groupsError.set(this.getGroupsErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.groupsLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((groups) => {
        this.groups.set(groups);
        if (
          this.trainingGroupId.value !== null &&
          !groups.some((group) => group.id === this.trainingGroupId.value)
        ) {
          this.trainingGroupId.setValue(null);
        }
      });
  }

  private loadAthletes(): void {
    this.athletesLoading.set(true);
    this.athletesError.set(null);
    this.athletesApi
      .getTrainable()
      .pipe(
        take(1),
        catchError(() => {
          this.athletesError.set('Nie udało się pobrać dostępnych zawodników.');
          return EMPTY;
        }),
        finalize(() => this.athletesLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((athletes) => {
        this.athletes.set(athletes);
        if (
          this.athleteId.value !== null &&
          !athletes.some((athlete) => athlete.id === this.athleteId.value)
        ) {
          this.athleteId.setValue(null);
        }
      });
  }

  private getGroupsErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do grup treningowych.';
    }
    return 'Nie udało się pobrać dostępnych grup treningowych.';
  }

  private getUploadErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Nie masz dostępu do wybranej grupy lub zawodnika.';
    }
    if (error instanceof HttpErrorResponse && error.status === 404) {
      return 'Nie znaleziono wybranej grupy lub zawodnika.';
    }
    if (error instanceof HttpErrorResponse && (error.status === 400 || error.status === 413)) {
      return 'Nie udało się przesłać zdjęcia. Sprawdź jego format i rozmiar.';
    }
    return 'Nie udało się przesłać zdjęcia. Wybrane dane zachowano — spróbuj ponownie.';
  }

  private closeDialog(): void {
    const dialog = this.dialog.nativeElement;
    if (typeof dialog.close === 'function') dialog.close();
    else dialog.removeAttribute('open');
  }
}
