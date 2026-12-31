import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormArray,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { EMPTY, catchError, finalize, take } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { AthleteResponse } from '../athletes/athlete.model';
import { AthletesApiService } from '../athletes/athletes-api.service';
import {
  MultiSelectDropdownComponent,
  MultiSelectOption,
} from '../../shared/multi-select-dropdown.component';
import {
  TrainingGroup,
  TrainingGroupsApiService,
} from '../training-groups/training-groups-api.service';
import { PageWithForm, trackUnsavedChanges } from '../../shared/unsaved-changes';
import {
  CreateFreeTextTrainingRequest,
  CreateTrainingDefinitionRequest,
  CreateTrainingRequest,
  CreateTrainingResponse,
  CreateTrainingSectionRequest,
  TrainingType,
  TrainingAssignmentType,
} from './training.model';
import { parseRestDuration } from './training-rest-time';
import { TrainingsApiService } from './trainings-api.service';

type SegmentForm = FormGroup<{
  distanceM: FormControl<number | null>;
  restAfterSeconds: FormControl<string>;
}>;

type DefinitionForm = FormGroup<{
  name: FormControl<string>;
  segments: FormArray<SegmentForm>;
}>;

type TrainingSectionForm = FormGroup<{
  title: FormControl<string>;
  content: FormControl<string>;
}>;

const trimmedRequired: ValidatorFn = (control) =>
  typeof control.value === 'string' && control.value.trim().length === 0
    ? { required: true }
    : null;

const trimmedMaxLength =
  (max: number): ValidatorFn =>
  (control) =>
    typeof control.value === 'string' && control.value.trim().length > max
      ? { maxlength: { requiredLength: max } }
      : null;

const integer: ValidatorFn = (control) =>
  control.value !== null && !Number.isInteger(control.value) ? { integer: true } : null;

const validRestDuration: ValidatorFn = (control) => {
  const value = typeof control.value === 'string' ? control.value : '';
  return value.trim() === '' || parseRestDuration(value) !== null ? null : { restDuration: true };
};

const validDate: ValidatorFn = (control) => {
  const value = control.value;
  if (typeof value !== 'string' || value === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { date: true };
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? null
    : { date: true };
};

function createSegmentForm(): SegmentForm {
  return new FormGroup({
    distanceM: new FormControl<number | null>(null, {
      validators: [Validators.required, Validators.min(1), Validators.max(2147483647), integer],
    }),
    restAfterSeconds: new FormControl('', {
      nonNullable: true,
      validators: [validRestDuration],
    }),
  });
}

function createDefinitionForm(): DefinitionForm {
  return new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [trimmedRequired, trimmedMaxLength(255)],
    }),
    segments: new FormArray<SegmentForm>([createSegmentForm()], {
      validators: [Validators.minLength(1)],
    }),
  });
}

function createTrainingSectionForm(): TrainingSectionForm {
  return new FormGroup({
    title: new FormControl('', { nonNullable: true, validators: [trimmedRequired] }),
    content: new FormControl('', { nonNullable: true, validators: [trimmedRequired] }),
  });
}

@Component({
  imports: [ReactiveFormsModule, RouterLink, MultiSelectDropdownComponent],
  selector: 'app-training-create-page',
  styleUrl: './training-create.page.scss',
  templateUrl: './training-create.page.html',
})
export class TrainingCreatePage implements OnInit, PageWithForm {
  readonly trainingType = signal<TrainingType>('TEMPO');
  readonly assignmentType = signal<TrainingAssignmentType>('GROUP');
  readonly groups = signal<TrainingGroup[]>([]);
  readonly athletes = signal<AthleteResponse[]>([]);
  readonly athleteOptions = computed<MultiSelectOption[]>(() =>
    this.athletes().map((athlete) => ({
      id: athlete.id,
      name: `${athlete.firstName} ${athlete.lastName}`,
    })),
  );
  readonly groupsLoading = signal(false);
  readonly athletesLoading = signal(false);
  readonly athletesError = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly attemptedSubmit = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly groupError = signal<string | null>(null);
  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [trimmedRequired, trimmedMaxLength(255)],
    }),
    trainingDate: new FormControl('', {
      nonNullable: true,
      validators: [validDate],
    }),
    equipment: new FormControl('', { nonNullable: true }),
    trainingGroupId: new FormControl<number | null>(null, Validators.required),
    athleteIds: new FormControl<number[]>(
      { value: [], disabled: true },
      {
        nonNullable: true,
        validators: [Validators.required],
      },
    ),
    definitions: new FormArray<DefinitionForm>([createDefinitionForm()]),
  });
  readonly sections = new FormArray<TrainingSectionForm>([createTrainingSectionForm()]);

  private readonly unsaved = trackUnsavedChanges(() => [
    this.form.getRawValue(),
    this.sections.getRawValue(),
  ]);

  readonly auth = inject(AuthService);
  private readonly athletesApi = inject(AthletesApiService);
  private readonly groupsApi = inject(TrainingGroupsApiService);
  private readonly trainingsApi = inject(TrainingsApiService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  get definitions(): FormArray<DefinitionForm> {
    return this.form.controls.definitions;
  }

  ngOnInit(): void {
    this.unsaved.markSaved();
    this.form.controls.definitions.setValidators(Validators.minLength(1));
    this.loadGroups();
  }

  onTrainingTypeChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    if (select.value !== 'TEMPO' && select.value !== 'FREE_TEXT') return;
    const trainingType = select.value as TrainingType;
    this.trainingType.set(trainingType);
    if (trainingType === 'TEMPO') {
      this.setAssignmentType('GROUP');
    } else {
      this.loadActiveAthletes();
    }
    if (trainingType === 'TEMPO') {
      this.definitions.enable({ emitEvent: false });
      this.definitions.setValidators(Validators.minLength(1));
    } else {
      this.definitions.disable({ emitEvent: false });
    }
    this.definitions.updateValueAndValidity();
  }

  onAssignmentTypeChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    if (select.value !== 'GROUP' && select.value !== 'ATHLETES') return;
    this.setAssignmentType(select.value);
    if (select.value === 'ATHLETES') this.loadActiveAthletes();
  }

  onAthleteIdsChange(athleteIds: number[]): void {
    this.form.controls.athleteIds.setValue(athleteIds);
    this.form.controls.athleteIds.markAsTouched();
  }

  onGroupChange(event: Event): void {
    const select = event.target;
    if (!(select instanceof HTMLSelectElement)) return;
    const groupId = select.value === '' ? null : Number(select.value);
    if (groupId !== null && !this.groups().some((group) => group.id === groupId)) return;

    this.form.controls.trainingGroupId.setValue(groupId);
    this.groupError.set(null);
  }

  addDefinition(): void {
    this.definitions.push(createDefinitionForm());
    this.definitions.updateValueAndValidity();
  }

  removeDefinition(index: number): void {
    if (this.definitions.length <= 1) return;
    this.definitions.removeAt(index);
    this.definitions.updateValueAndValidity();
  }

  moveDefinition(index: number, offset: number): void {
    const target = index + offset;
    if (target < 0 || target >= this.definitions.length) return;
    const definition = this.definitions.at(index);
    this.definitions.removeAt(index, { emitEvent: false });
    this.definitions.insert(target, definition, { emitEvent: false });
    this.definitions.updateValueAndValidity();
  }

  addSegment(definitionIndex: number): void {
    this.definitions.at(definitionIndex).controls.segments.push(createSegmentForm());
  }

  removeSegment(definitionIndex: number, segmentIndex: number): void {
    const segments = this.definitions.at(definitionIndex).controls.segments;
    if (segments.length > 1) segments.removeAt(segmentIndex);
  }

  moveSegment(definitionIndex: number, segmentIndex: number, offset: number): void {
    const segments = this.definitions.at(definitionIndex).controls.segments;
    const target = segmentIndex + offset;
    if (target < 0 || target >= segments.length) return;
    const segment = segments.at(segmentIndex);
    segments.removeAt(segmentIndex, { emitEvent: false });
    segments.insert(target, segment, { emitEvent: false });
    segments.updateValueAndValidity();
  }

  addSection(): void {
    this.sections.push(createTrainingSectionForm());
  }

  removeSection(index: number): void {
    if (this.sections.length > 1) this.sections.removeAt(index);
  }

  moveSection(index: number, offset: number): void {
    const target = index + offset;
    if (target < 0 || target >= this.sections.length) return;
    const section = this.sections.at(index);
    this.sections.removeAt(index, { emitEvent: false });
    this.sections.insert(target, section, { emitEvent: false });
    this.sections.updateValueAndValidity();
  }

  fieldError(
    control: AbstractControl,
    requiredMessage: string,
    invalidMessage: string,
  ): string | null {
    if (!this.attemptedSubmit() || control.valid) return null;
    if (control.hasError('required')) return requiredMessage;
    if (control.hasError('minlength')) return requiredMessage;
    if (control.hasError('min') || control.hasError('max') || control.hasError('integer')) {
      return invalidMessage;
    }
    if (control.hasError('restDuration')) return invalidMessage;
    if (control.hasError('date')) return invalidMessage;
    if (control.hasError('maxlength')) return 'Nazwa może mieć maksymalnie 255 znaków.';
    return null;
  }

  get trainingGroupId(): number | null {
    return this.form.controls.trainingGroupId.value;
  }

  hasUnsavedChanges(): boolean {
    return this.unsaved.changed();
  }

  submit(): void {
    if (this.submitting()) return;
    this.attemptedSubmit.set(true);
    this.errorMessage.set(null);
    this.form.markAllAsTouched();
    if (this.trainingType() === 'TEMPO') {
      this.definitions.updateValueAndValidity();
    } else {
      this.sections.markAllAsTouched();
      this.sections.updateValueAndValidity();
    }
    if (this.form.invalid || (this.trainingType() === 'FREE_TEXT' && this.sections.invalid)) return;

    this.submitting.set(true);
    const createRequest =
      this.trainingType() === 'TEMPO'
        ? this.trainingsApi.create(this.toRequest())
        : this.trainingsApi.createFreeText(this.toFreeTextRequest());
    createRequest
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.errorMessage.set(this.getErrorMessage(error));
          return EMPTY;
        }),
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((response: CreateTrainingResponse) => {
        this.unsaved.markSaved();
        void this.router.navigate(['/trainings', response.id]);
      });
  }

  private loadGroups(): void {
    this.groupsLoading.set(true);
    this.errorMessage.set(null);
    this.groupsApi
      .getAssigned()
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.errorMessage.set(this.getResourceError(error, 'dostępnych grup treningowych'));
          return EMPTY;
        }),
        finalize(() => this.groupsLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((groups) => {
        this.groups.set(groups);
        if (groups.length === 0) this.groupError.set('Nie masz dostępnych grup treningowych.');
      });
  }

  private toRequest(): CreateTrainingRequest {
    const value = this.form.getRawValue();
    const definitions: CreateTrainingDefinitionRequest[] = value.definitions.map(
      (definition, index) => ({
        name: definition.name.trim(),
        sequenceNumber: index + 1,
        segments: definition.segments.map((segment, segmentIndex) => ({
          sequenceNumber: segmentIndex + 1,
          distanceM: segment.distanceM!,
          restAfterSeconds: parseRestDuration(segment.restAfterSeconds),
        })),
      }),
    );
    return {
      name: value.name.trim(),
      trainingDate: value.trainingDate || null,
      trainingGroupId: value.trainingGroupId!,
      definitions,
    };
  }

  private toFreeTextRequest(): CreateFreeTextTrainingRequest {
    const value = this.form.getRawValue();
    const sections: CreateTrainingSectionRequest[] = this.sections
      .getRawValue()
      .map((section, index) => ({
        title: section.title.trim(),
        content: section.content.trim(),
        sequenceNumber: index + 1,
      }));
    return {
      name: value.name.trim(),
      trainingDate: value.trainingDate || null,
      assignmentType: this.assignmentType(),
      trainingGroupId: this.assignmentType() === 'GROUP' ? value.trainingGroupId : null,
      athleteIds: this.assignmentType() === 'ATHLETES' ? value.athleteIds : [],
      sections,
      equipment: value.equipment || null,
    };
  }

  private setAssignmentType(assignmentType: TrainingAssignmentType): void {
    this.assignmentType.set(assignmentType);
    const groupControl = this.form.controls.trainingGroupId;
    const athleteControl = this.form.controls.athleteIds;
    athleteControl.setValue([]);
    if (assignmentType === 'GROUP') {
      groupControl.enable({ emitEvent: false });
      groupControl.setValidators([Validators.required]);
      athleteControl.disable({ emitEvent: false });
    } else {
      groupControl.setValue(null, { emitEvent: false });
      groupControl.clearValidators();
      groupControl.disable({ emitEvent: false });
      athleteControl.enable({ emitEvent: false });
    }
    groupControl.updateValueAndValidity({ emitEvent: false });
    athleteControl.updateValueAndValidity({ emitEvent: false });
  }

  private loadActiveAthletes(): void {
    if (this.athletesLoading() || this.athletes().length > 0) return;
    this.athletesLoading.set(true);
    this.athletesError.set(null);
    this.athletesApi
      .getTrainable()
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.athletesError.set(this.getResourceError(error, 'aktywnych zawodników'));
          return EMPTY;
        }),
        finalize(() => this.athletesLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((athletes) => this.athletes.set(athletes));
  }

  private getResourceError(error: unknown, resource: string): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do ' + resource + '.';
    }
    return `Nie udało się pobrać ${resource}. Spróbuj ponownie.`;
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      return 'Sesja wygasła lub użytkownik nie jest zalogowany.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Brak dostępu do utworzenia treningu.';
    }
    if (error instanceof HttpErrorResponse && error.status === 400) {
      return 'Sprawdź poprawność danych treningu i spróbuj ponownie.';
    }
    return 'Nie udało się utworzyć treningu. Wprowadzone dane nie zostały utracone.';
  }
}
