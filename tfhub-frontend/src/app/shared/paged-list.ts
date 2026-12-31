import { DestroyRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
  defer,
  finalize,
  of,
  switchMap,
  timer,
} from 'rxjs';

const ROWS_PER_PAGE = 25;
const MAX_ROWS_PER_REQUEST = 200;
/** How long to wait for further typing before the server is asked. */
export const TYPING_PAUSE_MS = 300;

/** The requested part of a list, and the number of all matching items. */
export interface Page<T> {
  items: T[];
  total: number;
}

export interface LoadOptions {
  delay?: number;
  /** How many rows to show again, for example after returning to the list. */
  rowCount?: number;
  scrollY?: number;
}

/** A list that the server filters and sorts, loaded in parts. Create it while the page is being created. */
export class PagedList<T extends { id: number }> {
  private readonly loadedItems = signal<T[]>([]);
  private readonly loadedTotal = signal(0);
  readonly items = this.loadedItems.asReadonly();
  /** Number of all items that match the filters, also those not loaded yet. */
  readonly total = this.loadedTotal.asReadonly();
  readonly pending = signal(false);
  readonly loaded = signal(false);
  readonly error = signal<unknown>(null);
  readonly loadingMore = signal(false);
  readonly loadMoreFailed = signal(false);
  /** Nothing can be shown yet. */
  readonly loading = computed(() => this.pending() && !this.loaded());
  /** The visible list is being replaced, for example after a change of filters. */
  readonly refreshing = computed(() => this.pending() && this.loaded());

  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private request: Subscription | null = null;

  /** `fetch` reads the current filters each time it is called. */
  constructor(private readonly fetch: (offset: number, limit: number) => Observable<Page<T>>) {}

  /** Replaces the list; a request that is still running is cancelled. */
  load({ delay = 0, rowCount = 0, scrollY = 0 }: LoadOptions = {}): void {
    this.request?.unsubscribe();
    this.pending.set(true);
    this.error.set(null);
    this.loadMoreFailed.set(false);
    const limit = Math.min(Math.max(rowCount, ROWS_PER_PAGE), MAX_ROWS_PER_REQUEST);
    this.request = (delay ? timer(delay) : of(0))
      .pipe(
        switchMap(() => this.fetch(0, limit)),
        catchError((error: unknown) => {
          this.loadedItems.set([]);
          this.loadedTotal.set(0);
          this.loaded.set(false);
          this.error.set(error);
          return EMPTY;
        }),
        finalize(() => this.pending.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        this.loadedItems.set(page.items);
        this.loadedTotal.set(page.total);
        this.loaded.set(true);
        if (scrollY)
          afterNextRender(() => window.scrollTo({ top: scrollY }), { injector: this.injector });
      });
  }

  /** After a change of the data: the same number of rows, so the list does not jump back to its beginning. */
  reload(): void {
    this.load({ rowCount: this.items().length });
  }

  loadMore(): void {
    if (this.loadingMore() || this.pending()) return;
    this.loadingMore.set(true);
    this.loadMoreFailed.set(false);
    this.request = defer(() => this.fetch(this.items().length, ROWS_PER_PAGE))
      .pipe(
        catchError(() => {
          this.loadMoreFailed.set(true);
          return EMPTY;
        }),
        finalize(() => this.loadingMore.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        // Items added meanwhile move the others, so a part can repeat what is already shown.
        const known = new Set(this.items().map((item) => item.id));
        this.loadedItems.update((current) => [
          ...current,
          ...page.items.filter((item) => !known.has(item.id)),
        ]);
        this.loadedTotal.set(page.items.length ? page.total : this.items().length);
      });
  }
}
