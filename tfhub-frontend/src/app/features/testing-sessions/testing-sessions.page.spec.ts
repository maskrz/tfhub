import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { TestsApiService } from '../tests/tests-api.service';
import { AuthService } from '../../core/auth/auth.service';
import { TestingSessionSummary } from './testing-session.model';
import { TestingSessionsApiService } from './testing-sessions-api.service';
import { TestingSessionsPage } from './testing-sessions.page';

describe('TestingSessionsPage', () => {
  let session: TestingSessionSummary;
  let api: { list: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    session = { id: 8, ownerName: 'Coach', protocol: 'CMJ', testId: 1, date: '2026-12-21',
      status: 'ACTIVE', participantCount: 1, canManage: true, canDelete: true, groups: [] };
    api = { list: vi.fn(() => of([session])), delete: vi.fn(() => of(undefined)) };
    TestBed.configureTestingModule({ providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { currentUser: signal({ roles: ['COACH'] }) } },
      { provide: TestingSessionsApiService, useValue: api },
      { provide: TestsApiService, useValue: { getAll: () => of([]) } },
    ] });
  });

  it('confirms deletion before removing a session and its stored selection', async () => {
    const pending = new Subject<void>();
    api.delete.mockReturnValue(pending.asObservable());
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.loading()).toBe(false));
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
    const confirm = fixture.nativeElement.querySelector('dialog .button--danger') as HTMLButtonElement;
    confirm.click();
    fixture.detectChanges();
    expect(api.delete).toHaveBeenCalledWith(8);
    expect(confirm.disabled).toBe(true);
    expect((fixture.nativeElement.querySelector('dialog .button--secondary') as HTMLButtonElement).disabled).toBe(true);
    expect(component.sessions()).toHaveLength(1);
    pending.next(); pending.complete();
    fixture.detectChanges();
    expect(component.sessions()).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('dialog')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Sesja z matą została usunięta.');
  });

  it('keeps the session and dialog when deletion fails, and permits retry', async () => {
    api.delete.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 403 })))
      .mockReturnValueOnce(of(undefined));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('.delete-session-button') as HTMLButtonElement).click();
    fixture.detectChanges();
    (fixture.nativeElement.querySelector('dialog .button--danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Brak dostępu do usunięcia sesji lub jej wyników.');
    expect(fixture.componentInstance.sessions()).toHaveLength(1);
    (fixture.nativeElement.querySelector('dialog .button--danger') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.delete).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.sessions()).toHaveLength(0);
  });

  it('renders, searches, filters and sorts sessions using test definitions and protocol fallback', async () => {
    const older: TestingSessionSummary = { ...session, id: 2, testId: 2, protocol: 'DJ',
      date: '2026-01-15', ownerName: 'Anna', status: 'COMPLETED', participantCount: 0 };
    const sameDate: TestingSessionSummary = { ...session, id: 9, testId: 3, protocol: 'POGO',
      ownerName: 'Jan', status: 'DRAFT', participantCount: 0 };
    api.list.mockReturnValue(of([older, session, sameDate]));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    await vi.waitFor(() => expect(component.loading()).toBe(false));
    component.tests.set([{ id: 1, name: 'Wyskok pionowy', unit: 'm', category: 'DISTANCE',
      higherIsBetter: true, active: true, contactMatCode: 'CMJ' }]);
    fixture.detectChanges();
    const rows = () => Array.from(fixture.nativeElement.querySelectorAll('.session-list tbody tr') as NodeListOf<HTMLTableRowElement>);
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('POGO'), expect.stringContaining('Wyskok pionowy'), expect.stringContaining('DJ'),
    ]);
    expect(rows()[1].textContent).toContain('21.12.2026');
    expect(rows()[2].textContent).toContain('Zakończona');

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type="search"]');
    input.value = 'wyskok COACH';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Wyskok pionowy');
    input.value = 'pogo'; input.dispatchEvent(new Event('input')); fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    component.query.set('');
    component.statusFilter.set('COMPLETED');
    component.dateFrom.set('2026-01-01');
    component.dateTo.set('2026-01-31');
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain('Anna');
    component.statusFilter.set('');
    component.dateFrom.set(''); component.dateTo.set('');
    component.sortBy('test');
    fixture.detectChanges();
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringContaining('DJ'), expect.stringContaining('POGO'), expect.stringContaining('Wyskok pionowy'),
    ]);
    component.query.set('brak');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nie znaleziono sesji pasujących do filtrów.');
  });

  it('shows loading and empty states without presenting an empty list prematurely', async () => {
    const response = new Subject<TestingSessionSummary[]>();
    api.list.mockReturnValue(response.asObservable());
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Ładowanie sesji z matą');
    expect(fixture.nativeElement.textContent).not.toContain('Brak sesji z matą');
    expect(fixture.nativeElement.querySelector('.new-session').getAttribute('href')).toBe('/testing-sessions/new');
    response.next([]); response.complete();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Brak sesji z matą do wyświetlenia.');
  });

  it('shows a load error and retries the list request', async () => {
    api.list.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 500 }))).mockReturnValueOnce(of([session]));
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nie udało się pobrać sesji');
    expect(fixture.nativeElement.textContent).not.toContain('Brak sesji z matą');
    const retry = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>)
      .find(button => button.textContent?.includes('Spróbuj ponownie'));
    retry?.click();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelectorAll('.session-list tbody tr')).toHaveLength(1);
  });

  it('links to the session and hides adding from administrators', async () => {
    TestBed.overrideProvider(AuthService, { useValue: { currentUser: signal({ roles: ['ADMIN'] }) } });
    const fixture = TestBed.createComponent(TestingSessionsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.new-session')).toBeNull();
    expect(fixture.nativeElement.querySelector('.session-actions a').getAttribute('href')).toBe('/testing-sessions/8');
  });
});
