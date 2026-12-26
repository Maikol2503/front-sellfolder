import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  AIGenerateGroupResponse,
  CreateGarmentRequest,
  CreatePhotoGroupRequest,
  GarmentDetail,
  GarmentStatus,
  GarmentSummary,
  PhotoGroup,
  UpdateGarmentRequest,
  UpdatePhotoGroupRequest,
} from '../models/catalog.model';
import { PaginatedResponse } from '../models/pagination.model';
import { ToastService } from './toast.service';

export interface ListGarmentsQuery {
  q?: string;
  status?: GarmentStatus | null;
  has_available_groups?: boolean | null;
  taken_by_user_id?: string | null;
  is_published?: boolean | null;
  only_trashed?: boolean;
  limit?: number;
  offset?: number;
}

@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly garmentsApi = `${environment.apiUrl}/garments`;
  private readonly groupsApi = `${environment.apiUrl}/photo-groups`;

  readonly creatingQuickGarment = signal(false);
  private readonly pendingFilesByGarment = new Map<string, File[]>();
  private readonly virtualDrafts = new Map<string, File[]>();

  startVirtualGarmentFromFiles(rawFiles: File[]): void {
    const images = rawFiles.filter((f) =>
      ['image/jpeg', 'image/png', 'image/webp'].includes(f.type)
    );
    if (!images.length) {
      this.toast.error('Selecciona al menos una foto JPG, PNG o WEBP.');
      return;
    }

    const draftId = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.virtualDrafts.set(draftId, images);
    void this.router.navigate(['/garments', draftId]);
  }

  consumeVirtualDraft(draftId: string): File[] | null {
    const files = this.virtualDrafts.get(draftId) || null;
    this.virtualDrafts.delete(draftId);
    return files;
  }

  takePendingUploadFiles(garmentId: string): File[] {
    const files = this.pendingFilesByGarment.get(garmentId) || [];
    this.pendingFilesByGarment.delete(garmentId);
    return files;
  }

  listGarments(query: ListGarmentsQuery = {}): Observable<PaginatedResponse<GarmentSummary>> {
    let params = new HttpParams()
      .set('limit', query.limit ?? 24)
      .set('offset', query.offset ?? 0);

    if (query.q?.trim()) {
      params = params.set('q', query.q.trim());
    }
    if (query.status) {
      params = params.set('status', query.status);
    }
    if (query.has_available_groups !== undefined && query.has_available_groups !== null) {
      params = params.set('has_available_groups', query.has_available_groups);
    }
    if (query.taken_by_user_id?.trim()) {
      params = params.set('taken_by_user_id', query.taken_by_user_id.trim());
    }
    if (query.is_published !== undefined && query.is_published !== null) {
      params = params.set('is_published', query.is_published);
    }
    if (query.only_trashed) {
      params = params.set('only_trashed', true);
    }

    return this.http.get<PaginatedResponse<GarmentSummary>>(this.garmentsApi, { params });
  }

  getGarment(
    garmentId: string,
    groupsLimit = 20,
    groupsOffset = 0,
    includeTrashedGroups = false
  ): Observable<GarmentDetail> {
    const params = new HttpParams()
      .set('groups_limit', groupsLimit)
      .set('groups_offset', groupsOffset)
      .set('include_trashed_groups', includeTrashedGroups);
    return this.http.get<GarmentDetail>(`${this.garmentsApi}/${garmentId}`, { params });
  }

  createGarment(payload: CreateGarmentRequest): Observable<GarmentDetail> {
    return this.http.post<GarmentDetail>(this.garmentsApi, payload);
  }

  updateGarment(garmentId: string, payload: UpdateGarmentRequest): Observable<GarmentDetail> {
    return this.http.patch<GarmentDetail>(`${this.garmentsApi}/${garmentId}`, payload);
  }

  updateGarmentStatus(garmentId: string, status: GarmentStatus): Observable<GarmentDetail> {
    return this.http.post<GarmentDetail>(`${this.garmentsApi}/${garmentId}/status`, { status });
  }

  trashGarment(garmentId: string): Observable<void> {
    return this.http.delete<void>(`${this.garmentsApi}/${garmentId}`);
  }

  restoreGarment(garmentId: string): Observable<GarmentDetail> {
    return this.http.post<GarmentDetail>(`${this.garmentsApi}/${garmentId}/restore`, {});
  }

  permanentDeleteGarment(garmentId: string): Observable<void> {
    return this.http.delete<void>(`${this.garmentsApi}/${garmentId}/permanent`);
  }

  listPhotoGroups(
    garmentId: string,
    options: {
      is_taken?: boolean | null;
      only_trashed?: boolean;
      limit?: number;
      offset?: number;
    } = {}
  ): Observable<PaginatedResponse<PhotoGroup>> {
    let params = new HttpParams()
      .set('limit', options.limit ?? 20)
      .set('offset', options.offset ?? 0);

    if (options.is_taken !== undefined && options.is_taken !== null) {
      params = params.set('is_taken', options.is_taken);
    }
    if (options.only_trashed) {
      params = params.set('only_trashed', true);
    }

    return this.http.get<PaginatedResponse<PhotoGroup>>(
      `${this.garmentsApi}/${garmentId}/groups`,
      { params }
    );
  }

  createPhotoGroup(garmentId: string, payload: CreatePhotoGroupRequest): Observable<PhotoGroup> {
    return this.http.post<PhotoGroup>(`${this.garmentsApi}/${garmentId}/groups`, payload);
  }

  updatePhotoGroup(groupId: string, payload: UpdatePhotoGroupRequest): Observable<PhotoGroup> {
    return this.http.patch<PhotoGroup>(`${this.groupsApi}/${groupId}`, payload);
  }

  takePhotoGroup(groupId: string, note?: string | null): Observable<PhotoGroup> {
    return this.http.post<PhotoGroup>(`${this.groupsApi}/${groupId}/take`, {
      note: note?.trim() || null,
    });
  }

  releasePhotoGroup(groupId: string): Observable<PhotoGroup> {
    return this.http.post<PhotoGroup>(`${this.groupsApi}/${groupId}/release`, {});
  }

  setPhotoGroupPublished(groupId: string, isPublished: boolean): Observable<PhotoGroup> {
    return this.http.post<PhotoGroup>(`${this.groupsApi}/${groupId}/publish`, {
      is_published: isPublished,
    });
  }

  trashPhotoGroup(groupId: string): Observable<void> {
    return this.http.delete<void>(`${this.groupsApi}/${groupId}`);
  }

  restorePhotoGroup(groupId: string): Observable<PhotoGroup> {
    return this.http.post<PhotoGroup>(`${this.groupsApi}/${groupId}/restore`, {});
  }

  permanentDeletePhotoGroup(groupId: string): Observable<void> {
    return this.http.delete<void>(`${this.groupsApi}/${groupId}/permanent`);
  }

  /**
   * Genera título y descripción SEO en UNA SOLA CONSULTA a la IA (sin operadores retry).
   */
  generateGroupDetailsWithAi(groupId: string): Observable<AIGenerateGroupResponse> {
    return this.http.post<AIGenerateGroupResponse>(
      `${this.groupsApi}/${groupId}/generate-ai`,
      {}
    );
  }
}
