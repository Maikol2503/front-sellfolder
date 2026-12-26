import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  DeleteWorkspaceResponse,
  ImageOptimizationTestResult,
  ImageOutputFormat,
  TenantSettings,
  UpdateTenantSettingsRequest,
} from '../models/settings.model';
import { AuthService } from './auth.service';

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly api = `${environment.apiUrl}/settings`;

  getSettings(): Observable<TenantSettings> {
    return this.http.get<TenantSettings>(this.api);
  }

  updateSettings(payload: UpdateTenantSettingsRequest): Observable<TenantSettings> {
    return this.http.patch<TenantSettings>(this.api, payload).pipe(
      tap((updated) => {
        const currentTenant = this.auth.activeTenant();
        if (currentTenant && updated.store_name && currentTenant.name !== updated.store_name) {
          this.auth.activeTenant.set({ ...currentTenant, name: updated.store_name });
        }
      })
    );
  }

  testImageOptimization(
    file: File,
    options: {
      enabled: boolean;
      max_dimension_px: number;
      quality: number;
      output_format: ImageOutputFormat;
    }
  ): Observable<ImageOptimizationTestResult> {
    const formData = new FormData();
    formData.append('file', file, file.name);
    formData.append('enabled', String(options.enabled));
    formData.append('max_dimension_px', String(options.max_dimension_px));
    formData.append('quality', String(options.quality));
    formData.append('output_format', options.output_format);

    return this.http.post<ImageOptimizationTestResult>(`${this.api}/test-image`, formData);
  }

  deleteWorkspace(): Observable<DeleteWorkspaceResponse> {
    return this.http.delete<DeleteWorkspaceResponse>(`${this.api}/workspace`);
  }
}
