import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../core/auth/auth.service';
import { ListStateService } from '../../shared/list-state.service';
import { TestingSessionFilters, TestingSessionSummary } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import { TestingSessionsPage } from './testing-sessions.page';

const page = (items: TestingSessionSummary[], total = items.length) => ({ items, total });

describe('TestingSessionsPage', () => {
  let session: TestingSessionSummary;
  let api: { list: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    session = {
      id: 8,
      ownerName: 'Coach',
      protocol: 'CMJ',
      testId: 1,
      testName: 'Wyskok pionowy',
      date: '2026-12-21',
      status: 'ACTIVE',
      participantCount: 1,
      canManage: true,
      canDelete: true,
      groups: [],
    };
    api = { list: vi.fn(() => of(page([session]))), delete: vi.fn(() => of(undefined)) };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { currentUser: signal({ roles: ['COACH'] }) } },
        { provide: TestingSessionsApiService, useValue: api },
      ],
    });
  });

  it('confirms deletion before removing a session and its stored selection', async () => {
    const pending = new Subject<void>();
    api.delete.mockReturnValue(pending.asObservable());
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.list.loading()).toBe(false));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.delete-session-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.delete).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('wszystkie próby i powiązane wyniki');
    expect(fixture.nativeElement.textContent).toContain('Usunięcie nie zatrzyma pomiaru na macie');
    (fixture.nativeElement.querySelector('dialog .button--secondary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.delete).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('dialog')).toBeNull();
    (fixture.nativeElement.querySelector('.delete-session-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    const confirm = fixture.nativeElement.querySelector(
      'dialog .button--danger',
    ) as HTMLButtonElement;
    confirm.click();
    fixture.detectChanges();
    expect(api.delete).toHaveBeenCalledWith(8);
    expect(confirm.disabled).toBe(true);
    expect(
      (fixture.nativeElement.querySelector('dialog .button--secondary') as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(component.list.items()).toHaveLength(1);
    api.list.mockReturnValue(of(page([])));
    pending.next();
    pending.complete();
    fixture.detectChanges();
    expect(component.list.items()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('dialog')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Sesja z matą została usunięta.');
  });

  it('keeps the session and dialog when deletion fails, and permits retry', async () => {
    api.delete
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 403 })))
      .mockReturnValueOnce(of(undefined));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.list.loading()).toBe(false));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.delete-session-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('dialog .button--danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(
      'Brak dostępu do usunięcia sesji lub jej wyników.',
    );
    expect(fixture.componentInstance.list.items()).toHaveLength(1);
    api.list.mockReturnValue(of(page([])));
    (fixture.nativeElement.querySelector('dialog .button--danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.delete).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.list.items()).toHaveLength(0);
  });

  it('shows sessions in the order of the server and loads the next part', () => {
    const other: TestingSessionSummary = {
      ...session,
      id: 2,
      testName: 'Pogo',
      protocol: 'POGO',
      date: '2026-01-15',
      ownerName: 'Anna',
      status: 'COMPLETED',
      participantCount: 0,
      groups: [{ id: 1, name: 'Sprint' }],
    };
    api.list
      .mockReturnValueOnce(of(page([session], 2)))
      .mockReturnValueOnce(of(page([session, other], 2)));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(api.list).toHaveBeenCalledWith(
      { query: '', status: '', fromDate: '', toDate: '', sort: 'DATE', ascending: false },
      0,
      25,
    );
    expect(host.querySelector('.list-count')?.textContent).toBe('Pokazano 1 z 2');
    (host.querySelector('app-load-more button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.list).toHaveBeenLastCalledWith(expect.anything(), 1, 25);
    const rows = Array.from(host.querySelectorAll('.session-list tbody tr'), (row) =>
      row.textContent?.replace(/\s+/g, ' '),
    );
    expect(rows).toEqual([
      expect.stringContaining('Wyskok pionowy'),
      expect.stringContaining('POGO · Sprint'),
    ]);
    expect(rows[0]).toContain('21.12.2026');
    expect(rows[1]).toContain('Zakończona');
    expect(host.querySelector('app-load-more button')).toBeNull();
  });

  it('sends the search, filters and order to the server', () => {
    vi.useFakeTimers();
    try {
      const fixture = TestBed.createComponent(TestingSessionsPage);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;
      const type = (selector: string, value: string, event = 'input') => {
        const field = host.querySelector(selector) as HTMLInputElement | HTMLSelectElement;
        field.value = value;
        field.dispatchEvent(new Event(event));
        vi.advanceTimersByTime(300);
        fixture.detectChanges();
      };
      const last = () => api.list.mock.lastCall![0] as TestingSessionFilters;
      type('input[type="search"]', ' wyskok ');
      type('[aria-label="Data sesji od"]', '2026-01-01');
      type('[aria-label="Data sesji do"]', '2026-01-31');
      type('select', 'COMPLETED', 'change');
      expect(last()).toEqual({
        query: 'wyskok',
        status: 'COMPLETED',
        fromDate: '2026-01-01',
        toDate: '2026-01-31',
        sort: 'DATE',
        ascending: false,
      });
      fixture.componentInstance.sortBy('TEST');
      expect(last()).toMatchObject({ sort: 'TEST', ascending: true });
      fixture.componentInstance.sortBy('TEST');
      expect(last()).toMatchObject({ sort: 'TEST', ascending: false });

      const requests = api.list.mock.calls.length;
      type('[aria-label="Data sesji do"]', '2025-01-31');
      expect(api.list).toHaveBeenCalledTimes(requests);
      expect(host.textContent).toContain('Nie znaleziono sesji pasujących do filtrów.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('returns to the same filters and length, and remembers them when left', () => {
    const filters: TestingSessionFilters = {
      query: 'a',
      status: 'ACTIVE',
      fromDate: '',
      toDate: '2026-12-31',
      sort: 'PARTICIPANTS',
      ascending: true,
    };
    const restore = vi
      .spyOn(ListStateService.prototype, 'restore')
      .mockReturnValue({ filters, rowCount: 50, scrollY: 0 });
    const save = vi.spyOn(ListStateService.prototype, 'save');
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    expect(api.list).toHaveBeenCalledExactlyOnceWith(filters, 0, 50);
    fixture.destroy();
    expect(save).toHaveBeenCalledWith('testing-sessions', { filters, rowCount: 1, scrollY: 0 });
    restore.mockRestore();
    save.mockRestore();
  });

  it('shows loading and empty states without presenting an empty list prematurely', async () => {
    const response = new Subject<ReturnType<typeof page>>();
    api.list.mockReturnValue(response.asObservable());
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ładowanie sesji z matą');
    expect(fixture.nativeElement.textContent).not.toContain('Brak sesji z matą');
    expect(fixture.nativeElement.querySelector('.new-session').getAttribute('href')).toBe(
      '/testing-sessions/new',
    );
    response.next(page([]));
    response.complete();
    await vi.waitFor(() => expect(fixture.componentInstance.list.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Brak sesji z matą do wyświetlenia.');
  });

  it('shows a load error and retries the list request', async () => {
    api.list
      .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 })))
      .mockReturnValueOnce(of(page([session])));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.list.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nie udało się pobrać sesji');
    expect(fixture.nativeElement.textContent).not.toContain('Brak sesji z matą');
    const retry = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.includes('Spróbuj ponownie'));
    retry?.click();
    await vi.waitFor(() => expect(fixture.componentInstance.list.loading()).toBe(false));
    fixture.detectChanges();
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelectorAll('.session-list tbody tr')).toHaveLength(1);
  });

  it('links to the session and hides adding from administrators', async () => {
    TestBed.overrideProvider(AuthService, {
      useValue: { currentUser: signal({ roles: ['ADMIN'] }) },
    });
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.new-session')).toBeNull();
    expect(fixture.nativeElement.querySelector('.session-actions a').getAttribute('href')).toBe(
      '/testing-sessions/8',
    );
  });
});
