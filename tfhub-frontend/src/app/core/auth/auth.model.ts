export type UserRole = 'ADMIN' | 'COACH' | 'ATHLETE';

export interface AuthenticatedUser {
  authenticated: true;
  userId: number;
  username: string;
  firstName: string | null;
  lastName: string | null;
  roles: UserRole[];
  athleteId: number | null;
}

type RoleHolder = Pick<AuthenticatedUser, 'roles'> | null | undefined;

export function hasRole(user: RoleHolder, role: UserRole): boolean {
  return user?.roles.includes(role) ?? false;
}

/** Administrators and trainers; staff may view sports data, only trainers may change it. */
export function isStaff(user: RoleHolder): boolean {
  return hasRole(user, 'ADMIN') || hasRole(user, 'COACH');
}

export function homeUrl(user: Pick<AuthenticatedUser, 'roles' | 'athleteId'>): string {
  if (isStaff(user)) return '/dashboard';
  return user.athleteId !== null ? `/athletes/${user.athleteId}` : '/sessions';
}

export function displayName(user: {
  username: string;
  firstName: string | null;
  lastName: string | null;
}): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username;
}

export function roleLabel(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return 'Administrator';
    case 'COACH':
      return 'Trener';
    case 'ATHLETE':
      return 'Zawodnik';
  }
}

export interface UserSession {
  id: string;
  createdAt: string;
  lastActivityAt: string;
  current: boolean;
}
