import { Component, computed, input, signal } from '@angular/core';
import { formatDate, formatValue } from '../../shared/format';
import { TestResponse } from '../tests/test.model';
import { AthleteProfileResult } from './athlete-profile.model';

const SHOWN_AT_FIRST = 6;

interface BestResult {
  test: TestResponse;
  best: AthleteProfileResult;
  /** The best of the current calendar year, only when it differs from the all-time best. */
  season: AthleteProfileResult | null;
  newestDate: string;
}

/** The athlete's best value in each test; trainings and competitions count alike, as in the club records. */
@Component({
  selector: 'app-athlete-best-results',
  template: `
    @if (bests().length > 0) {
      <h2 id="best-results-heading">Najlepsze wyniki</h2>
      <ul id="best-results" aria-labelledby="best-results-heading">
        @for (item of shown(); track item.test.id) {
          <li>
            <span class="test-name">{{ item.test.name }}</span>
            <span class="value"
              >{{ formatValue(item.best.value, item.test.unit) }} {{ item.test.unit }}</span
            >
            <span class="detail">{{ formatDate(item.best.resultDate) }}</span>
            @if (item.season; as season) {
              <span class="detail season"
                >W tym sezonie: {{ formatValue(season.value, item.test.unit) }}
                {{ item.test.unit }}</span
              >
            }
          </li>
        }
      </ul>
      @if (bests().length > limit) {
        <button
          type="button"
          class="button button--secondary"
          aria-controls="best-results"
          [attr.aria-expanded]="showAll()"
          (click)="showAll.set(!showAll())"
        >
          {{ showAll() ? 'Pokaż mniej' : 'Pokaż wszystkie (' + bests().length + ')' }}
        </button>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    h2 {
      color: #20283a;
      font-size: 1rem;
      font-weight: 600;
      margin: 1rem 0 0.6rem;
    }
    ul {
      display: grid;
      gap: 0.6rem;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 10rem), 1fr));
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      align-content: start;
      background: #f7f9fc;
      border-radius: 0.55rem;
      display: grid;
      gap: 0.15rem;
      min-width: 0;
      padding: 0.6rem 0.75rem;
    }
    .test-name {
      color: #59667e;
      font-size: 0.85rem;
      overflow-wrap: anywhere;
    }
    .value {
      color: #172033;
      font-size: 1.15rem;
      font-weight: 650;
    }
    .detail {
      color: #59667e;
      font-size: 0.82rem;
    }
    .season {
      color: #27344a;
    }
    button {
      margin-top: 0.6rem;
    }
    @media (max-width: 600px) {
      ul {
        grid-template-columns: 1fr 1fr;
      }
    }
  `,
})
export class AthleteBestResultsComponent {
  readonly tests = input.required<TestResponse[]>();
  /** Every result of the athlete, not only the filtered ones. */
  readonly results = input.required<AthleteProfileResult[]>();
  readonly limit = SHOWN_AT_FIRST;
  readonly showAll = signal(false);
  readonly formatDate = formatDate;
  readonly formatValue = formatValue;

  readonly bests = computed<BestResult[]>(() => {
    const season = `${new Date().getFullYear()}-`;
    const items: BestResult[] = [];
    for (const test of this.tests()) {
      const results = this.results().filter((result) => result.testId === test.id);
      if (results.length === 0) continue;
      const best = this.best(results, test.higherIsBetter);
      const thisSeason = results.filter((result) => result.resultDate.startsWith(season));
      const seasonBest = thisSeason.length > 0 ? this.best(thisSeason, test.higherIsBetter) : null;
      items.push({
        test,
        best,
        season: seasonBest && seasonBest.value !== best.value ? seasonBest : null,
        newestDate: results.reduce(
          (newest, result) => (result.resultDate > newest ? result.resultDate : newest),
          '',
        ),
      });
    }
    return items.sort(
      (left, right) =>
        right.newestDate.localeCompare(left.newestDate) ||
        left.test.name.localeCompare(right.test.name, 'pl'),
    );
  });

  readonly shown = computed(() =>
    this.showAll() ? this.bests() : this.bests().slice(0, SHOWN_AT_FIRST),
  );

  /** Among equal values the most recent one is shown. */
  private best(results: AthleteProfileResult[], higherIsBetter: boolean): AthleteProfileResult {
    return results.reduce((best, result) => {
      if (result.value !== best.value)
        return result.value > best.value === higherIsBetter ? result : best;
      return (result.resultDate.localeCompare(best.resultDate) || result.id - best.id) > 0
        ? result
        : best;
    });
  }
}
