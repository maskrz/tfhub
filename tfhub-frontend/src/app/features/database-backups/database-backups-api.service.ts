import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';

export interface DatabaseBackupStatus {
  status: 'NEVER' | 'RUNNING' | 'SUCCESS' | 'FAILED';
  lastSuccessfulAt: string | null;
  fileSize: number | null;
  lastError: string | null;
  storedCount: number;
}

@Injectable({ providedIn: 'root' })
export class DatabaseBackupsApiService {
  private readonly http = inject(HttpClient);

  status() {
    return this.http.get<DatabaseBackupStatus>('/api/admin/database-backups');
  }

  start() {
    return this.http.post<void>('/api/admin/database-backups', {});
  }
}
