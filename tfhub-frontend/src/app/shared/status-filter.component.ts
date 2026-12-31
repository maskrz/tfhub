import { Component, input, model } from '@angular/core';

export type ActiveFilter = '' | 'true' | 'false';

export function matchesActiveFilter(filter: ActiveFilter, active: boolean): boolean {
  return filter === '' || active === (filter === 'true');
}

/** The same "Status" list on every page with active and inactive items. */
@Component({
  selector: 'app-status-filter',
  template: `
    <label class="filter-field">
      <span>Status</span>
      <select
        class="field-control select-with-arrow"
        aria-label="Filtruj według statusu"
        [value]="value()"
        (change)="onChange($event)"
      >
        <option value="">Wszystkie statusy</option>
        <option value="true">{{ activeLabel() }}</option>
        <option value="false">{{ inactiveLabel() }}</option>
      </select>
    </label>
  `,
  styles: ':host { display: block; min-width: 0; }',
})
export class StatusFilterComponent {
  readonly value = model.required<ActiveFilter>();
  readonly activeLabel = input('Aktywne');
  readonly inactiveLabel = input('Nieaktywne');

  onChange(event: Event): void {
    if (event.target instanceof HTMLSelectElement)
      this.value.set(event.target.value as ActiveFilter);
  }
}
