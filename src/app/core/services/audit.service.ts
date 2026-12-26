import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuditLog } from '../models/audit.model';
import { PaginatedResponse } from '../models/pagination.model';

export interface ListAuditQuery {
  action?: string;
  user_id?: string;
  limit?: number;
  offset?: number;
}

@Injectable({ providedIn: 'root' })
export class AuditService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiUrl}/audit`;

  listLogs(query: ListAuditQuery = {}): Observable<PaginatedResponse<AuditLog>> {
    let params = new HttpParams()
      .set('limit', query.limit ?? 50)
      .set('offset', query.offset ?? 0);

    if (query.action?.trim()) {
      params = params.set('action', query.action.trim());
    }
    if (query.user_id?.trim()) {
      params = params.set('user_id', query.user_id.trim());
    }

    return this.http.get<PaginatedResponse<AuditLog>>(this.api, { params });
  }
}
