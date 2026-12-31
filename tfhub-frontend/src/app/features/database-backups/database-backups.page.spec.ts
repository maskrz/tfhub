import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { DatabaseBackupsApiService } from './database-backups-api.service';
import { DatabaseBackupsPage } from './database-backups.page';

describe('DatabaseBackupsPage', () => {
  let fixture: ComponentFixture<DatabaseBackupsPage>;
  const api = {
    status: vi.fn(),
    start: vi.fn(),
  };

  beforeEach(async () => {
    api.status.mockReset().mockReturnValue(
      of({
        status: 'NEVER',
        lastSuccessfulAt: null,
        fileSize: null,
        lastError: null,
        storedCount: 0,
      }),
    );
    api.start.mockReset().mockReturnValue(of(void 0));
    await TestBed.configureTestingModule({
      imports: [DatabaseBackupsPage],
      providers: [{ provide: DatabaseBackupsApiService, useValue: api }],
    }).compileComponents();
    fixture = TestBed.createComponent(DatabaseBackupsPage);
    fixture.detectChanges();
  });

  it('starts a backup and refreshes the status', () => {
    (fixture.nativeElement.querySelector('.button--primary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(api.start).toHaveBeenCalledOnce();
    expect(api.status).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('Rozpoczęto tworzenie kopii');
  });

  it('reports a rejected concurrent backup', () => {
    api.start.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));
    (fixture.nativeElement.querySelector('.button--primary') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain(
      'już wykonywana',
    );
  });

  it('disables the start action while a backup is running', () => {
    fixture.componentInstance.status.set({
      status: 'RUNNING',
      lastSuccessfulAt: null,
      fileSize: null,
      lastError: null,
      storedCount: 0,
    });
    fixture.detectChanges();
    expect(
      (fixture.nativeElement.querySelector('.button--primary') as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});
