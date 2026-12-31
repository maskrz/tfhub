import {
  Component,
  ElementRef,
  HostListener,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';

const GAP = 6;

/**
 * The "⋯" button with less frequent actions of a table row, or a button with `text` that opens a menu.
 * Mark each projected action with `row-menu-item`.
 */
@Component({
  selector: 'app-row-menu',
  template: `
    <button
      #trigger
      type="button"
      [class]="text() ? 'button button--secondary text-trigger' : 'trigger'"
      [attr.aria-label]="label()"
      [attr.aria-expanded]="position() !== null"
      (click)="toggle()"
    >
      @if (text()) {
        {{ text() }} <span aria-hidden="true">▾</span>
      } @else {
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="5" cy="12" r="2"></circle>
          <circle cx="12" cy="12" r="2"></circle>
          <circle cx="19" cy="12" r="2"></circle>
        </svg>
      }
    </button>
    @if (position(); as place) {
      <!-- The handler reacts to its links and buttons, which keyboards reach and activate. -->
      <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
      <div
        class="panel"
        [style.left.px]="place.left"
        [style.right.px]="place.right"
        [style.top.px]="place.top"
        [style.bottom.px]="place.bottom"
        (click)="choose()"
      >
        <ng-content />
      </div>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .trigger {
      align-items: center;
      background: #fff;
      border: 1px solid var(--button-border);
      border-radius: 0.65rem;
      color: var(--button-secondary-text);
      cursor: pointer;
      display: inline-flex;
      height: 2.9rem;
      justify-content: center;
      width: 2.9rem;
    }
    .trigger:hover,
    .trigger[aria-expanded='true'] {
      background: var(--button-hover);
    }
    .trigger:focus-visible {
      outline: 3px solid var(--button-focus);
      outline-offset: 2px;
    }
    .text-trigger {
      flex: 1 1 auto;
      gap: 0.45rem;
    }
    svg {
      fill: currentColor;
      height: 1.25rem;
      width: 1.25rem;
    }
    .panel {
      background: #fff;
      border: 1px solid var(--button-border);
      border-radius: 0.65rem;
      box-shadow: 0 0.5rem 1.4rem #17203324;
      display: grid;
      min-width: 11rem;
      padding: 0.35rem;
      position: fixed;
      z-index: 20;
    }
  `,
})
export class RowMenuComponent {
  readonly label = input.required<string>();
  readonly text = input<string>();
  /** Fixed to the window, because a scrollable table would cut the menu off. */
  readonly position = signal<{
    left: number | null;
    right: number | null;
    top: number | null;
    bottom: number | null;
  } | null>(null);
  private openedAt = 0;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly trigger = viewChild.required<ElementRef<HTMLButtonElement>>('trigger');

  toggle(): void {
    if (this.position()) {
      this.close();
      return;
    }
    const button = this.trigger().nativeElement.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    this.openedAt = button.top;
    const openUp = button.bottom > height * 0.7;
    // Opens towards the middle of the screen, so it cannot reach past the edge of a phone.
    const inLeftHalf = button.left + button.right < width;
    this.position.set({
      left: inLeftHalf ? button.left : null,
      right: inLeftHalf ? null : width - button.right,
      top: openUp ? null : button.bottom + GAP,
      bottom: openUp ? height - button.top + GAP : null,
    });
  }

  choose(): void {
    // A dialog opened by the action returns focus here when it closes.
    this.trigger().nativeElement.focus();
    this.close();
  }

  @HostListener('document:click', ['$event'])
  closeOutside(event: MouseEvent): void {
    if (event.target instanceof Node && !this.host.contains(event.target)) this.close();
  }

  @HostListener('document:keydown.escape')
  closeWithKeyboard(): void {
    if (!this.position()) return;
    this.trigger().nativeElement.focus();
    this.close();
  }

  /** Also called for a scroll that ended just before opening, so check that the button really moved. */
  @HostListener('window:scroll')
  closeAfterScroll(): void {
    if (
      this.position() &&
      Math.abs(this.trigger().nativeElement.getBoundingClientRect().top - this.openedAt) > 2
    )
      this.close();
  }

  @HostListener('window:resize')
  close(): void {
    this.position.set(null);
  }
}
