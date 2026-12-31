import { Location } from '@angular/common';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '../core/auth/auth.service';
import { ListStateService } from './list-state.service';

@Component({ selector: 'app-test-list', template: '' })
class ListPage {
  private readonly state = inject(ListStateService);
  readonly restored = this.state.restore<string>('list', /^\/list\/\d+$/);

  constructor() {
    if (this.restored !== 'state')
      inject(DestroyRef).onDestroy(() => this.state.save('list', 'state'));
  }
}

@Component({ selector: 'app-test-other', template: '' })
class OtherPage {}

describe('ListStateService', () => {
  const user = signal<{ userId: number } | null>({ userId: 1 });
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    user.set({ userId: 1 });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'list', component: ListPage },
          { path: 'list/:id', component: OtherPage },
          { path: 'other', component: OtherPage },
        ]),
        { provide: AuthService, useValue: { currentUser: user } },
      ],
    });
    TestBed.inject(Router).setUpLocationChangeListener();
    harness = await RouterTestingHarness.create('/list');
  });

  it('restores the state after returning from an entry, once', async () => {
    await harness.navigateByUrl('/list/3');
    expect((await harness.navigateByUrl('/list', ListPage)).restored).toBe('state');
    await harness.navigateByUrl('/list/3');
    expect((await harness.navigateByUrl('/list', ListPage)).restored).toBeNull();
  });

  it('starts afresh from another page, but not with the back button', async () => {
    await harness.navigateByUrl('/other');
    TestBed.inject(Location).back();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/list'));
    expect((harness.routeDebugElement!.componentInstance as ListPage).restored).toBe('state');

    await harness.navigateByUrl('/other');
    expect((await harness.navigateByUrl('/list', ListPage)).restored).toBeNull();
    await harness.navigateByUrl('/other');
    await harness.navigateByUrl('/list/3');
    expect((await harness.navigateByUrl('/list', ListPage)).restored).toBeNull();
  });

  it('does not show the state of another account', async () => {
    await harness.navigateByUrl('/list/3');
    user.set({ userId: 2 });
    expect((await harness.navigateByUrl('/list', ListPage)).restored).toBeNull();
  });
});
