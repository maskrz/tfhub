import { TestResponse } from '../tests/test.model';

export type TestingProtocol = 'CMJ' | 'DJ' | 'POGO';
export type ParticipantStatus = 'PENDING' | 'SKIPPED' | 'FINISHED';
export interface TestingAttempt {
  id: string; sequenceNumber: number; deviceId: string; deviceResultId: string | null;
  rawJson: string | null; measurementStatus: string | null; decision: 'ACCEPT' | 'DISCARD' | null;
  createdAt: string; receivedAt: string | null; decidedAt: string | null; acceptable: boolean; abandoned: boolean;
  acknowledged: boolean;
}
export interface TestingParticipant {
  id: number; athleteId: number | null; athleteName: string; sequenceNumber: number; status: ParticipantStatus;
  finalValue: number | null; resultId: number | null;
  resultOmittedReason?: 'NOT_TRAINED' | 'INACTIVE' | null; attempts: TestingAttempt[];
}
/** A session on a list, without participants and attempts. */
export interface TestingSessionSummary {
  id: number; ownerName: string; protocol: TestingProtocol; testId: number; date: string;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED'; participantCount: number; canManage: boolean;
}
export interface TestingSession {
  id: number; ownerId: number; ownerName: string; protocol: TestingProtocol; testId: number;
  date: string; resultType: 'TRAINING' | 'COMPETITION'; attemptTarget: number;
  status: 'DRAFT' | 'ACTIVE' | 'COMPLETED'; participants: TestingParticipant[];
  canManage: boolean;
}
export interface CreateTestingSession {
  protocol: TestingProtocol; testId: number; date: string; resultType: 'TRAINING' | 'COMPETITION';
  attemptTarget: number; athleteIds: number[]; guestNames?: string[];
}

export function sessionTestName(session: Pick<TestingSession, 'testId' | 'protocol'>, tests: TestResponse[]): string {
  return tests.find(test => test.id === session.testId)?.name ?? session.protocol;
}

export function sessionStatusLabel(status: TestingSession['status']): string {
  return status === 'DRAFT' ? 'Przygotowanie' : status === 'ACTIVE' ? 'Aktywna' : 'Zakończona';
}

export function participantStatusLabel(status: ParticipantStatus): string {
  return status === 'PENDING' ? 'Oczekuje' : status === 'FINISHED' ? 'Zakończono' : 'Pominięto';
}
