import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { ConfirmService } from '../../shared/confirm.service';
import { TrainingGroupsApiService } from '../training-groups/training-groups-api.service';
import { AthleteFormComponent } from './athlete-form.component';
import { AthleteResponse } from './athlete.model';
import { AthletesApiService } from './athletes-api.service';

describe('AthleteFormComponent PZLA ID', () => {
  let fixture: ComponentFixture<AthleteFormComponent>;
  let api: { updateAthlete: ReturnType<typeof vi.fn>; updatePzlaId: ReturnType<typeof vi.fn> };
  let confirm: ConfirmService;

  async function create(pzlaId: string | null): Promise<void> {
    const athlete: AthleteResponse = {
      id: 8,
      firstName: 'Jan',
      lastName: 'Kowalski',
      birthYear: 2010,
      gender: 'MALE',
      active: true,
      canTrain: true,
      pzlaId,
      trainingGroupId: null,
      aliases: [],
    };
    api = { updateAthlete: vi.fn(() => of(athlete)), updatePzlaId: vi.fn(() => of(athlete)) };
    await TestBed.configureTestingModule({
      imports: [AthleteFormComponent],
      providers: [
        { provide: AthletesApiService, useValue: api },
        { provide: TrainingGroupsApiService, useValue: { getAccessible: () => of([]) } },
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({
              authenticated: true,
              userId: 1,
              username: 'u',
              roles: ['ADMIN'],
              athleteId: null,
            }),
          },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AthleteFormComponent);
    fixture.componentRef.setInput('mode', 'EDIT');
    fixture.componentRef.setInput('athlete', athlete);
    fixture.detectChanges();
    confirm = TestBed.inject(ConfirmService);
  }

  function enterPzlaId(value: string): void {
    const input = fixture.nativeElement.querySelector('#athlete-pzla-id') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it('saves nothing when replacing the ID is not confirmed', async () => {
    await create('163067');
    enterPzlaId('200000');
    expect(fixture.nativeElement.querySelector('#athlete-pzla-id-warning').textContent).toContain(
      'zostaną usunięte',
    );

    fixture.componentInstance.submit();

    expect(confirm.question()?.title).toBe('Zmienić identyfikator PZLA?');
    confirm.answer(false);
    expect(api.updateAthlete).not.toHaveBeenCalled();
    expect(api.updatePzlaId).not.toHaveBeenCalled();
  });

  it('replaces the ID after confirmation', async () => {
    await create('163067');
    enterPzlaId('200000');

    fixture.componentInstance.submit();
    confirm.answer(true);

    expect(api.updatePzlaId).toHaveBeenCalledWith(8, '200000');
  });

  it.each([
    ['163067', '', null],
    [null, '200000', '200000'],
  ])('does not ask when the ID %s becomes "%s"', async (previous, next, sent) => {
    await create(previous);
    enterPzlaId(next);

    fixture.componentInstance.submit();

    expect(confirm.question()).toBeNull();
    expect(api.updatePzlaId).toHaveBeenCalledWith(8, sent);
  });

  it('passes on the data that was saved before the ID was rejected', async () => {
    await create(null);
    api.updatePzlaId.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    const saved = vi.fn();
    const partiallySaved = vi.fn();
    fixture.componentInstance.saved.subscribe(saved);
    fixture.componentInstance.partiallySaved.subscribe(partiallySaved);
    enterPzlaId('200000');

    fixture.componentInstance.submit();

    expect(saved).not.toHaveBeenCalled();
    expect(partiallySaved).toHaveBeenCalledOnce();
  });
});
