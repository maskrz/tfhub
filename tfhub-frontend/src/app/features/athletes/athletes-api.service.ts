import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import {
  AthleteResponse,
  ChangeAthleteStatusRequest,
  CreateAthleteRequest,
  UpdateAthleteRequest,
} from './athlete.model';
import {
  AthleteProfileResult,
  AthleteResultHistoryFilters,
  AthleteTrainingHistory,
  AthleteTrainingHistoryFilters,
} from './athlete-profile.model';
import { TestResponse } from '../tests/test.model';

@Injectable({ providedIn: 'root' })
export class AthletesApiService {
  private readonly http = inject(HttpClient);

  getAll(): Observable<AthleteResponse[]> {
    return this.http.post<AthleteResponse[]>('/api/athletes/search', {});
  }

  /** Active athletes from the groups the current user trains. */
  getTrainable(): Observable<AthleteResponse[]> {
    return this.http
      .post<AthleteResponse[]>('/api/athletes/search', { active: true })
      .pipe(map((athletes) => athletes.filter((athlete) => athlete.canTrain)));
  }

  getById(id: number): Observable<AthleteResponse> {
    return this.http.get<AthleteResponse>(`/api/athletes/${id}`);
  }

  getTestsWithResults(id: number): Observable<TestResponse[]> {
    return this.http.get<TestResponse[]>(`/api/athletes/${id}/tests`);
  }

  getResultHistory(
    id: number,
    filters: AthleteResultHistoryFilters,
  ): Observable<AthleteProfileResult[]> {
    let params = new HttpParams();
    for (const testId of filters.testIds) {
      params = params.append('testIds', testId);
    }

    if (filters.fromDate) params = params.set('fromDate', filters.fromDate);
    if (filters.toDate) params = params.set('toDate', filters.toDate);
    return this.http.get<AthleteProfileResult[]>(`/api/athletes/${id}/results`, { params });
  }

  getTrainingHistory(
    id: number,
    filters: AthleteTrainingHistoryFilters,
  ): Observable<AthleteTrainingHistory[]> {
    let params = new HttpParams();
    if (filters.fromDate) params = params.set('fromDate', filters.fromDate);
    if (filters.toDate) params = params.set('toDate', filters.toDate);
    return this.http.get<AthleteTrainingHistory[]>(`/api/athletes/${id}/training-history`, {
      params,
    });
  }

  createAthlete(request: CreateAthleteRequest): Observable<AthleteResponse> {
    return this.http.post<AthleteResponse>('/api/athletes', request);
  }

  updateAthlete(id: number, request: UpdateAthleteRequest): Observable<AthleteResponse> {
    return this.http.put<AthleteResponse>(`/api/athletes/${id}`, request);
  }

  updatePzlaId(id: number, pzlaId: string | null): Observable<AthleteResponse> {
    return this.http.patch<AthleteResponse>(`/api/athletes/${id}/pzla-id`, { pzlaId });
  }

  changeStatus(id: number, request: ChangeAthleteStatusRequest): Observable<AthleteResponse> {
    return this.http.patch<AthleteResponse>(`/api/athletes/${id}/status`, request);
  }
}
