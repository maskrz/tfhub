import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, of } from 'rxjs';
import { vi } from 'vitest';
import { routes } from '../../app.routes';
import { UserRole } from '../../core/auth/auth.model';
import { AuthService } from '../../core/auth/auth.service';
import { AthletesApiService } from '../athletes/athletes-api.service';
import { TestsApiService } from '../tests/tests-api.service';
import { TrainingGroupsApiService } from '../training-groups/training-groups-api.service';
import { ContactMatService } from './contact-mat.service';
import { TestingSession } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import { TestingSessionPage } from './testing-session.page';
import { TestingSessionCreatePage } from './testing-session-create.page';

@Component({ template: 'Login' })
class LoginStub {}

describe('testing session routing', () => {
  const session: TestingSession = {
    canManage: true,
    canDelete: true,
    groups: [],
    id: 8,
    ownerId: 1,
    ownerName: 'Coach',
    protocol: 'CMJ',
    testId: 1,
    date: '2026-12-21',
    resultType: 'TRAINING',
    attemptTarget: 3,
    status: 'ACTIVE',
    participants: [
      {
        id: 4,
        athleteId: 5,
        athleteName: 'Athlete',
        sequenceNumber: 1,
        status: 'PENDING',
        finalValue: null,
        resultId: null,
        attempts: [],
      },
    ],
  };
  const list = vi.fn(() =>
    of({ items: [{ ...session, testName: 'Skok', participantCount: 0 }], total: 1 }),
  );
  const get = vi.fn((id: number) => of({ ...session, id }));
  const create = vi.fn(() => of(session));
  const ensureSession = vi.fn(() =>
    of<{ roles: UserRole[]; athleteId: number | null } | null>({
      roles: ['COACH'],
      athleteId: null,
    }),
  );

  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.setItem('tfhub.testing-session', '8');
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          ...routes.filter((route) => route.path?.startsWith('testing-sessions')),
          { path: 'login', component: LoginStub },
        ]),
        provideLocationMocks(),
        {
          provide: AuthService,
          useValue: { ensureSession, currentUser: signal({ roles: ['COACH'], athleteId: null }) },
        },
        { provide: TestingSessionsApiService, useValue: { list, get, create } },
        { provide: AthletesApiService, useValue: { getTrainable: () => of([]) } },
        {
          provide: TestsApiService,
          useValue: {
            getAll: () =>
              of([
                {
                  id: 1,
                  name: 'Skok',
                  unit: 'm',
                  category: 'DISTANCE',
                  higherIsBetter: true,
                  active: true,
                  contactMatCode: 'CMJ',
                },
              ]),
          },
        },
        {
          provide: TrainingGroupsApiService,
          useValue: { getAssigned: () => of([{ id: 1, name: 'Grupa' }]) },
        },
        {
          provide: ContactMatService,
          useValue: {
            connected: signal(false),
            status: signal(null),
            error: signal(null),
            supported: true,
            known: signal(false),
          },
        },
      ],
    });
  });

  afterEach(() => sessionStorage.removeItem('tfhub.testing-session'));

  it('navigates between the list and workspaces, including reused routes and browser history', async () => {
    const harness = await RouterTestingHarness.create('/testing-sessions');
    TestBed.inject(Router).setUpLocationChangeListener();
    expect(get).not.toHaveBeenCalled();
    const page = await harness.navigateByUrl('/testing-sessions/8', TestingSessionPage);
    expect(page.session()?.id).toBe(8);

    await harness.navigateByUrl('/testing-sessions/9', TestingSessionPage);
    expect(page.session()?.id).toBe(9);
    TestBed.inject(Location).back();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/testing-sessions/8'));
    expect(page.session()?.id).toBe(8);
    TestBed.inject(Location).back();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/testing-sessions'));
  });

  it('opens a newly created session at its workspace URL', async () => {
    const harness = await RouterTestingHarness.create('/testing-sessions/new');
    const page = harness.routeDebugElement!.componentInstance as TestingSessionCreatePage;
    page.testId = 1;
    page.guestNames = ['Gość'];
    void page.save(false);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/testing-sessions/8'));
    expect((harness.routeDebugElement!.componentInstance as TestingSessionPage).session()?.id).toBe(
      8,
    );
  });

  it('cancels a previous workspace load when the session URL changes', async () => {
    const first = new Subject<TestingSession>();
    get.mockReturnValueOnce(first.asObservable());
    const harness = await RouterTestingHarness.create('/testing-sessions/8');
    const page = harness.routeDebugElement!.componentInstance as TestingSessionPage;
    expect(page.busy()).toBe(true);
    await harness.navigateByUrl('/testing-sessions/9', TestingSessionPage);
    expect(page.session()?.id).toBe(9);
    first.next(session);
    first.complete();
    expect(page.session()?.id).toBe(9);
  });

  it('guards both the list and direct workspace URL', async () => {
    ensureSession.mockReturnValue(of(null));
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/testing-sessions');
    expect(TestBed.inject(Router).url).toBe('/login');
    await harness.navigateByUrl('/testing-sessions/8');
    expect(TestBed.inject(Router).url).toBe('/login');
    expect(list).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
  });
});
