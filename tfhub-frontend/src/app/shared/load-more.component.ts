import { Component, input, output } from '@angular/core';

/** The end of a list that is loaded in parts. Shows nothing when everything is loaded. */
@Component({
  selector: 'app-load-more',
  template: `
    @if (shown() < total()) {
      @if (failed()) {
        <p role="alert">Nie udało się pobrać kolejnych pozycji.</p>
      }
      <button
        type="button"
        class="button button--secondary"
        [disabled]="loading()"
        (click)="more.emit()"
      >
        {{ loading() ? 'Ładowanie...' : 'Pokaż więcej' }}
      </button>
    }
  `,
  styles: `
    :host {
      display: grid;
      justify-items: center;
    }
    p {
      color: #8d2929;
      margin: 1rem 0 0;
    }
    .button {
      margin-top: 1rem;
      min-width: min(100%, 16rem);
    }
    @media (max-width: 760px) {
      .button {
        width: 100%;
      }
    }
  `,
})
export class LoadMoreComponent {
  readonly shown = input.required<number>();
  readonly total = input.required<number>();
  readonly loading = input(false);
  readonly failed = input(false);
  readonly more = output<void>();
}
