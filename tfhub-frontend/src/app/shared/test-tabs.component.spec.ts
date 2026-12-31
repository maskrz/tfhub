import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthenticatedUser, UserRole } from '../core/auth/auth.model';
import { AuthService } from '../core/auth/auth.service';
import { TestTabsComponent } from './test-tabs.component';

describe('TestTabsComponent', () => {
  it.each([
    [['COACH'], ['Wyniki', 'Sesje z matą']],
    [['ADMIN'], ['Wyniki', 'Sesje z matą', 'Definicje']],
  ] satisfies [UserRole[], string[]][])('shows %s the tabs they may open', (roles, labels) => {
    const currentUser = signal<Pick<AuthenticatedUser, 'roles'>>({ roles });
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { currentUser } }],
    });
    const fixture = TestBed.createComponent(TestTabsComponent);
    fixture.detectChanges();
    const links = [...fixture.nativeElement.querySelectorAll('a')] as HTMLElement[];
    expect(links.map((link) => link.textContent)).toEqual(labels);
  });
});
