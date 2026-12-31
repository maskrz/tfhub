import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestResponse } from '../tests/test.model';
import { AthleteBestResultsComponent } from './athlete-best-results.component';
import { AthleteProfileResult } from './athlete-profile.model';

const year = new Date().getFullYear();
const test = (id: number, higherIsBetter = false): TestResponse => ({
  id,
  name: `Test ${id}`,
  unit: higherIsBetter ? 'm' : 's',
  category: 'TIME',
  higherIsBetter,
  active: true,
});
const result = (
  id: number,
  testId: number,
  value: number,
  resultDate: string,
  type: 'TRAINING' | 'COMPETITION' = 'TRAINING',
): AthleteProfileResult => ({ id, testId, testName: '', testUnit: '', value, resultDate, type });

describe('AthleteBestResultsComponent', () => {
  let fixture: ComponentFixture<AthleteBestResultsComponent>;

  function create(tests: TestResponse[], results: AthleteProfileResult[]): string[] {
    fixture = TestBed.createComponent(AthleteBestResultsComponent);
    fixture.componentRef.setInput('tests', tests);
    fixture.componentRef.setInput('results', results);
    fixture.detectChanges();
    return items();
  }
  const items = () =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')].map((item) =>
      [...item.children].map((part) => part.textContent!.replace(/\s+/g, ' ').trim()).join(' '),
    );

  it('takes the best training or competition result in the direction of the test', () => {
    const shown = create(
      [test(1), test(2, true)],
      [
        result(1, 1, 7.5, '2020-05-01'),
        result(2, 1, 7.2, '2020-05-02', 'COMPETITION'),
        result(3, 1, 7.9, '2020-05-03'),
        result(4, 2, 5.1, '2020-04-01', 'COMPETITION'),
        result(5, 2, 5.6, '2020-04-02'),
      ],
    );
    expect(shown).toEqual(['Test 1 7,20 s 02.05.2020', 'Test 2 5,6 m 02.04.2020']);
  });

  it('shows the best of this season only when it differs', () => {
    const shown = create(
      [test(1), test(2)],
      [
        result(1, 1, 7.2, '2020-05-01'),
        result(2, 1, 7.4, `${year}-01-01`),
        result(3, 1, 7.6, `${year}-01-02`),
        result(4, 2, 7.1, '2020-05-01'),
        result(5, 2, 7.1, `${year}-01-01`),
      ],
    );
    expect(shown[0]).toBe('Test 1 7,20 s 01.05.2020 W tym sezonie: 7,40 s');
    expect(shown[1]).toBe(`Test 2 7,10 s 01.01.${year}`);
  });

  it('shows six tests with the newest results and the rest on request', () => {
    const tests = Array.from({ length: 8 }, (_, index) => test(index + 1));
    const shown = create(
      tests,
      tests.map((item) => result(item.id, item.id, 7, `2020-01-0${item.id}`)),
    );
    expect(shown.map((item) => item.slice(0, 6))).toEqual([
      'Test 8',
      'Test 7',
      'Test 6',
      'Test 5',
      'Test 4',
      'Test 3',
    ]);
    const button = fixture.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(button.textContent?.trim()).toBe('Pokaż wszystkie (8)');
    button.click();
    fixture.detectChanges();
    expect(items()).toHaveLength(8);
  });

  it('shows nothing without results', () => {
    create([test(1)], []);
    expect((fixture.nativeElement as HTMLElement).textContent?.trim()).toBe('');
  });
});
