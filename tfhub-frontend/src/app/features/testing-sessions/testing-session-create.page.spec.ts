import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TestsApiService } from '../tests/tests-api.service';
import { TrainingGroupsApiService } from '../training-groups/training-groups-api.service';
import { TestingSessionCreatePage } from './testing-session-create.page';
import { TestingSessionsApiService } from './testing-sessions-api.service';

describe('TestingSessionCreatePage', () => {
  const athlete = {
    id: 5,
    firstName: 'Anna',
    lastName: 'Nowak',
    birthYear: 2008,
    gender: 'FEMALE',
    active: true,
    canTrain: true,
    trainingGroupId: 1,
  };
  let groups: { id: number; name: string }[];
  let api: {
    create: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
  };
  let navigate: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    groups = [{ id: 1, name: 'Młodzicy' }];
  });

  function createPage(query: Record<string, string> = {}, code: 'CMJ' | 'DJ' | 'POGO' = 'CMJ') {
    api = {
      create: vi.fn(() => of({ id: 8 })),
      start: vi.fn(() => of({ id: 8 })),
      get: vi.fn(() =>
        of({
          groups: [],
          participants: [
            { athleteId: 5, athleteName: 'Anna Nowak' },
            { athleteId: 6, athleteName: 'Jan Inny' },
            { athleteId: null, athleteName: 'Gość' },
          ],
        }),
      ),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
        },
        { provide: TestingSessionsApiService, useValue: api },
        {
          provide: AthletesApiService,
          useValue: {
            getTrainable: () => of([athlete, { ...athlete, id: 9, trainingGroupId: 2 }]),
          },
        },
        { provide: TrainingGroupsApiService, useValue: { getAssigned: () => of(groups) } },
        {
          provide: TestsApiService,
          useValue: {
            getAll: () =>
              of([
                {
                  id: 2,
                  name: 'Skok',
                  unit: 'm',
                  category: 'DISTANCE',
                  higherIsBetter: true,
                  active: true,
                  contactMatCode: code,
                },
                {
                  id: 3,
                  name: 'Bieg',
                  unit: 's',
                  category: 'TIME',
                  higherIsBetter: false,
                  active: true,
                  contactMatCode: null,
                },
              ]),
          },
        },
      ],
    });
    navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(TestingSessionCreatePage);
    fixture.detectChanges();
    return {
      fixture,
      page: fixture.componentInstance,
      element: fixture.nativeElement as HTMLElement,
    };
  }
  const button = (element: HTMLElement, text: string) =>
    Array.from(element.querySelectorAll('button')).find((item) =>
      item.textContent?.includes(text),
    )!;

  it('creates a guest-only session and starts it', async () => {
    const { fixture, page, element } = createPage();
    expect(page.hasUnsavedChanges()).toBe(false);
    page.testId = 2;
    const input = element.querySelector('input[placeholder="Imię i nazwisko"]') as HTMLInputElement;
    input.value = '  Jan Gość  ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button(element, 'Dodaj osobę').click();
    fixture.detectChanges();
    expect(element.textContent).toContain('Jan Gość');
    expect(page.hasUnsavedChanges()).toBe(true);
    button(element, 'Rozpocznij').click();
    await vi.waitFor(() =>
      expect(navigate).toHaveBeenCalledWith(['/testing-sessions', 8], { replaceUrl: true }),
    );
    expect(api.create).toHaveBeenCalledWith(
      expect.objectContaining({ athleteIds: [], guestNames: ['Jan Gość'], groupIds: [1] }),
    );
    expect(api.start).toHaveBeenCalledWith(8);
    expect(page.hasUnsavedChanges()).toBe(false);
  });

  it.each(['CMJ', 'DJ', 'POGO'] as const)(
    'saves a %s session for later without starting it',
    async (code) => {
      const { page } = createPage({}, code);
      expect(page.matTests().map((test) => test.id)).toEqual([2]);
      page.testId = 2;
      page.selected = [5];
      await page.save(false);
      expect(api.create).toHaveBeenCalledWith(
        expect.objectContaining({ testId: 2, protocol: code, resultType: 'TRAINING' }),
      );
      expect(api.start).not.toHaveBeenCalled();
    },
  );

  it('opens the saved session when starting fails', async () => {
    const { page } = createPage();
    api.start.mockReturnValue(throwError(() => new Error('offline')));
    page.testId = 2;
    page.selected = [5];
    await page.save(true);
    expect(navigate).toHaveBeenCalled();
  });

  it('copies the people of another session and names those who cannot be added', () => {
    const { page, element } = createPage({ from: '7' });
    expect(api.get).toHaveBeenCalledWith(7);
    expect(page.selected).toEqual([5]);
    expect(page.guestNames).toEqual(['Gość']);
    expect(element.textContent).toContain('nie możesz już testować: Jan Inny');
  });

  it('offers athletes of the chosen groups and selects a whole group', () => {
    groups = [
      { id: 1, name: 'Młodzicy' },
      { id: 2, name: 'Juniorzy' },
    ];
    const { fixture, page, element } = createPage();
    expect(page.groupIds()).toEqual([]);
    page.testId = 2;
    page.guestNames = ['Gość'];
    expect(page.canSave).toBe(false);
    page.selectGroups([1, 2]);
    fixture.detectChanges();
    button(element, 'Zaznacz całe grupy').click();
    expect(page.selected).toEqual([5, 9]);
    page.selectGroups([2]);
    expect(page.selected).toEqual([9]);
    expect(page.canSave).toBe(true);
  });
});
