import { Injectable, inject } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { AuthService } from '../core/auth/auth.service';

interface SavedList {
  userId: number | undefined;
  /** The page that was opened from the list. */
  opened: string;
  state: unknown;
}

/** Remembers the filters and position of a list while one of its entries is open. */
@Injectable({ providedIn: 'root' })
export class ListStateService {
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly lists = new Map<string, SavedList>();
  /** Where the page was scrolled when the user left it; when a page is destroyed, its content is already gone. */
  scrollY = 0;

  constructor() {
    this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) this.scrollY = window.scrollY;
    });
  }

  save(list: string, state: unknown): void {
    const opened = this.router.currentNavigation()?.finalUrl?.toString() ?? '';
    this.lists.set(list, { userId: this.auth.currentUser()?.userId, opened, state });
  }

  /**
   * The saved state when the user returns with the browser's back button, or when an entry was opened from the list
   * and the user returns from an entry; otherwise null, so opening the list from the menu starts afresh. `entries`
   * matches the addresses of entries. Call it while the page is being created.
   */
  restore<T>(list: string, entries?: RegExp): T | null {
    const saved = this.lists.get(list);
    this.lists.delete(list);
    const navigation = this.router.currentNavigation();
    const previous = navigation?.previousNavigation?.finalUrl?.toString() ?? '';
    const returning =
      navigation?.trigger === 'popstate' ||
      (entries?.test(previous) && entries.test(saved?.opened ?? ''));
    return saved && returning && saved.userId === this.auth.currentUser()?.userId
      ? (saved.state as T)
      : null;
  }
}
