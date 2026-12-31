import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { EMPTY, catchError, filter, map, take } from 'rxjs';
import { displayName, hasRole, homeUrl, isStaff } from '../auth/auth.model';
import { AuthService } from '../auth/auth.service';
import { ChangePasswordModalComponent } from '../auth/change-password-modal.component';

@Component({
  imports: [ChangePasswordModalComponent, RouterLink, RouterLinkActive],
  selector: 'app-header',
  template: `
    <header class="app-header">
      <a class="brand" [routerLink]="homeLink()" aria-label="TFHUB — strona główna">
        <img src="/tfhub-banner.png" alt="TFHub" />
      </a>
      @if (user(); as account) {
        <button
          #navigationButton
          class="navigation-toggle"
          type="button"
          aria-controls="main-navigation"
          [attr.aria-expanded]="navigationOpen()"
          (click)="toggleNavigation()"
        >
          Menu
        </button>
        <!-- The handler reacts to its links and buttons, which keyboards reach and activate. -->
        <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
        <nav
          id="main-navigation"
          aria-label="Nawigacja główna"
          [class.navigation-open]="navigationOpen()"
          (click)="onNavigationClick($event)"
        >
          @if (isStaff(account)) {
            <a
              routerLink="/dashboard"
              [class.active]="section() === 'dashboard'"
              [attr.aria-current]="section() === 'dashboard' ? 'page' : null"
              >Panel główny</a
            >
            <a
              routerLink="/trainings"
              [class.active]="section() === 'trainings'"
              [attr.aria-current]="section() === 'trainings' ? 'page' : null"
              >Treningi</a
            >
            <a
              routerLink="/results"
              [class.active]="section() === 'tests'"
              [attr.aria-current]="section() === 'tests' ? 'page' : null"
              >Testy</a
            >
            <a
              routerLink="/athletes"
              [class.active]="section() === 'athletes'"
              [attr.aria-current]="section() === 'athletes' ? 'page' : null"
              >Zawodnicy</a
            >
          }
          @if (hasRole(account, 'ADMIN')) {
            <div class="management-menu" routerLinkActive="active">
              <button
                #managementButton
                type="button"
                class="management-toggle"
                aria-controls="management-links"
                [attr.aria-expanded]="managementOpen()"
                (click)="toggleManagement()"
              >
                Administracja <span aria-hidden="true">▾</span>
              </button>
              <div id="management-links" class="management-links" [hidden]="!managementOpen()">
                <a routerLink="/accounts" routerLinkActive="active" ariaCurrentWhenActive="page"
                  >Konta</a
                >
                <a
                  routerLink="/training-groups"
                  routerLinkActive="active"
                  ariaCurrentWhenActive="page"
                  >Grupy treningowe</a
                >
                <a
                  routerLink="/competition-events"
                  routerLinkActive="active"
                  ariaCurrentWhenActive="page"
                  >Konkurencje PZLA</a
                >
                <a
                  routerLink="/database-backups"
                  routerLinkActive="active"
                  ariaCurrentWhenActive="page"
                  >Kopie zapasowe</a
                >
              </div>
            </div>
          }
          @if (hasRole(account, 'ATHLETE') && account.athleteId !== null) {
            <a
              [routerLink]="['/athletes', account.athleteId]"
              [class.active]="section() === 'profile'"
              [attr.aria-current]="section() === 'profile' ? 'page' : null"
              >Mój profil</a
            >
            @if (!isStaff(account)) {
              <a
                routerLink="/trainings"
                [class.active]="section() === 'trainings'"
                [attr.aria-current]="section() === 'trainings' ? 'page' : null"
                >Moje treningi</a
              >
            }
          }
        </nav>
      }
      @if (user(); as account) {
        <!-- Only keeps the click from closing the menu. -->
        <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events, @angular-eslint/template/interactive-supports-focus -->
        <div class="account-menu" (click)="$event.stopPropagation()">
          <button
            #accountButton
            class="username"
            type="button"
            [attr.aria-controls]="menuOpen() ? 'user-menu' : null"
            [attr.aria-expanded]="menuOpen()"
            (click)="toggleMenu()"
          >
            <span class="username__name">{{ displayName(account) }}</span>
            <span aria-hidden="true">▾</span>
          </button>
          @if (menuOpen()) {
            <div id="user-menu" class="user-menu" aria-label="Menu użytkownika">
              <a routerLink="/sessions" routerLinkActive="active" (click)="menuOpen.set(false)"
                >Zalogowane urządzenia</a
              >
              <button type="button" (click)="openPasswordChange()">Zmiana hasła</button>
              <button type="button" (click)="logout()">Wyloguj</button>
            </div>
          }
        </div>
      } @else if (section() !== 'login') {
        <a class="login-link" routerLink="/login">Zaloguj</a>
      }
    </header>
    @if (passwordChangeOpen()) {
      <app-change-password-modal
        (cancelled)="passwordChangeOpen.set(false)"
        (changed)="onPasswordChanged()"
      />
    }
    @if (logoutError(); as message) {
      <div class="success-toast error-toast" role="alert">
        <span>{{ message }}</span>
        <button type="button" aria-label="Zamknij powiadomienie" (click)="logoutError.set(null)">
          ×
        </button>
      </div>
    }
    @if (successMessage(); as message) {
      <div class="success-toast" role="status" aria-live="polite">
        <span>{{ message }}</span>
        <button type="button" aria-label="Zamknij powiadomienie" (click)="dismissSuccessMessage()">
          ×
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .app-header {
      align-items: center;
      background: #202630;
      color: #f7f8fa;
      display: flex;
      gap: 2rem;
      min-height: 5.6rem;
      padding: 0 clamp(1rem, 3vw, 2.5rem);
      position: relative;
    }
    .brand {
      align-items: center;
      color: inherit;
      display: flex;
      flex: 0 0 auto;
      text-decoration: none;
      white-space: nowrap;
    }
    .brand img {
      display: block;
      height: auto;
      width: clamp(9rem, 16vw, 14rem);
    }
    .navigation-toggle {
      display: none;
    }
    nav {
      align-items: stretch;
      display: flex;
      flex: 1;
      gap: clamp(0.5rem, 2vw, 2rem);
      height: 5.6rem;
    }
    nav a {
      align-items: center;
      border-bottom: 4px solid transparent;
      color: #d3d8e0;
      display: flex;
      font-weight: 550;
      padding: 0 0.35rem;
      text-decoration: none;
      white-space: nowrap;
    }
    nav a.active {
      border-bottom-color: var(--brand-on-dark);
      color: #fff;
    }
    .management-menu {
      position: relative;
    }
    .management-toggle {
      align-items: center;
      background: transparent;
      border: 0;
      border-bottom: 4px solid transparent;
      color: #d3d8e0;
      cursor: pointer;
      display: flex;
      font: inherit;
      font-weight: 550;
      gap: 0.35rem;
      height: 100%;
      padding: 0 0.35rem;
      white-space: nowrap;
    }
    .management-menu.active .management-toggle {
      border-bottom-color: var(--brand-on-dark);
      color: #fff;
    }
    .management-toggle:focus-visible {
      outline: 2px solid var(--brand-on-dark);
      outline-offset: -2px;
    }
    .management-links {
      background: #fff;
      border: 1px solid #dce1ea;
      border-radius: 0.55rem;
      box-shadow: 0 0.7rem 2rem rgb(15 23 42 / 20%);
      min-width: 12rem;
      padding: 0.35rem;
      position: absolute;
      top: 100%;
      right: 0;
      z-index: 20;
    }
    .management-links[hidden] {
      display: none;
    }
    nav .management-links a {
      border: 0;
      border-radius: 0.35rem;
      color: #172033;
      display: block;
      padding: 0.65rem 0.75rem;
      text-decoration: none;
    }
    nav .management-links a:hover,
    nav .management-links a:focus-visible,
    nav .management-links a.active {
      background: #f2f4f8;
      color: #172033;
    }
    .account-menu {
      position: relative;
    }
    .username {
      align-items: center;
      background: #35404e;
      border: 1px solid #596575;
      border-radius: 0.45rem;
      color: #fff;
      cursor: pointer;
      display: flex;
      font: inherit;
      font-size: 0.9rem;
      gap: 0.4rem;
      max-width: 14rem;
      padding: 0.55rem 0.75rem;
    }
    .username__name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .username:hover {
      background: #414e5e;
    }
    .username:focus-visible {
      outline: 2px solid var(--brand-on-dark);
      outline-offset: 2px;
    }
    .user-menu {
      background: #fff;
      border: 1px solid #dce1ea;
      border-radius: 0.55rem;
      box-shadow: 0 0.7rem 2rem rgb(15 23 42 / 20%);
      display: grid;
      min-width: 11rem;
      white-space: nowrap;
      padding: 0.35rem;
      position: absolute;
      right: 0;
      top: calc(100% + 0.4rem);
      z-index: 20;
    }
    .user-menu button,
    .user-menu a {
      background: transparent;
      border: 0;
      border-radius: 0.35rem;
      color: #172033;
      cursor: pointer;
      display: block;
      font: inherit;
      padding: 0.65rem 0.75rem;
      text-align: left;
      text-decoration: none;
    }
    .user-menu button:hover,
    .user-menu button:focus-visible,
    .user-menu a:hover,
    .user-menu a:focus-visible,
    .user-menu a.active {
      background: #f2f4f8;
    }
    .logout,
    .login-link {
      background: transparent;
      border: 1px solid #66707c;
      border-radius: 0.45rem;
      color: #fff;
      cursor: pointer;
      font: inherit;
      padding: 0.5rem 0.7rem;
      text-decoration: none;
    }
    .login-link {
      margin-left: auto;
    }
    .success-toast {
      align-items: center;
      background: #edf8f0;
      border: 1px solid #b8dfc3;
      border-radius: 0.55rem;
      box-shadow: 0 0.7rem 2rem rgb(15 23 42 / 16%);
      color: #236b3a;
      display: flex;
      gap: 1rem;
      justify-content: space-between;
      padding: 0.8rem 1rem;
      position: fixed;
      right: 1rem;
      top: 1rem;
      z-index: 50;
    }
    .error-toast {
      background: #fef2f2;
      border-color: #fecaca;
      color: #991b1b;
    }
    .success-toast button {
      background: transparent;
      border: 0;
      color: inherit;
      cursor: pointer;
      font: inherit;
      font-size: 1.25rem;
      line-height: 1;
    }
    @media (max-width: 1000px) {
      .app-header {
        gap: 0.5rem;
        min-height: 4.5rem;
      }
      .brand {
        flex: 1 1 auto;
        margin-right: auto;
        min-width: 0;
      }
      .brand img {
        max-width: 100%;
      }
      .navigation-toggle,
      .username {
        box-sizing: border-box;
        height: 2.75rem;
      }
      .navigation-toggle {
        background: #35404e;
        border: 1px solid #596575;
        border-radius: 0.45rem;
        color: #fff;
        cursor: pointer;
        display: block;
        font: inherit;
        min-height: 2.75rem;
        padding: 0.5rem 0.75rem;
      }
      .navigation-toggle:focus-visible {
        outline: 2px solid var(--brand-on-dark);
        outline-offset: 2px;
      }
      nav {
        align-items: stretch;
        background: #202630;
        box-shadow: 0 0.7rem 2rem rgb(15 23 42 / 20%);
        display: none;
        flex: none;
        flex-direction: column;
        gap: 0;
        height: auto;
        left: 0;
        padding: 0.35rem 1rem 0.75rem;
        position: absolute;
        right: 0;
        top: 100%;
        z-index: 20;
      }
      nav.navigation-open {
        display: flex;
      }
      nav a {
        border-bottom: 0;
        border-left: 4px solid transparent;
        min-height: 2.75rem;
        padding: 0.5rem 0.75rem;
        white-space: normal;
      }
      nav a.active {
        border-left-color: var(--brand-on-dark);
        background: #35404e;
      }
      .management-toggle {
        border: 0;
        border-left: 4px solid transparent;
        min-height: 2.75rem;
        padding: 0.5rem 0.75rem;
        width: 100%;
      }
      .management-menu.active .management-toggle {
        background: #35404e;
        border-left-color: var(--brand-on-dark);
      }
      .management-links {
        box-shadow: none;
        margin: 0.2rem 0.75rem 0.4rem;
        position: static;
      }
      .account-menu {
        flex: 0 1 auto;
        max-width: 35vw;
        min-width: 0;
      }
      .username {
        max-width: 100%;
      }
    }
  `,
})
export class HeaderComponent implements OnDestroy {
  @ViewChild('navigationButton') private navigationButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('managementButton') private managementButton?: ElementRef<HTMLButtonElement>;
  @ViewChild('accountButton') private accountButton?: ElementRef<HTMLButtonElement>;
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly element = inject(ElementRef<HTMLElement>);
  readonly user = this.auth.currentUser;
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** The menu item of the current page; some items cover several addresses. */
  readonly section = computed(() => {
    const path = this.url().split(/[?#]/, 1)[0];
    if (path === `/athletes/${this.user()?.athleteId}`) return 'profile';
    const first = path.split('/')[1];
    switch (first) {
      case 'results':
      case 'testing-sessions':
      case 'tests':
        return 'tests';
      case 'training-imports':
        return 'trainings';
      default:
        return first;
    }
  });
  readonly hasRole = hasRole;
  readonly isStaff = isStaff;
  readonly displayName = displayName;
  readonly homeLink = computed(() => {
    const user = this.user();
    return user ? homeUrl(user) : '/dashboard';
  });
  readonly menuOpen = signal(false);
  readonly navigationOpen = signal(false);
  readonly managementOpen = signal(false);
  readonly passwordChangeOpen = signal(false);
  readonly successMessage = signal<string | null>(null);
  readonly logoutError = signal<string | null>(null);
  private successTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      if (!hasRole(this.user(), 'ADMIN')) this.managementOpen.set(false);
      if (!this.user()) this.navigationOpen.set(false);
    });
  }

  @HostListener('document:click', ['$event'])
  closeMenuOnOutsideClick(event: MouseEvent): void {
    if (
      !this.element.nativeElement.querySelector('.account-menu')?.contains(event.target as Node)
    ) {
      this.menuOpen.set(false);
    }
    if (
      !this.element.nativeElement.querySelector('.management-menu')?.contains(event.target as Node)
    ) {
      this.managementOpen.set(false);
    }
    if (
      !this.element.nativeElement.querySelector('nav')?.contains(event.target as Node) &&
      !this.navigationButton?.nativeElement.contains(event.target as Node)
    ) {
      this.navigationOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  closeMenuOnEscape(): void {
    if (this.managementOpen()) {
      this.managementOpen.set(false);
      this.managementButton?.nativeElement.focus();
    } else if (this.navigationOpen()) {
      this.navigationOpen.set(false);
      this.navigationButton?.nativeElement.focus();
    } else if (this.menuOpen()) {
      this.menuOpen.set(false);
      this.accountButton?.nativeElement.focus();
    }
  }

  ngOnDestroy(): void {
    if (this.successTimeout !== null) {
      clearTimeout(this.successTimeout);
    }
  }

  toggleMenu(): void {
    this.navigationOpen.set(false);
    this.managementOpen.set(false);
    this.menuOpen.update((open) => !open);
  }

  toggleNavigation(): void {
    this.menuOpen.set(false);
    this.managementOpen.set(false);
    this.navigationOpen.update((open) => !open);
  }

  toggleManagement(): void {
    this.menuOpen.set(false);
    this.managementOpen.update((open) => !open);
  }

  onNavigationClick(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest('a')) {
      this.navigationOpen.set(false);
      this.managementOpen.set(false);
    }
  }

  openPasswordChange(): void {
    this.menuOpen.set(false);
    this.passwordChangeOpen.set(true);
  }

  onPasswordChanged(): void {
    this.passwordChangeOpen.set(false);
    this.auth.clearSession();
    this.successMessage.set('Hasło zostało zmienione.');
    if (this.successTimeout !== null) {
      clearTimeout(this.successTimeout);
    }
    this.successTimeout = setTimeout(() => this.dismissSuccessMessage(), 6000);
    void this.router.navigate(['/login']);
  }

  dismissSuccessMessage(): void {
    this.successMessage.set(null);
    if (this.successTimeout !== null) {
      clearTimeout(this.successTimeout);
      this.successTimeout = null;
    }
  }

  logout(): void {
    this.menuOpen.set(false);
    this.logoutError.set(null);
    this.auth
      .logout()
      .pipe(
        take(1),
        catchError((error: unknown) => {
          // An expired session is handled by the interceptor.
          if (!(error instanceof HttpErrorResponse) || error.status !== 401) {
            this.logoutError.set(
              'Nie udało się wylogować. Nadal jesteś zalogowany. Spróbuj ponownie.',
            );
          }
          return EMPTY;
        }),
      )
      .subscribe(() => void this.router.navigate(['/login']));
  }
}
