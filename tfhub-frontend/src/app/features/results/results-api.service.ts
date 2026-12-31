import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { TestResponse } from '../tests/test.model';
import {
  CreateMultipleResultsRequest,
  CreateMultipleResultsResponse,
  CreateResultRequest,
  ResultFilters,
  ResultPage,
  ResultResponse,
  UpdateResultRequest,
} from './result.model';

@Injectable({ providedIn: 'root' })
export class ResultsApiService {
  private readonly http = inject(HttpClient);

  /** `offset` and `limit` count groups of one date and test, not single results. */
  search(filters: ResultFilters, offset: number, limit: number): Observable<ResultPage> {
    let params = new HttpParams()
      .set('offset', offset)
      .set('limit', limit)
      .set('oldestFirst', filters.oldestFirst);
    for (const name of ['query', 'athleteId', 'testId', 'fromDate', 'toDate', 'type'] as const) {
      if (filters[name]) params = params.set(name, filters[name]);
    }
    for (const groupId of filters.groupIds) params = params.append('groupIds', groupId);
    return this.http.get<ResultPage>('/api/results', { params });
  }

  /** Tests that have visible results, also inactive ones. */
  getTestsWithResults(): Observable<TestResponse[]> {
    return this.http.get<TestResponse[]>('/api/results/tests');
  }

  createResult(request: CreateResultRequest): Observable<ResultResponse> {
    return this.http.post<ResultResponse>('/api/results', request);
  }

  updateResult(id: number, request: UpdateResultRequest): Observable<ResultResponse> {
    return this.http.put<ResultResponse>(`/api/results/${id}`, request);
  }

  createMultipleResults(
    request: CreateMultipleResultsRequest,
  ): Observable<CreateMultipleResultsResponse> {
    return this.http.post<CreateMultipleResultsResponse>('/api/results/batch', request);
  }

  deleteResult(id: number): Observable<void> {
    return this.http.delete<void>(`/api/results/${id}`);
  }
}
