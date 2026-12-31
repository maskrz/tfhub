import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { hasRole } from '../core/auth/auth.model';
import { AuthService } from '../core/auth/auth.service';

/** Links the three pages of the "Testy" section. Each page keeps its own address. */
@Component({
  imports: [RouterLink, RouterLinkActive],
  selector: 'app-test-tabs',
  template: `
    <nav class="tabs" aria-label="Testy">
      <a
        routerLink="/results"
        class="tab"
        routerLinkActive="tab--active"
        ariaCurrentWhenActive="page"
        >Wyniki</a
      >
      <a
        routerLink="/testing-sessions"
        class="tab"
        routerLinkActive="tab--active"
        ariaCurrentWhenActive="page"
        >Sesje z matą</a
      >
      @if (isAdmin()) {
        <a
          routerLink="/tests"
          class="tab"
          routerLinkActive="tab--active"
          ariaCurrentWhenActive="page"
          >Definicje</a
        >
      }
    </nav>
  `,
  styles: ':host { display: block; margin-bottom: var(--space-6); }',
})
export class TestTabsComponent {
  private readonly user = inject(AuthService).currentUser;
  readonly isAdmin = computed(() => hasRole(this.user(), 'ADMIN'));
}
