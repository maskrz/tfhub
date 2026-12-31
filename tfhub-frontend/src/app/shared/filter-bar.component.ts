import { Component, computed, input, model, signal } from '@angular/core';

let nextPanel = 0;

/**
 * Filters above a list. The search field and an element marked `filterGroup` stay visible on a computer; a phone shows
 * only the search field. All other projected fields are behind the "Filtry" button. Fields that are hidden keep working.
 */
@Component({
  selector: 'app-filter-bar',
  template: `
    @if (searchLabel(); as label) {
      <label class="filter-field search-filter">
        <span>{{ label }}</span>
        <span class="search-field field-control-shell">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.8" cy="10.8" r="6.8"></circle>
            <path d="m16 16 5 5"></path>
          </svg>
          <input
            type="search"
            [attr.aria-label]="searchHint() ?? label"
            [placeholder]="label + '...'"
            [value]="query()"
            (input)="onInput($event)"
          />
        </span>
      </label>
    }
    <div class="group" [class.open]="open()"><ng-content select="[filterGroup]" /></div>
    @if (activeCount() !== undefined) {
      <button
        type="button"
        class="button button--secondary toggle"
        [attr.aria-controls]="panelId"
        [attr.aria-expanded]="open()"
        (click)="open.set(!open())"
      >
        Filtry
        @if (activeCount()) {
          <span class="count count--wide">({{ activeCount() }})</span>
        }
        @if (phoneCount()) {
          <span class="count count--phone">({{ phoneCount() }})</span>
        }
        <span aria-hidden="true">{{ open() ? '▴' : '▾' }}</span>
      </button>
    }
    <div [id]="panelId" class="panel" [class.open]="open()"><ng-content /></div>
  `,
  styles: `
    :host {
      align-items: end;
      display: flex;
      flex-wrap: wrap;
      gap: 1rem;
      margin-bottom: 1.7rem;
    }
    .search-filter {
      flex: 1 1 18rem;
      min-width: 0;
    }
    .search-field {
      gap: 0.8rem;
    }
    svg {
      fill: none;
      flex: 0 0 1.5rem;
      height: 1.5rem;
      stroke: #536078;
      stroke-linecap: round;
      stroke-width: 1.8;
      width: 1.5rem;
    }
    input {
      background: transparent;
      border: 0;
      height: 100%;
      min-width: 0;
      outline: 0;
      padding: 0;
      width: 100%;
    }
    .group {
      flex: 0 1 20rem;
      min-width: 0;
    }
    .group:empty {
      display: none;
    }
    .toggle {
      gap: 0.4rem;
      min-height: var(--field-height);
    }
    .count {
      color: var(--brand-primary);
    }
    .count--phone {
      display: none;
    }
    .panel {
      display: none;
    }
    .panel.open {
      display: grid;
      flex: 0 0 100%;
      gap: 1rem;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr));
    }

    @media (max-width: 760px) {
      :host {
        gap: 0.75rem;
      }
      .search-filter {
        flex-basis: 0;
      }
      .group {
        display: none;
      }
      .group.open {
        display: block;
        flex: 0 0 100%;
        order: 1;
      }
      .group.open:empty {
        display: none;
      }
      .panel.open {
        gap: 0.75rem;
        order: 2;
      }
      .count--wide {
        display: none;
      }
      .count--phone {
        display: inline;
      }
    }
  `,
})
export class FilterBarComponent {
  /** Leave out when the list cannot be searched. */
  readonly searchLabel = input<string>();
  /** Accessible name of the search field, when it should say more than the visible label. */
  readonly searchHint = input<string>();
  readonly query = model('');
  /** Number of filters in use, without the search and the group. Leave out when there are no filters to show. */
  readonly activeCount = input<number>();
  readonly groupActive = input(false);
  readonly panelId = `filter-panel-${nextPanel++}`;
  readonly open = signal(false);
  /** A phone hides the group too, so it counts there. */
  readonly phoneCount = computed(() => (this.activeCount() ?? 0) + (this.groupActive() ? 1 : 0));

  onInput(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.query.set(event.target.value);
  }
}
