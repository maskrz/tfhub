import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TestFormComponent } from './test-form.component';
import { TestResponse } from './test.model';
import { TestsApiService } from './tests-api.service';

describe('TestFormComponent', () => {
  const api = { createTest: vi.fn(), updateTest: vi.fn() };
  const older: TestResponse = {
    id: 3,
    name: 'Starszy',
    unit: 'm',
    category: 'TIME',
    higherIsBetter: false,
    active: true,
  };

  beforeEach(() => {
    api.createTest.mockReset().mockReturnValue(of(older));
    api.updateTest.mockReset().mockReturnValue(of(older));
    TestBed.configureTestingModule({
      imports: [TestFormComponent],
      providers: [{ provide: TestsApiService, useValue: api }],
    });
  });

  function create(mode: 'CREATE' | 'EDIT', test: TestResponse | null = null) {
    const fixture = TestBed.createComponent(TestFormComponent);
    fixture.componentRef.setInput('mode', mode);
    fixture.componentRef.setInput('test', test);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  it('rejects a unit that does not belong to the category', () => {
    const form = create('CREATE');
    form.form.patchValue({ name: 'Sprint', category: 'TIME', unit: 'm' });
    form.submit();
    expect(api.createTest).not.toHaveBeenCalled();
    expect(form.fieldError('unit')).toBe('Ta kategoria wymaga jednostki s.');

    form.form.patchValue({ unit: 's' });
    form.submit();
    expect(api.createTest).toHaveBeenCalledOnce();
  });

  it('fills in the unit of the chosen category', () => {
    const fixture = TestBed.createComponent(TestFormComponent);
    fixture.componentRef.setInput('mode', 'CREATE');
    fixture.detectChanges();
    const category = fixture.nativeElement.querySelector('#test-category') as HTMLSelectElement;
    category.value = 'SPEED';
    category.dispatchEvent(new Event('change'));
    expect(fixture.componentInstance.form.controls.unit.value).toBe('m/s');
  });

  it('allows renaming an older test with a mismatched unit', () => {
    const form = create('EDIT', older);
    form.form.patchValue({ name: 'Nowa nazwa' });
    form.submit();
    expect(api.updateTest).toHaveBeenCalledOnce();
  });
});
