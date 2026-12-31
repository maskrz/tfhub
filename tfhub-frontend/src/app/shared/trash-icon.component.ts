import { Component } from '@angular/core';

/** Icon for a delete button in a list. Put it in a `button.icon-button` with an `aria-label`. */
@Component({
  selector: 'app-trash-icon',
  template: `<svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 3v7m4-7v7" />
  </svg>`,
  styles: `
    :host {
      display: inline-flex;
    }
    svg {
      fill: none;
      height: 1.25rem;
      stroke: currentColor;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-width: 1.8;
      width: 1.25rem;
    }
  `,
})
export class TrashIconComponent {}
