import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export interface TrainingGroup {
  id: number;
  name: string;
}

export interface ManagedTrainingGroup extends TrainingGroup {
  coachName: string | null;
}

export interface SaveTrainingGroupRequest {
  name: string;
  coachName: string | null;
}

@Injectable({ providedIn: 'root' })
export class TrainingGroupsApiService {
  private readonly http = inject(HttpClient);

  getAccessible(): Observable<TrainingGroup[]> {
    return this.http.get<TrainingGroup[]>('/api/training-groups/accessible');
  }

  getAll(): Observable<ManagedTrainingGroup[]> {
    return this.http.get<ManagedTrainingGroup[]>('/api/training-groups');
  }

  create(request: SaveTrainingGroupRequest): Observable<ManagedTrainingGroup> {
    return this.http.post<ManagedTrainingGroup>('/api/training-groups', request);
  }

  update(id: number, request: SaveTrainingGroupRequest): Observable<ManagedTrainingGroup> {
    return this.http.put<ManagedTrainingGroup>(`/api/training-groups/${id}`, request);
  }

  delete(id: number): Observable<void> {
    return this.http.delete<void>(`/api/training-groups/${id}`);
  }
}
