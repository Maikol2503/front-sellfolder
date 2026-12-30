import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, from, switchMap } from 'rxjs';

import { environment } from '../../../environments/environment';
import { compressImageForAi, compressImageForUpload } from '../utils/image-compressor';
import {
  AIGenerateFolderResponse,
  AiPromptTemplateListResponse,
  CreateFolderRequest,
  CreateProductRequest,
  Folder,
  ProductDetail,
  ProductStatus,
  ProductSummary,
  UpdateFolderRequest,
  UpdateProductRequest,
} from '../models/catalog.model';
import { PaginatedResponse } from '../models/pagination.model';
import { ToastService } from './toast.service';

export interface ListProductsQuery {
  q?: string;
  status?: ProductStatus | null;
  has_available_folders?: boolean | null;
  taken_by_user_id?: string | null;
  is_published?: boolean | null;
  only_trashed?: boolean;
  limit?: number;
  offset?: number;
  cursor?: string | null;
}

export interface IngestingPhotoDraft {
  originalName: string;
  compressedPromise: Promise<File>;
}

@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly productsApi = `${environment.apiUrl}/products`;
  private readonly foldersApi = `${environment.apiUrl}/folders`;

  readonly creatingQuickProduct = signal(false);
  private readonly pendingFilesByProduct = new Map<string, File[]>();
  private readonly virtualDrafts = new Map<string, IngestingPhotoDraft[]>();

  startVirtualProductFromFiles(rawFiles: File[]): void {
    const images = rawFiles.filter((f) =>
      ['image/jpeg', 'image/png', 'image/webp'].includes(f.type)
    );
    if (!images.length) {
      this.toast.error('Selecciona al menos una foto JPG, PNG o WEBP.');
      return;
    }

    // Comprime inmediatamente en cuanto el usuario sube/selecciona las fotos en el front,
    // sin esperar al momento de guardar en el servidor.
    const entries: IngestingPhotoDraft[] = images.map((file) => ({
      originalName: file.name,
      compressedPromise: compressImageForUpload(file),
    }));

    const draftId = `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.virtualDrafts.set(draftId, entries);
    void this.router.navigate(['/products', draftId]);
  }

  consumeVirtualDraft(draftId: string): IngestingPhotoDraft[] | null {
    const entries = this.virtualDrafts.get(draftId) || null;
    this.virtualDrafts.delete(draftId);
    return entries;
  }

  takePendingUploadFiles(productId: string): File[] {
    const files = this.pendingFilesByProduct.get(productId) || [];
    this.pendingFilesByProduct.delete(productId);
    return files;
  }

  listProducts(query: ListProductsQuery = {}): Observable<PaginatedResponse<ProductSummary>> {
    let params = new HttpParams()
      .set('limit', query.limit ?? 24)
      .set('offset', query.cursor ? 0 : (query.offset ?? 0));

    if (query.cursor) {
      params = params.set('cursor', query.cursor);
    }

    if (query.q?.trim()) {
      params = params.set('q', query.q.trim());
    }
    if (query.status) {
      params = params.set('status', query.status);
    }
    if (query.has_available_folders !== undefined && query.has_available_folders !== null) {
      params = params.set('has_available_folders', query.has_available_folders);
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

    return this.http.get<PaginatedResponse<ProductSummary>>(this.productsApi, { params });
  }

  getProduct(
    productId: string,
    foldersLimit = 20,
    foldersOffset = 0,
    includeTrashedFolders = false
  ): Observable<ProductDetail> {
    const params = new HttpParams()
      .set('folders_limit', foldersLimit)
      .set('folders_offset', foldersOffset)
      .set('include_trashed_folders', includeTrashedFolders);
    return this.http.get<ProductDetail>(`${this.productsApi}/${productId}`, { params });
  }

  createProduct(payload: CreateProductRequest): Observable<ProductDetail> {
    return this.http.post<ProductDetail>(this.productsApi, payload);
  }

  updateProduct(productId: string, payload: UpdateProductRequest): Observable<ProductDetail> {
    return this.http.patch<ProductDetail>(`${this.productsApi}/${productId}`, payload);
  }

  updateProductStatus(productId: string, status: ProductStatus): Observable<ProductDetail> {
    return this.http.post<ProductDetail>(`${this.productsApi}/${productId}/status`, { status });
  }

  trashProduct(productId: string): Observable<void> {
    return this.http.delete<void>(`${this.productsApi}/${productId}`);
  }

  restoreProduct(productId: string): Observable<ProductDetail> {
    return this.http.post<ProductDetail>(`${this.productsApi}/${productId}/restore`, {});
  }

  permanentDeleteProduct(productId: string): Observable<void> {
    return this.http.delete<void>(`${this.productsApi}/${productId}/permanent`);
  }

  listFolders(
    productId: string,
    options: {
      is_taken?: boolean | null;
      only_trashed?: boolean;
      limit?: number;
      offset?: number;
    } = {}
  ): Observable<PaginatedResponse<Folder>> {
    let params = new HttpParams()
      .set('limit', options.limit ?? 20)
      .set('offset', options.offset ?? 0);

    if (options.is_taken !== undefined && options.is_taken !== null) {
      params = params.set('is_taken', options.is_taken);
    }
    if (options.only_trashed) {
      params = params.set('only_trashed', true);
    }

    return this.http.get<PaginatedResponse<Folder>>(
      `${this.productsApi}/${productId}/folders`,
      { params }
    );
  }

  createFolder(productId: string, payload: CreateFolderRequest): Observable<Folder> {
    return this.http.post<Folder>(`${this.productsApi}/${productId}/folders`, payload);
  }

  updateFolder(folderId: string, payload: UpdateFolderRequest): Observable<Folder> {
    return this.http.patch<Folder>(`${this.foldersApi}/${folderId}`, payload);
  }

  takeFolder(folderId: string, note?: string | null): Observable<Folder> {
    return this.http.post<Folder>(`${this.foldersApi}/${folderId}/take`, {
      note: note?.trim() || null,
    });
  }

  releaseFolder(folderId: string): Observable<Folder> {
    return this.http.post<Folder>(`${this.foldersApi}/${folderId}/release`, {});
  }

  setFolderPublished(folderId: string, isPublished: boolean): Observable<Folder> {
    return this.http.post<Folder>(`${this.foldersApi}/${folderId}/publish`, {
      is_published: isPublished,
    });
  }

  trashFolder(folderId: string): Observable<void> {
    return this.http.delete<void>(`${this.foldersApi}/${folderId}`);
  }

  restoreFolder(folderId: string): Observable<Folder> {
    return this.http.post<Folder>(`${this.foldersApi}/${folderId}/restore`, {});
  }

  permanentDeleteFolder(folderId: string): Observable<void> {
    return this.http.delete<void>(`${this.foldersApi}/${folderId}/permanent`);
  }

  private readonly aiTemplatesApi = `${environment.apiUrl}/ai-templates`;

  listAiPromptTemplates(onlyActive = true): Observable<AiPromptTemplateListResponse> {
    const params = new HttpParams().set('only_active', String(onlyActive));
    return this.http.get<AiPromptTemplateListResponse>(this.aiTemplatesApi, { params });
  }

  generateFolderDetailsWithAi(
    folderId: string,
    extraInstructions?: string,
    templateId?: string
  ): Observable<AIGenerateFolderResponse> {
    const body: { extra_instructions?: string; template_id?: string } = {};
    const cleaned = extraInstructions?.trim();
    if (cleaned) body.extra_instructions = cleaned;
    const cleanedTpl = templateId?.trim();
    if (cleanedTpl) body.template_id = cleanedTpl;
    return this.http.post<AIGenerateFolderResponse>(
      `${this.foldersApi}/${folderId}/generate-ai`,
      body
    );
  }

  generateAiPreviewFromFiles(
    files: File[],
    opts?: {
      brand?: string;
      size?: string;
      productId?: string;
      folderId?: string;
      extraInstructions?: string;
      templateId?: string;
    }
  ): Observable<AIGenerateFolderResponse> {
    const selected = files.slice(0, 6);
    return from(Promise.all(selected.map((file) => compressImageForAi(file)))).pipe(
      switchMap((preparedFiles) => {
        const form = new FormData();
        for (const file of preparedFiles) {
          form.append('files', file, file.name);
        }
        if (opts?.brand?.trim()) form.append('brand', opts.brand.trim());
        if (opts?.size?.trim()) form.append('size', opts.size.trim());
        if (opts?.productId && !opts.productId.startsWith('draft-')) {
          form.append('product_id', opts.productId);
        }
        if (opts?.folderId && !opts.folderId.startsWith('draft-')) {
          form.append('folder_id', opts.folderId);
        }
        if (opts?.extraInstructions?.trim()) {
          form.append('extra_instructions', opts.extraInstructions.trim());
        }
        if (opts?.templateId?.trim()) {
          form.append('template_id', opts.templateId.trim());
        }
        return this.http.post<AIGenerateFolderResponse>(
          `${this.foldersApi}/generate-ai-preview`,
          form
        );
      })
    );
  }
}
