import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { Page } from '../../shared/paged-list';
import {
  CreateTrainingRequest,
  CreateTrainingResponse,
  CompleteTrainingRequest,
  CreateFreeTextTrainingRequest,
  EditTrainingRequest,
  EditFreeTextTrainingRequest,
  TrainingDetails,
  DueTrainings,
  TrainingFilters,
  TrainingListItem,
  UpdateTrainingResponse,
  BulkTrainingCompletion,
  TrainingPrintResponse,
  TrainingJsonDocument,
  TrainingJsonImportMetadata,
  TrainingJsonImportResponse,
} from './training.model';

@Injectable({ providedIn: 'root' })
export class TrainingsApiService {
  private readonly http = inject(HttpClient);

  search(
    filters: TrainingFilters,
    offset: number,
    limit: number,
  ): Observable<Page<TrainingListItem>> {
    let params = new HttpParams()
      .set('offset', offset)
      .set('limit', limit)
      .set('sort', filters.sort)
      .set('ascending', filters.ascending);
    for (const name of ['query', 'status', 'trainingType', 'fromDate', 'toDate'] as const) {
      if (filters[name]) params = params.set(name, filters[name]);
    }
    for (const groupId of filters.groupIds) params = params.append('groupIds', groupId);
    return this.http.get<Page<TrainingListItem>>('/api/trainings/search', { params });
  }

  /** Planned trainings of the given day and the most recent overdue ones. */
  getDue(date: string, groupIds: number[] = []): Observable<DueTrainings> {
    let params = new HttpParams().set('date', date);
    for (const groupId of groupIds) params = params.append('groupIds', groupId);
    return this.http.get<DueTrainings>('/api/trainings/due', { params });
  }

  getCalendarMonth(month: string): Observable<TrainingListItem[]> {
    return this.http.get<TrainingListItem[]>('/api/trainings', {
      params: {
        includeCompleted: 'true',
        month,
        includeUndated: 'true',
      },
    });
  }

  create(request: CreateTrainingRequest): Observable<CreateTrainingResponse> {
    return this.http.post<CreateTrainingResponse>('/api/trainings', request);
  }

  createFreeText(request: CreateFreeTextTrainingRequest): Observable<CreateTrainingResponse> {
    return this.http.post<CreateTrainingResponse>('/api/trainings/free-text', request);
  }

  getById(id: number): Observable<TrainingDetails> {
    return this.http.get<TrainingDetails>(`/api/trainings/${id}`);
  }

  update(id: number, request: EditTrainingRequest): Observable<UpdateTrainingResponse> {
    return this.http.put<UpdateTrainingResponse>(`/api/trainings/${id}`, request);
  }

  updateFreeText(
    id: number,
    request: EditFreeTextTrainingRequest,
  ): Observable<UpdateTrainingResponse> {
    return this.http.put<UpdateTrainingResponse>(`/api/trainings/${id}/free-text`, request);
  }

  complete(id: number, request: CompleteTrainingRequest): Observable<UpdateTrainingResponse> {
    return this.http.patch<UpdateTrainingResponse>(`/api/trainings/${id}/participations`, request);
  }

  completeFreeText(id: number): Observable<UpdateTrainingResponse> {
    return this.http.patch<UpdateTrainingResponse>(`/api/trainings/${id}/complete`, {});
  }

  deleteTraining(id: number): Observable<void> {
    return this.http.delete<void>(`/api/trainings/${id}`);
  }

  bulkComplete(trainingIds: number[]): Observable<BulkTrainingCompletion> {
    return this.http.post<BulkTrainingCompletion>('/api/trainings/bulk-complete', { trainingIds });
  }

  printPreview(trainingIds: number[]): Observable<TrainingPrintResponse> {
    return this.http.post<TrainingPrintResponse>('/api/trainings/print-preview', { trainingIds });
  }

  exportJson(trainingIds: number[]): Observable<Blob> {
    return this.http.post('/api/trainings/export', { trainingIds }, { responseType: 'blob' });
  }

  validateJsonImport(file: File): Observable<TrainingJsonDocument> {
    const formData = new FormData();
    formData.append('file', file, file.name);
    return this.http.post<TrainingJsonDocument>('/api/trainings/import/validate', formData);
  }

  importJson(
    file: File,
    metadata: TrainingJsonImportMetadata,
  ): Observable<TrainingJsonImportResponse> {
    const formData = new FormData();
    formData.append('file', file, file.name);
    formData.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    return this.http.post<TrainingJsonImportResponse>('/api/trainings/import', formData);
  }
}
