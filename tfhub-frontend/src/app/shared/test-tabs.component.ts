import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { hasRole } from '../core/auth/auth.model';
import { AuthService } from '../core/auth/auth.service';

/** Links the three pages of the "Testy" section. Each page keeps its own address. */
@Component({
  imports: [RouterLink, RouterLinkActive],
  selector: 'app-test-tabs',
  template: `
    <nav aria-label="Testy">
      <a routerLink="/results" routerLinkActive="active" ariaCurrentWhenActive="page">Wyniki</a>
      <a routerLink="/testing-sessions" routerLinkActive="active" ariaCurrentWhenActive="page">Sesje z matą</a>
      @if (isAdmin()) {
        <a routerLink="/tests" routerLinkActive="active" ariaCurrentWhenActive="page">Definicje</a>
      }
    </nav>
  `,
  styles: `
    :host { display: block; margin-bottom: var(--space-6); }
    nav { border-bottom: 1px solid var(--surface-border); display: flex; gap: var(--space-2); }
    a {
      align-items: center;
      border-bottom: 3px solid transparent;
      color: var(--text-muted);
      display: flex;
      font-weight: 600;
      margin-bottom: -1px;
      min-height: 2.75rem;
      padding: 0 .75rem;
      text-decoration: none;
      white-space: nowrap;
    }
    a:hover { color: var(--text-primary); }
    a:focus-visible { outline: 3px solid var(--button-focus); outline-offset: -3px; }
    a.active { border-bottom-color: var(--brand-primary); color: var(--brand-primary); }
  `,
})
export class TestTabsComponent {
  private readonly user = inject(AuthService).currentUser;
  readonly isAdmin = computed(() => hasRole(this.user(), 'ADMIN'));
}
