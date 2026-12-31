import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { AccountResponse } from '../accounts/account.model';
import { AccountsApiService } from '../accounts/accounts-api.service';
import { ManagedTrainingGroup, TrainingGroupsApiService } from './training-groups-api.service';
import { TrainingGroupsPage } from './training-groups.page';

describe('TrainingGroupsPage', () => {
  let fixture: ComponentFixture<TrainingGroupsPage>;
  let api: {
    getAll: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  const trainer = (
    id: number,
    username: string,
    firstName: string | null,
    active = true,
  ): AccountResponse => ({
    id,
    username,
    firstName,
    lastName: null,
    roles: ['COACH'],
    active,
    trainingGroups: [],
    athlete: null,
  });
  const trainers = [
    trainer(2, 'jk', 'Jacek'),
    trainer(3, 'ewa', null),
    trainer(4, 'dawny', null, false),
  ];
  const group: ManagedTrainingGroup = {
    id: 1,
    name: 'Sprint',
    mainTrainerId: 2,
    trainers: [trainers[0], trainers[2]],
    athleteCount: 7,
    canDelete: true,
  };

  beforeEach(async () => {
    api = {
      getAll: vi.fn(() => of([group])),
      create: vi.fn(() => of(group)),
      update: vi.fn(() => of(group)),
      delete: vi.fn(() => of(undefined)),
    };
    await TestBed.configureTestingModule({
      imports: [TrainingGroupsPage],
      providers: [
        { provide: TrainingGroupsApiService, useValue: api },
        { provide: AccountsApiService, useValue: { getTrainers: () => of(trainers) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TrainingGroupsPage);
    fixture.detectChanges();
  });

  it('loads and filters groups by name or trainer', () => {
    expect(fixture.nativeElement.textContent).toContain('Sprint');
    fixture.componentInstance.query.set('jacek');
    expect(fixture.componentInstance.visibleGroups()).toEqual([group]);
    fixture.componentInstance.query.set('missing');
    expect(fixture.componentInstance.visibleGroups()).toEqual([]);
    expect(api.getAll).toHaveBeenCalledOnce();
  });

  it('shows the number of athletes and blocks deleting a group in use, with the reason', () => {
    const host = fixture.nativeElement as HTMLElement;
    const remove = () => host.querySelector('.icon-button') as HTMLButtonElement;
    expect(host.querySelector('[data-label="Aktywni zawodnicy"]')?.textContent).toBe('7');
    expect(remove().disabled).toBe(false);
    expect(host.querySelector('#group-in-use-hint')).toBeNull();
    fixture.componentInstance.groups.set([{ ...group, canDelete: false }]);
    fixture.detectChanges();
    expect(remove().disabled).toBe(true);
    expect(host.querySelector('#group-in-use-hint')?.textContent).toContain('także nieaktywnych');
  });

  it('validates, creates and edits in the modal', () => {
    const page = fixture.componentInstance;
    page.openForm(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('dialog')).toBeTruthy();
    page.form.setValue({ name: '   ', trainerIds: [2], mainTrainerId: 2 });
    page.save();
    expect(api.create).not.toHaveBeenCalled();
    page.form.controls.name.setValue(' Sprint ');
    page.onTrainerIdsChange([2]);
    expect(page.form.controls.mainTrainerId.value).toBe(2);
    page.save();
    expect(api.create).toHaveBeenCalledWith({ name: 'Sprint', trainerIds: [2], mainTrainerId: 2 });
    expect(page.formOpen()).toBe(false);
    page.openForm(group);
    page.form.setValue({ name: 'Sprint 2', trainerIds: [2, 3], mainTrainerId: 3 });
    page.save();
    expect(api.update).toHaveBeenCalledWith(1, {
      name: 'Sprint 2',
      trainerIds: [2, 3],
      mainTrainerId: 3,
    });
  });

  it('requires confirmation and displays in-use conflicts without losing the group', () => {
    api.delete.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    const page = fixture.componentInstance;
    page.askDelete(group);
    expect(api.delete).not.toHaveBeenCalled();
    page.delete();
    expect(api.delete).toHaveBeenCalledWith(1);
    expect(page.deleteError()).toContain('Nie można usunąć grupy');
    expect(page.pendingDelete()).toEqual(group);
    expect(page.groups()).toEqual([group]);
  });

  it('prevents cancellation and duplicate saves while saving', () => {
    const pending = new Subject<typeof group>();
    api.create.mockReturnValue(pending);
    const page = fixture.componentInstance;
    page.openForm(null);
    page.form.setValue({ name: 'Sprint', trainerIds: [2], mainTrainerId: 2 });
    page.save();
    page.save();
    page.closeForm();
    expect(api.create).toHaveBeenCalledOnce();
    expect(page.formOpen()).toBe(true);
    pending.next(group);
    pending.complete();
    expect(page.formOpen()).toBe(false);
  });

  it('requires a new main trainer when the current one is removed and offers only active trainers', () => {
    const page = fixture.componentInstance;
    page.openForm(null);
    expect(page.trainerOptions.map((option) => option.id)).toEqual([2, 3]);
    page.openForm(group);
    expect(page.trainerOptions.map((option) => option.id)).toEqual([2, 3, 4]);
    page.onTrainerIdsChange([2, 3, 4]);
    expect(page.form.controls.mainTrainerId.value).toBe(2);
    expect(page.mainTrainerOptions.map((option) => option.id)).toEqual([2, 3]);
    page.onTrainerIdsChange([4]);
    expect(page.form.controls.mainTrainerId.value).toBeNull();
    page.save();
    expect(api.update).not.toHaveBeenCalled();
    expect(page.formError()).toContain('trenera głównego');
  });
});
