import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

export interface TrainingGroup {
  id: number;
  name: string;
}

export interface GroupTrainer {
  id: number;
  username: string;
  firstName: string | null;
  lastName: string | null;
  active: boolean;
}

export interface ManagedTrainingGroup extends TrainingGroup {
  mainTrainerId: number;
  trainers: GroupTrainer[];
  /** Active athletes. */
  athleteCount: number;
  /** False while any athlete, training, import or testing session belongs to the group. */
  canDelete: boolean;
}

export interface SaveTrainingGroupRequest {
  name: string;
  trainerIds: number[];
  mainTrainerId: number;
}

@Injectable({ providedIn: 'root' })
export class TrainingGroupsApiService {
  private readonly http = inject(HttpClient);

  /** Groups the current user may view; administrators see all of them. */
  getAccessible(): Observable<TrainingGroup[]> {
    return this.http.get<TrainingGroup[]>('/api/training-groups/accessible');
  }

  /** Groups the current user trains and may therefore change training data for. */
  getAssigned(): Observable<TrainingGroup[]> {
    return this.http.get<TrainingGroup[]>('/api/training-groups/assigned');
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
