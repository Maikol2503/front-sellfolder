import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, finalize, firstValueFrom, map, of, shareReplay, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import { Photo } from '../models/catalog.model';
import { PaginatedResponse } from '../models/pagination.model';

const MAX_CACHED_BLOBS = 200;

@Injectable({ providedIn: 'root' })
export class PhotoService {
  private readonly http = inject(HttpClient);
  private readonly photosApi = `${environment.apiUrl}/photos`;
  private readonly foldersApi = `${environment.apiUrl}/folders`;
  private readonly productsApi = `${environment.apiUrl}/products`;

  // Caché LRU acotada de Blob URLs para fotos privadas de Cloudflare R2
  private readonly blobCache = new Map<string, string>();
  private readonly inFlight = new Map<string, Observable<string>>();

  getPhotoObjectUrl(photoId: string): Observable<string> {
    const cached = this.blobCache.get(photoId);
    if (cached) {
      // Refresca orden LRU
      this.blobCache.delete(photoId);
      this.blobCache.set(photoId, cached);
      return of(cached);
    }

    const existingReq = this.inFlight.get(photoId);
    if (existingReq) {
      return existingReq;
    }

    const req$ = this.http
      .get(`${this.photosApi}/${photoId}/file`, { responseType: 'blob' })
      .pipe(
        map((blob) => {
          const objectUrl = URL.createObjectURL(blob);
          this.storeInCache(photoId, objectUrl);
          return objectUrl;
        }),
        finalize(() => {
          this.inFlight.delete(photoId);
        }),
        shareReplay(1)
      );

    this.inFlight.set(photoId, req$);
    return req$;
  }

  private storeInCache(photoId: string, objectUrl: string): void {
    if (this.blobCache.size >= MAX_CACHED_BLOBS) {
      const oldestKey = this.blobCache.keys().next().value;
      if (oldestKey) {
        const oldUrl = this.blobCache.get(oldestKey);
        if (oldUrl) {
          setTimeout(() => URL.revokeObjectURL(oldUrl), 10000);
        }
        this.blobCache.delete(oldestKey);
      }
    }
    this.blobCache.set(photoId, objectUrl);
  }

  clearBlobCache(): void {
    for (const url of this.blobCache.values()) {
      URL.revokeObjectURL(url);
    }
    this.blobCache.clear();
  }

  uploadLoosePhotos(productId: string, files: File[]): Observable<Photo[]> {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file, file.name);
    }
    return this.http.post<Photo[]>(`${this.productsApi}/${productId}/photos`, formData);
  }

  movePhotos(
    productId: string,
    photoIds: string[],
    targetFolderId: string | null
  ): Observable<Photo[]> {
    return this.http.post<Photo[]>(`${this.photosApi}/move`, {
      product_id: productId,
      photo_ids: photoIds,
      target_folder_id: targetFolderId,
    });
  }

  downloadLooseZip(productId: string, fallbackName = 'fotos_producto.zip'): Observable<void> {
    return this.http
      .get(`${this.productsApi}/${productId}/download-zip`, {
        observe: 'response',
        responseType: 'blob',
      })
      .pipe(
        tap((res) => {
          const blob = res.body;
          if (!blob) return;
          const filename =
            this.extractFilename(res.headers.get('Content-Disposition')) || fallbackName;
          this.triggerBrowserDownload(blob, filename);
        }),
        map(() => void 0)
      );
  }

  uploadPhotos(folderId: string, files: File[]): Observable<Photo[]> {
    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file, file.name);
    }
    return this.http.post<Photo[]>(`${this.foldersApi}/${folderId}/photos`, formData);
  }

  reorderPhotos(folderId: string, photoIds: string[]): Observable<Photo[]> {
    return this.http.put<Photo[]>(`${this.foldersApi}/${folderId}/photos/reorder`, {
      photo_ids: photoIds,
    });
  }

  isMobileDevice(): boolean {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isMobileUa = /Android|iPhone|iPad|iPod/i.test(ua);
    const isTouchTablet = navigator.maxTouchPoints > 1 && typeof window !== 'undefined' && window.innerWidth <= 1024;
    return isMobileUa || isTouchTablet;
  }

  canShareMobileFiles(): boolean {
    if (!this.isMobileDevice()) return false;
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };
    if (typeof nav.share !== 'function' || typeof nav.canShare !== 'function') {
      return false;
    }
    try {
      const dummy = new File([new Uint8Array([1])], 'test.jpg', { type: 'image/jpeg' });
      return nav.canShare({ files: [dummy] });
    } catch {
      return false;
    }
  }

  async sharePhotosToDevice(
    photos: Photo[],
    prefix = 'producto'
  ): Promise<'shared' | 'cancelled' | 'unsupported'> {
    if (!photos.length || !this.canShareMobileFiles()) {
      return 'unsupported';
    }

    const safePrefix = prefix.replace(/[^\w\-]+/g, '_') || 'producto';
    const files: File[] = [];

    for (let i = 0; i < photos.length; i++) {
      const photo = photos[i];
      const blob = await firstValueFrom(
        this.http.get(`${this.photosApi}/${photo.id}/file`, { responseType: 'blob' })
      );
      const ext = this.extensionFromMime(photo.mime_type || blob.type);
      const num = String(i + 1).padStart(2, '0');
      const filename = `${num}_${safePrefix}.${ext}`;
      files.push(new File([blob], filename, { type: photo.mime_type || blob.type || 'image/jpeg' }));
    }

    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };
    if (!nav.canShare?.({ files })) {
      return 'unsupported';
    }

    try {
      await nav.share({ files });
      return 'shared';
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      throw err;
    }
  }

  async downloadPhotosIndividually(photos: Photo[], prefix = 'producto'): Promise<void> {
    if (!photos.length) return;

    const safePrefix = prefix.replace(/[^\w\-]+/g, '_') || 'producto';

    // Prepara todas las URLs en memoria (reutilizando la caché local si ya están cargadas en pantalla)
    const prepared: { objectUrl: string; filename: string }[] = new Array(photos.length);
    const CONCURRENCY = 4;
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < photos.length) {
        const index = cursor++;
        const photo = photos[index];
        const objectUrl = await firstValueFrom(this.getPhotoObjectUrl(photo.id));
        const ext = this.extensionFromMime(photo.mime_type || 'image/jpeg');
        const num = String(index + 1).padStart(2, '0');
        prepared[index] = {
          objectUrl,
          filename: `${num}_${safePrefix}.${ext}`,
        };
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, photos.length) }, () => worker())
    );

    // Dispara la descarga individual de cada foto en orden (01 Portada, 02, 03...)
    for (let i = 0; i < prepared.length; i++) {
      const item = prepared[i];
      this.triggerObjectUrlDownload(item.objectUrl, item.filename);
      if (i < prepared.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 140));
      }
    }
  }

  private triggerObjectUrlDownload(objectUrl: string, filename: string): void {
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }

  private extensionFromMime(mime: string): string {
    if (mime.includes('png')) return 'png';
    if (mime.includes('webp')) return 'webp';
    return 'jpg';
  }

  downloadSinglePhoto(photoId: string, fallbackName = 'foto_vinted.jpg'): Observable<void> {
    return this.http
      .get(`${this.photosApi}/${photoId}/file?download=true`, {
        observe: 'response',
        responseType: 'blob',
      })
      .pipe(
        tap((res) => {
          const blob = res.body;
          if (!blob) {
            return;
          }
          const filename = this.extractFilename(res.headers.get('Content-Disposition')) || fallbackName;
          this.triggerBrowserDownload(blob, filename);
        }),
        map(() => void 0)
      );
  }

  downloadFolderZip(folderId: string, fallbackName = 'carpeta_producto.zip', includeText = true): Observable<void> {
    const params = new HttpParams().set('include_text', includeText);
    return this.http
      .get(`${this.foldersApi}/${folderId}/download-zip`, {
        params,
        observe: 'response',
        responseType: 'blob',
      })
      .pipe(
        tap((res) => {
          const blob = res.body;
          if (!blob) {
            return;
          }
          const filename = this.extractFilename(res.headers.get('Content-Disposition')) || fallbackName;
          this.triggerBrowserDownload(blob, filename);
        }),
        map(() => void 0)
      );
  }

  listPhotos(options: {
    product_id?: string;
    folder_id?: string;
    only_trashed?: boolean;
    limit?: number;
    offset?: number;
  } = {}): Observable<PaginatedResponse<Photo>> {
    let params = new HttpParams()
      .set('limit', options.limit ?? 24)
      .set('offset', options.offset ?? 0);

    if (options.product_id) {
      params = params.set('product_id', options.product_id);
    }
    if (options.folder_id) {
      params = params.set('folder_id', options.folder_id);
    }
    if (options.only_trashed) {
      params = params.set('only_trashed', true);
    }
    return this.http.get<PaginatedResponse<Photo>>(this.photosApi, { params });
  }

  trashPhoto(photoId: string): Observable<void> {
    return this.http.delete<void>(`${this.photosApi}/${photoId}`);
  }

  restorePhoto(photoId: string): Observable<Photo> {
    return this.http.post<Photo>(`${this.photosApi}/${photoId}/restore`, {});
  }

  permanentDeletePhoto(photoId: string): Observable<void> {
    return this.http.delete<void>(`${this.photosApi}/${photoId}/permanent`).pipe(
      tap(() => this.evictFromBlobCache([photoId]))
    );
  }

  bulkRestorePhotos(photoIds: string[]): Observable<{ processed_count: number }> {
    return this.http.post<{ processed_count: number }>(`${this.photosApi}/bulk-restore`, {
      photo_ids: photoIds,
    });
  }

  bulkPermanentDeletePhotos(photoIds: string[]): Observable<{ processed_count: number }> {
    return this.http
      .post<{ processed_count: number }>(`${this.photosApi}/bulk-permanent-delete`, {
        photo_ids: photoIds,
      })
      .pipe(tap(() => this.evictFromBlobCache(photoIds)));
  }

  emptyTrash(): Observable<{ processed_count: number }> {
    return this.http
      .delete<{ processed_count: number }>(`${this.photosApi}/trash/empty`)
      .pipe(tap(() => this.clearBlobCache()));
  }

  private evictFromBlobCache(photoIds: string[]): void {
    for (const id of photoIds) {
      const url = this.blobCache.get(id);
      if (url) {
        URL.revokeObjectURL(url);
        this.blobCache.delete(id);
      }
    }
  }

  private extractFilename(disposition: string | null): string | null {
    if (!disposition) {
      return null;
    }
    const match = /filename="?([^";]+)"?/i.exec(disposition);
    return match?.[1] || null;
  }

  private triggerBrowserDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}
