import { TestResponse } from '../tests/test.model';

export type TestingProtocol = 'CMJ' | 'DJ' | 'POGO';
export type ParticipantStatus = 'PENDING' | 'SKIPPED' | 'FINISHED';
export interface TestingAttempt {
  id: string;
  sequenceNumber: number;
  deviceId: string;
  deviceResultId: string | null;
  rawJson: string | null;
  measurementStatus: string | null;
  decision: 'ACCEPT' | 'DISCARD' | null;
  createdAt: string;
  receivedAt: string | null;
  decidedAt: string | null;
  acceptable: boolean;
  abandoned: boolean;
  acknowledged: boolean;
}
export interface TestingParticipant {
  id: number;
  athleteId: number | null;
  athleteName: string;
  sequenceNumber: number;
  status: ParticipantStatus;
  finalValue: number | null;
  resultId: number | null;
  resultOmittedReason?: 'NOT_TRAINED' | 'INACTIVE' | null;
  attempts: TestingAttempt[];
}
export interface SessionGroup {
  id: number;
  name: string;
}
/** A session on a list, without participants and attempts. */
export interface TestingSessionSummary {
  id: number;
  ownerName: string;
  protocol: TestingProtocol;
  testId: number;
  testName: string;
  date: string;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED';
  groups: SessionGroup[];
  participantCount: number;
  canManage: boolean;
  canDelete: boolean;
}
export type TestingSessionSort = 'TEST' | 'DATE' | 'PARTICIPANTS';
/** Filters and order of the sessions list; empty filters are not applied. */
export interface TestingSessionFilters {
  query: string;
  status: '' | TestingSessionSummary['status'];
  fromDate: string;
  toDate: string;
  sort: TestingSessionSort;
  ascending: boolean;
}
export interface TestingSession {
  id: number;
  ownerId: number;
  ownerName: string;
  protocol: TestingProtocol;
  testId: number;
  date: string;
  resultType: 'TRAINING' | 'COMPETITION';
  attemptTarget: number;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED';
  groups: SessionGroup[];
  participants: TestingParticipant[];
  canManage: boolean;
  canDelete: boolean;
}
export interface CreateTestingSession {
  protocol: TestingProtocol;
  testId: number;
  date: string;
  resultType: 'TRAINING' | 'COMPETITION';
  attemptTarget: number;
  athleteIds: number[];
  guestNames?: string[];
  groupIds: number[];
}

export function sessionTestName(
  session: Pick<TestingSession, 'testId' | 'protocol'>,
  tests: TestResponse[],
): string {
  return tests.find((test) => test.id === session.testId)?.name ?? session.protocol;
}

export function sessionGroupNames(session: Pick<TestingSession, 'groups'>): string {
  return session.groups.map((group) => group.name).join(', ');
}

export function sessionStatusLabel(status: TestingSession['status']): string {
  return status === 'DRAFT' ? 'Przygotowanie' : status === 'ACTIVE' ? 'Aktywna' : 'Zakończona';
}

export function participantStatusLabel(status: ParticipantStatus): string {
  return status === 'PENDING' ? 'Oczekuje' : status === 'FINISHED' ? 'Zakończono' : 'Pominięto';
}
