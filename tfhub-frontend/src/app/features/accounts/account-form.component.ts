import { HttpErrorResponse } from '@angular/common/http';
import {
  OnInit,
  Component,
  DestroyRef,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { EMPTY, catchError, finalize, take } from 'rxjs';
import { UserRole, roleLabel } from '../../core/auth/auth.model';
import {
  MultiSelectDropdownComponent,
  MultiSelectOption,
} from '../../shared/multi-select-dropdown.component';
import { SearchableSelectDropdownComponent } from '../../shared/searchable-select-dropdown.component';
import { AthleteResponse } from '../athletes/athlete.model';
import { AthletesApiService } from '../athletes/athletes-api.service';
import {
  TrainingGroup,
  TrainingGroupsApiService,
} from '../training-groups/training-groups-api.service';
import { AccountResponse, CreateAccountRequest, UpdateAccountRequest } from './account.model';
import { AccountsApiService } from './accounts-api.service';

export type AccountFormMode = 'CREATE' | 'EDIT';

const notBlank: ValidatorFn = (control) =>
  typeof control.value === 'string' && control.value.trim().length === 0
    ? { required: true }
    : null;
const trimmedMaxLength =
  (max: number): ValidatorFn =>
  (control) =>
    typeof control.value === 'string' && control.value.trim().length > max
      ? { maxlength: { requiredLength: max } }
      : null;

@Component({
  imports: [MultiSelectDropdownComponent, SearchableSelectDropdownComponent, ReactiveFormsModule],
  selector: 'app-account-form',
  templateUrl: './account-form.component.html',
  styleUrl: './account-form.component.scss',
})
export class AccountFormComponent implements OnInit {
  @Input({ required: true }) mode!: AccountFormMode;
  @Input() account: AccountResponse | null = null;
  @Output() saved = new EventEmitter<AccountResponse>();
  @Output() savingChange = new EventEmitter<boolean>();

  readonly saving = signal(false);
  readonly groupsLoading = signal(false);
  readonly athletesLoading = signal(false);
  readonly groupsError = signal<string | null>(null);
  readonly athletesError = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly serverFieldErrors = signal<Record<string, string>>({});
  readonly groups = signal<TrainingGroup[]>([]);
  readonly athletes = signal<AthleteResponse[]>([]);
  readonly roles: UserRole[] = ['ADMIN', 'COACH', 'ATHLETE'];
  readonly roleLabel = roleLabel;
  readonly form = new FormGroup({
    username: new FormControl('', {
      nonNullable: true,
      validators: [notBlank, trimmedMaxLength(100)],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [notBlank, Validators.maxLength(1024)],
    }),
    firstName: new FormControl('', {
      nonNullable: true,
      validators: [notBlank, trimmedMaxLength(100)],
    }),
    lastName: new FormControl('', {
      nonNullable: true,
      validators: [notBlank, trimmedMaxLength(100)],
    }),
    roles: new FormControl<UserRole[]>([], {
      nonNullable: true,
      validators: [Validators.required],
    }),
    trainingGroupIds: new FormControl<number[]>([], { nonNullable: true }),
    athleteId: new FormControl<number | null>(null),
  });

  private readonly api = inject(AccountsApiService);
  private readonly groupsApi = inject(TrainingGroupsApiService);
  private readonly athletesApi = inject(AthletesApiService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    if (this.mode === 'EDIT') {
      this.form.controls.password.clearValidators();
      this.form.controls.password.updateValueAndValidity({ emitEvent: false });
      if (this.account) {
        this.form.controls.username.setValue(this.account.username);
        this.form.controls.firstName.setValue(this.account.firstName ?? '');
        this.form.controls.lastName.setValue(this.account.lastName ?? '');
        this.form.controls.roles.setValue(this.account.roles);
        this.form.controls.trainingGroupIds.setValue(
          this.account.trainingGroups.map((group) => group.id),
        );
        this.form.controls.athleteId.setValue(this.account.athlete?.id ?? null);
      }
    }
    this.updateAthleteValidator();
    this.loadAssignmentOptions();
  }

  get groupOptions(): MultiSelectOption[] {
    return this.groups().map((group) => ({
      id: group.id,
      name: this.isMainTrainer(group.id) ? `${group.name} (trener główny)` : group.name,
    }));
  }

  get athleteOptions(): MultiSelectOption[] {
    return this.athletes().map((athlete) => ({
      id: athlete.id,
      name: `${athlete.firstName} ${athlete.lastName} (${athlete.birthYear})`,
    }));
  }

  onAthleteIdChange(id: number): void {
    this.form.controls.athleteId.setValue(id);
    this.form.controls.athleteId.markAsTouched();
  }

  hasRole(role: UserRole): boolean {
    return this.form.controls.roles.value.includes(role);
  }

  toggleRole(role: UserRole): void {
    const control = this.form.controls.roles;
    const selected = this.hasRole(role);
    control.setValue(
      this.roles.filter((item) => (item === role ? !selected : control.value.includes(item))),
    );
    control.markAsTouched();
    this.serverFieldErrors.set({});
    if (role === 'COACH' && selected) this.form.controls.trainingGroupIds.setValue([]);
    if (role === 'ATHLETE') {
      if (selected) this.form.controls.athleteId.setValue(null);
      this.updateAthleteValidator();
    }
  }

  private isMainTrainer(groupId: number): boolean {
    return (
      this.account?.trainingGroups.some((group) => group.id === groupId && group.mainTrainer) ??
      false
    );
  }

  onGroupIdsChange(ids: number[]): void {
    this.form.controls.trainingGroupIds.setValue(ids);
    this.form.controls.trainingGroupIds.markAsTouched();
  }

  fieldError(
    field:
      | 'username'
      | 'password'
      | 'firstName'
      | 'lastName'
      | 'roles'
      | 'trainingGroupIds'
      | 'athleteId',
  ): string | null {
    const control = this.form.controls[field];
    if (control.invalid && (control.touched || control.dirty)) {
      if (control.hasError('required')) {
        if (field === 'roles') return 'Wybierz co najmniej jedną rolę.';
        if (field === 'athleteId') return 'Wybierz zawodnika.';
        return 'To pole jest wymagane.';
      }
      if (control.hasError('maxlength')) {
        return field === 'password'
          ? 'Hasło może mieć maksymalnie 1024 znaki.'
          : 'Wpisz maksymalnie 100 znaków.';
      }
    }
    return this.serverFieldErrors()[field] ?? null;
  }

  submit(): void {
    if (this.saving()) return;

    this.errorMessage.set(null);
    this.serverFieldErrors.set({});
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    if (this.mode === 'EDIT' && !this.account) {
      this.errorMessage.set('Nie można określić edytowanego konta.');
      return;
    }
    const roles = this.form.controls.roles.value;
    const coach = roles.includes('COACH');
    const athlete = roles.includes('ATHLETE');
    if ((coach && this.groupsLoading()) || (athlete && this.athletesLoading())) {
      this.errorMessage.set('Poczekaj na załadowanie list przypisań.');
      return;
    }
    if ((coach && this.groupsError()) || (athlete && this.athletesError())) {
      this.errorMessage.set(
        'Nie udało się pobrać wymaganych opcji przypisań. Zamknij formularz i spróbuj ponownie.',
      );
      return;
    }

    const request = {
      username: this.form.controls.username.value.trim(),
      firstName: this.form.controls.firstName.value.trim(),
      lastName: this.form.controls.lastName.value.trim(),
      roles,
      trainingGroupIds: coach ? this.form.controls.trainingGroupIds.value : [],
      athleteId: athlete ? this.form.controls.athleteId.value : null,
    };

    const saveRequest =
      this.mode === 'CREATE'
        ? this.api.createAccount({
            ...request,
            password: this.form.controls.password.value,
          } satisfies CreateAccountRequest)
        : this.api.updateAccount(this.account!.id, request satisfies UpdateAccountRequest);

    this.setSaving(true);
    saveRequest
      .pipe(
        take(1),
        catchError((error: unknown) => {
          this.handleError(error);
          return EMPTY;
        }),
        finalize(() => this.setSaving(false)),
      )
      .subscribe((account) => {
        this.form.controls.password.reset('');
        this.saved.emit(account);
      });
  }

  private updateAthleteValidator(): void {
    const athleteControl = this.form.controls.athleteId;
    athleteControl.setValidators(this.hasRole('ATHLETE') ? Validators.required : null);
    athleteControl.updateValueAndValidity({ emitEvent: false });
  }

  private loadAssignmentOptions(): void {
    this.groupsLoading.set(true);
    this.groupsError.set(null);
    this.groupsApi
      .getAccessible()
      .pipe(
        take(1),
        catchError(() => {
          this.groupsError.set('Nie udało się pobrać grup treningowych.');
          return EMPTY;
        }),
        finalize(() => this.groupsLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((groups) => this.groups.set(groups));

    this.athletesLoading.set(true);
    this.athletesError.set(null);
    this.athletesApi
      .getAll()
      .pipe(
        take(1),
        catchError(() => {
          this.athletesError.set('Nie udało się pobrać listy zawodników.');
          return EMPTY;
        }),
        finalize(() => this.athletesLoading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((athletes) => this.athletes.set(athletes));
  }

  private setSaving(saving: boolean): void {
    this.saving.set(saving);
    this.savingChange.emit(saving);
  }

  private handleError(error: unknown): void {
    if (!(error instanceof HttpErrorResponse)) {
      this.errorMessage.set('Wystąpił nieoczekiwany błąd. Spróbuj ponownie.');
      return;
    }
    const body = error.error as {
      title?: string;
      detail?: string;
      errors?: Record<string, unknown>;
    } | null;
    const fieldErrors: Record<string, string> = {};
    for (const field of Object.keys(body?.errors ?? {})) {
      if (field === 'username')
        fieldErrors['username'] = 'Wpisz nazwę użytkownika (maksymalnie 100 znaków).';
      if (field === 'password') fieldErrors['password'] = 'Wpisz hasło (maksymalnie 1024 znaki).';
      if (field === 'trainingGroupIds')
        fieldErrors['trainingGroupIds'] = 'Wybierz prawidłowe grupy treningowe.';
      if (field === 'athleteId') fieldErrors['athleteId'] = 'Wybierz prawidłowego zawodnika.';
      if (field === 'firstName') fieldErrors['firstName'] = 'Wpisz imię (maksymalnie 100 znaków).';
      if (field === 'lastName')
        fieldErrors['lastName'] = 'Wpisz nazwisko (maksymalnie 100 znaków).';
      if (field.startsWith('roles')) fieldErrors['roles'] = 'Wybierz co najmniej jedną rolę.';
    }
    this.serverFieldErrors.set(fieldErrors);

    if (error.status === 401) {
      this.errorMessage.set('Sesja wygasła lub użytkownik nie jest zalogowany.');
    } else if (error.status === 403) {
      this.errorMessage.set('Brak uprawnień do zarządzania kontami.');
    } else if (error.status === 409 && body?.title === 'Administrator required') {
      this.errorMessage.set('Nie można odebrać roli ostatniemu aktywnemu administratorowi.');
    } else if (error.status === 409 && body?.title === 'Main trainer required') {
      this.errorMessage.set(
        'To konto jest trenerem głównym grupy. ' +
          'Najpierw wybierz innego trenera głównego na stronie „Grupy treningowe”.',
      );
    } else if (error.status === 409 && body?.detail?.toLowerCase().includes('username')) {
      this.errorMessage.set('Ta nazwa użytkownika jest już zajęta.');
    } else if (error.status === 409 && body?.detail?.toLowerCase().includes('athlete')) {
      this.errorMessage.set('Ten zawodnik ma już przypisane konto.');
    } else if (error.status === 400) {
      this.errorMessage.set(
        this.translateAssignmentError(body?.detail) ??
          'Sprawdź poprawność danych i spróbuj ponownie.',
      );
    } else if (error.status === 404) {
      this.errorMessage.set('Nie znaleziono wskazanej grupy, zawodnika lub konta.');
    } else {
      this.errorMessage.set(
        this.mode === 'CREATE'
          ? 'Nie udało się utworzyć konta. Spróbuj ponownie.'
          : 'Nie udało się zapisać zmian konta. Spróbuj ponownie.',
      );
    }
  }

  private translateAssignmentError(detail?: string): string | null {
    if (!detail) return null;
    if (detail.includes('Training group IDs must be unique')) {
      return 'Każda grupa może być wybrana tylko raz.';
    }
    return null;
  }
}
