import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TrainingGroupsApiService } from '../training-groups/training-groups-api.service';
import { FreeTextTrainingEditPage } from './free-text-training-edit.page';
import { EditFreeTextTrainingRequest } from './training.model';
import { TrainingsApiService } from './trainings-api.service';

describe('FreeTextTrainingEditPage equipment', () => {
  it('loads, edits and clears the private multiline note', async () => {
    const api = {
      getById: vi.fn(() =>
        of({
          id: 12,
          canManage: true,
          name: 'Training',
          trainingDate: null,
          status: 'PLANNED',
          trainingType: 'FREE_TEXT',
          assignmentType: 'GROUP',
          trainingGroup: { id: 1, name: 'Group' },
          assignedAthletes: [],
          definitions: [],
          equipment: 'Piłka\nGumy',
          sections: [{ id: 2, title: 'Warmup', content: 'Run', sequenceNumber: 1 }],
        }),
      ),
      updateFreeText: vi.fn((_id: number, _request: EditFreeTextTrainingRequest) => of({ id: 12 })),
    };
    await TestBed.configureTestingModule({
      imports: [FreeTextTrainingEditPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => '12' } } } },
        { provide: TrainingsApiService, useValue: api },
        {
          provide: TrainingGroupsApiService,
          useValue: { getAssigned: () => of([{ id: 1, name: 'Group' }]) },
        },
        { provide: AthletesApiService, useValue: { getTrainable: () => of([]) } },
      ],
    }).compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(FreeTextTrainingEditPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const textarea = fixture.nativeElement.querySelector('#equipment') as HTMLTextAreaElement;
    expect(textarea.value).toBe('Piłka\nGumy');
    textarea.value = '';
    textarea.dispatchEvent(new Event('input'));
    fixture.componentInstance.submit();
    expect(api.updateFreeText.mock.calls[0][1].equipment).toBeNull();
  });

  it('lists and keeps an assigned athlete whom the coach can no longer add', async () => {
    const api = {
      getById: vi.fn(() =>
        of({
          id: 12,
          canManage: true,
          name: 'Training',
          trainingDate: null,
          status: 'PLANNED',
          trainingType: 'FREE_TEXT',
          assignmentType: 'ATHLETES',
          trainingGroup: null,
          assignedAthletes: [
            { id: 1, firstName: 'Jan', lastName: 'Kowalski' },
            { id: 2, firstName: 'Anna', lastName: 'Nowak' },
          ],
          definitions: [],
          equipment: null,
          sections: [{ id: 2, title: 'Warmup', content: 'Run', sequenceNumber: 1 }],
        }),
      ),
      updateFreeText: vi.fn((_id: number, _request: EditFreeTextTrainingRequest) => of({ id: 12 })),
    };
    await TestBed.configureTestingModule({
      imports: [FreeTextTrainingEditPage],
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => '12' } } } },
        { provide: TrainingsApiService, useValue: api },
        { provide: TrainingGroupsApiService, useValue: { getAssigned: () => of([]) } },
        {
          provide: AthletesApiService,
          useValue: { getTrainable: () => of([{ id: 1, firstName: 'Jan', lastName: 'Kowalski' }]) },
        },
      ],
    }).compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(FreeTextTrainingEditPage);
    fixture.detectChanges();
    await fixture.whenStable();

    expect(fixture.componentInstance.athleteOptions()).toEqual([
      { id: 1, name: 'Jan Kowalski' },
      { id: 2, name: 'Anna Nowak (nieaktywny lub spoza Twoich grup)' },
    ]);
    fixture.componentInstance.submit();
    expect(api.updateFreeText.mock.calls[0][1].athleteIds).toEqual([1, 2]);

    api.updateFreeText.mockReturnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: { detail: "At least one athlete must belong to the coach's groups" },
          }),
      ),
    );
    fixture.componentInstance.onAthleteIdsChange([2]);
    fixture.componentInstance.submit();
    expect(fixture.componentInstance.errorMessage()).toContain(
      'co najmniej jednego zawodnika ze swoich grup',
    );
    expect(fixture.componentInstance.form.controls.athleteIds.value).toEqual([2]);
  });
});
