import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Page } from '../../shared/paged-list';
import {
  CreateTestingSession,
  ParticipantStatus,
  TestingSession,
  TestingSessionFilters,
  TestingSessionSummary,
} from './testing-session.model';

@Injectable({ providedIn: 'root' })
export class TestingSessionsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/testing-sessions';
  list(filters: TestingSessionFilters, offset: number, limit: number) {
    let params = new HttpParams()
      .set('offset', offset)
      .set('limit', limit)
      .set('sort', filters.sort)
      .set('ascending', filters.ascending);
    for (const name of ['query', 'status', 'fromDate', 'toDate'] as const) {
      if (filters[name]) params = params.set(name, filters[name]);
    }
    return this.http.get<Page<TestingSessionSummary>>(this.base, { params });
  }
  /** Active sessions that the user can continue. */
  running() {
    return this.http.get<TestingSessionSummary[]>(`${this.base}/running`);
  }
  get(id: number) {
    return this.http.get<TestingSession>(`${this.base}/${id}`);
  }
  delete(id: number) {
    return this.http.delete<void>(`${this.base}/${id}`);
  }
  create(request: CreateTestingSession) {
    return this.http.post<TestingSession>(this.base, request);
  }
  start(id: number) {
    return this.http.post<TestingSession>(`${this.base}/${id}/start`, {});
  }
  date(id: number, date: string) {
    return this.http.patch<TestingSession>(`${this.base}/${id}/date`, { date });
  }
  owner(id: number, userId: number) {
    return this.http.put<TestingSession>(`${this.base}/${id}/owner`, { userId });
  }
  add(id: number, athleteId: number) {
    return this.http.post<TestingSession>(`${this.base}/${id}/participants`, { athleteId });
  }
  addGuest(id: number, guestName: string) {
    return this.http.post<TestingSession>(`${this.base}/${id}/participants`, { guestName });
  }
  reorder(id: number, participationIds: number[]) {
    return this.http.put<TestingSession>(`${this.base}/${id}/participants/order`, {
      participationIds,
    });
  }
  remove(id: number, participantId: number) {
    return this.http.delete<TestingSession>(`${this.base}/${id}/participants/${participantId}`);
  }
  participant(id: number, participantId: number, status: ParticipantStatus) {
    return this.http.patch<TestingSession>(`${this.base}/${id}/participants/${participantId}`, {
      status,
    });
  }
  capture(id: number, participantId: number, attemptId: string, deviceId: string) {
    return this.http.post<TestingSession>(
      `${this.base}/${id}/participants/${participantId}/attempts`,
      { attemptId, deviceId },
    );
  }
  measurement(id: number, attemptId: string, rawJson: string) {
    return this.http.put<TestingSession>(`${this.base}/${id}/attempts/${attemptId}/measurement`, {
      rawJson,
    });
  }
  decision(id: number, attemptId: string, decision: 'ACCEPT' | 'DISCARD') {
    return this.http.post<TestingSession>(`${this.base}/${id}/attempts/${attemptId}/decision`, {
      decision,
    });
  }
  acknowledge(id: number, attemptId: string) {
    return this.http.post<TestingSession>(
      `${this.base}/${id}/attempts/${attemptId}/acknowledge`,
      {},
    );
  }
  abandon(id: number, attemptId: string) {
    return this.http.post<TestingSession>(`${this.base}/${id}/attempts/${attemptId}/abandon`, {});
  }
  end(id: number) {
    return this.http.post<TestingSession>(`${this.base}/${id}/end`, {});
  }
}
