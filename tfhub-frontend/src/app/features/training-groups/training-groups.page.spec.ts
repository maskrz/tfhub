import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { TrainingGroupsApiService } from './training-groups-api.service';
import { TrainingGroupsPage } from './training-groups.page';

describe('TrainingGroupsPage', () => {
  let fixture: ComponentFixture<TrainingGroupsPage>;
  let api: { getAll: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  const group = { id: 1, name: 'Sprint', coachName: 'Jacek' };

  beforeEach(async () => {
    api = {
      getAll: vi.fn(() => of([group])),
      create: vi.fn(() => of(group)),
      update: vi.fn(() => of(group)),
      delete: vi.fn(() => of(undefined)),
    };
    await TestBed.configureTestingModule({
      imports: [TrainingGroupsPage],
      providers: [{ provide: TrainingGroupsApiService, useValue: api }],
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

  it('validates, creates and edits in the modal', () => {
    const page = fixture.componentInstance;
    page.openForm(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('dialog')).toBeTruthy();
    page.form.setValue({ name: '   ', coachName: '' });
    page.save();
    expect(api.create).not.toHaveBeenCalled();
    page.form.setValue({ name: ' Sprint ', coachName: ' Jacek ' });
    page.save();
    expect(api.create).toHaveBeenCalledWith({ name: 'Sprint', coachName: 'Jacek' });
    expect(page.formOpen()).toBe(false);
    page.openForm(group);
    page.form.setValue({ name: 'Sprint 2', coachName: '' });
    page.save();
    expect(api.update).toHaveBeenCalledWith(1, { name: 'Sprint 2', coachName: null });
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
    page.form.setValue({ name: 'Sprint', coachName: '' });
    page.save();
    page.save();
    page.closeForm();
    expect(api.create).toHaveBeenCalledOnce();
    expect(page.formOpen()).toBe(true);
    pending.next(group);
    pending.complete();
    expect(page.formOpen()).toBe(false);
  });
});
