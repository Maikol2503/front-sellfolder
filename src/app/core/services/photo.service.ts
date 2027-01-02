import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import {
  Observable,
  Subscription,
  catchError,
  defer,
  finalize,
  firstValueFrom,
  from,
  map,
  of,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs';

import { environment } from '../../../environments/environment';
import { Photo } from '../models/catalog.model';
import { PaginatedResponse } from '../models/pagination.model';
import { DirectDeliveryService } from './direct-delivery.service';

export type PhotoVariant = 'thumb' | 'full';

interface PhotoSignedUrlResponse {
  photo_id: string;
  variant: PhotoVariant;
  delivery: 'presigned' | 'proxy';
  url: string | null;
  expires_in: number;
  expires_at: string;
  mime_type: string;
}

interface CachedMediaEntry {
  url: string;
  isBlob: boolean;
  expiresAtMs: number;
}

const MAX_CACHED_MEDIA = 260;
const PRESIGNED_RENEWAL_BUFFER_MS = 45_000;
const MAX_CONCURRENT_PROXY_FETCHES = 6;

@Injectable({ providedIn: 'root' })
export class PhotoService {
  private readonly http = inject(HttpClient);
  private readonly directDelivery = inject(DirectDeliveryService);
  private readonly photosApi = `${environment.apiUrl}/photos`;
  private readonly foldersApi = `${environment.apiUrl}/folders`;
  private readonly productsApi = `${environment.apiUrl}/products`;

  // Caché LRU acotada para Presigned URLs de Cloudflare R2 (con expiración) y Blob URLs locales
  private readonly mediaCache = new Map<string, CachedMediaEntry>();
  private readonly inFlight = new Map<string, Observable<string>>();

  // Evita que las primeras 24 tarjetas disparen 24 llamadas /url en paralelo mientras la sonda decide
  private discoveryPromise: Promise<void> | null = null;

  // Cola con límite de concurrencia y cancelación para no saturar Railway cuando R2 está bloqueado
  private activeProxyFetches = 0;
  private readonly proxyQueue: Array<() => void> = [];

  private cacheKey(photoId: string, variant: PhotoVariant): string {
    return `${photoId}:${variant}`;
  }

  getPhotoUrl(
    photoId: string,
    variant: PhotoVariant = 'thumb',
    forceRefresh = false
  ): Observable<string> {
    const key = this.cacheKey(photoId, variant);

    if (forceRefresh) {
      this.evictCacheKey(key);
    } else {
      const cached = this.mediaCache.get(key);
      if (cached) {
        if (Date.now() < cached.expiresAtMs) {
          this.mediaCache.delete(key);
          this.mediaCache.set(key, cached);
          return of(cached.url);
        }
        this.evictCacheKey(key);
      }
    }

    const existingReq = this.inFlight.get(key);
    if (existingReq) {
      return existingReq;
    }

    // Si ya se detectó bloqueo hacia R2, ir directo al proxy sin gastar una llamada /url
    if (this.directDelivery.isBroken) {
      const req$ = this.fetchProxyBlobUrl(photoId, variant, key).pipe(
        finalize(() => this.inFlight.delete(key)),
        shareReplay({ bufferSize: 1, refCount: true })
      );
      this.inFlight.set(key, req$);
      return req$;
    }

    // Si aún no sabemos si R2 responde en esta sesión, solo la 1ª foto lanza /url + sonda;
    // el resto de fotos en pantalla esperan la decisión y así ahorran todas las llamadas /url si hay bloqueo.
    if (this.directDelivery.needsProbe) {
      if (this.discoveryPromise) {
        const gatedReq$ = defer(() => from(this.discoveryPromise!)).pipe(
          switchMap(() => this.buildResolvedPhotoRequest(photoId, variant, key)),
          finalize(() => this.inFlight.delete(key)),
          shareReplay({ bufferSize: 1, refCount: true })
        );
        this.inFlight.set(key, gatedReq$);
        return gatedReq$;
      }

      const leaderReq$ = defer(() => from(this.runLeaderDiscovery(photoId, variant, key))).pipe(
        finalize(() => this.inFlight.delete(key)),
        shareReplay({ bufferSize: 1, refCount: true })
      );
      this.inFlight.set(key, leaderReq$);
      return leaderReq$;
    }

    const req$ = this.buildResolvedPhotoRequest(photoId, variant, key).pipe(
      finalize(() => {
        this.inFlight.delete(key);
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.inFlight.set(key, req$);
    return req$;
  }

  private runLeaderDiscovery(
    photoId: string,
    variant: PhotoVariant,
    key: string
  ): Promise<string> {
    let resolveGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      resolveGate = resolve;
    });
    this.discoveryPromise = gate;

    const params = new HttpParams().set('variant', variant);
    return firstValueFrom(
      this.http.get<PhotoSignedUrlResponse>(`${this.photosApi}/${photoId}/url`, { params })
    )
      .then(async (meta) => {
        if (meta.delivery === 'presigned' && meta.url) {
          const signedUrl = meta.url;
          const directOk = await firstValueFrom(this.directDelivery.ensureProbe(signedUrl));
          resolveGate();
          if (directOk) {
            const ttlMs = Math.max(30_000, meta.expires_in * 1000 - PRESIGNED_RENEWAL_BUFFER_MS);
            this.storeInCache(key, {
              url: signedUrl,
              isBlob: false,
              expiresAtMs: Date.now() + ttlMs,
            });
            return signedUrl;
          }
          this.purgeNonBlobEntries();
          return firstValueFrom(this.fetchProxyBlobUrl(photoId, variant, key));
        }
        resolveGate();
        return firstValueFrom(this.fetchProxyBlobUrl(photoId, variant, key));
      })
      .catch(() => {
        resolveGate();
        return firstValueFrom(this.fetchProxyBlobUrl(photoId, variant, key));
      })
      .finally(() => {
        if (this.discoveryPromise === gate) {
          this.discoveryPromise = null;
        }
      });
  }

  private buildResolvedPhotoRequest(
    photoId: string,
    variant: PhotoVariant,
    key: string
  ): Observable<string> {
    if (this.directDelivery.isBroken) {
      return this.fetchProxyBlobUrl(photoId, variant, key);
    }

    const params = new HttpParams().set('variant', variant);
    return this.http
      .get<PhotoSignedUrlResponse>(`${this.photosApi}/${photoId}/url`, { params })
      .pipe(
        switchMap((meta) => {
          if (meta.delivery === 'presigned' && meta.url) {
            const signedUrl: string = meta.url;
            const ttlMs = Math.max(30_000, meta.expires_in * 1000 - PRESIGNED_RENEWAL_BUFFER_MS);
            this.storeInCache(key, {
              url: signedUrl,
              isBlob: false,
              expiresAtMs: Date.now() + ttlMs,
            });
            if (this.directDelivery.needsProbe) {
              return this.directDelivery.ensureProbe(signedUrl).pipe(
                switchMap((directOk) => {
                  if (!directOk) {
                    this.purgeNonBlobEntries();
                    return this.fetchProxyBlobUrl(photoId, variant, key);
                  }
                  return of(signedUrl);
                })
              );
            }
            return of(signedUrl);
          }
          return this.fetchProxyBlobUrl(photoId, variant, key);
        }),
        catchError(() => this.fetchProxyBlobUrl(photoId, variant, key))
      );
  }

  /**
   * Marca el bloqueo sobrevenido a mitad de sesión (ej. activación dinámica de bloqueo ISP)
   * y limpia URLs firmadas directas en memoria para que las siguientes fotos usen el proxy al instante.
   */
  notifyDirectDeliveryBlocked(): void {
    this.directDelivery.markBroken();
    this.purgeNonBlobEntries();
  }

  private purgeNonBlobEntries(): void {
    for (const [cacheKey, entry] of this.mediaCache.entries()) {
      if (!entry.isBlob) {
        this.mediaCache.delete(cacheKey);
      }
    }
  }

  private buildProxyParams(variant: PhotoVariant): HttpParams {
    let params = new HttpParams().set('variant', variant);
    const partition = this.directDelivery.getCachePartitionKey();
    if (partition) {
      params = params.set('u', partition);
    }
    return params;
  }

  private fetchProxyBlobUrl(
    photoId: string,
    variant: PhotoVariant,
    key: string
  ): Observable<string> {
    const params = this.buildProxyParams(variant);
    return this.runWithProxyLimit(() =>
      this.http.get(`${this.photosApi}/${photoId}/file`, { params, responseType: 'blob' })
    ).pipe(
      map((blob) => {
        const objectUrl = URL.createObjectURL(blob);
        this.storeInCache(key, {
          url: objectUrl,
          isBlob: true,
          expiresAtMs: Number.POSITIVE_INFINITY,
        });
        return objectUrl;
      })
    );
  }

  private runWithProxyLimit<T>(factory: () => Observable<T>): Observable<T> {
    return new Observable<T>((observer) => {
      let innerSub: Subscription | null = null;
      let started = false;
      let cancelled = false;
      let slotReleased = false;

      const releaseSlot = (): void => {
        if (!started || slotReleased) return;
        slotReleased = true;
        this.activeProxyFetches = Math.max(0, this.activeProxyFetches - 1);
        this.drainProxyQueue();
      };

      const start = (): void => {
        if (cancelled) return;
        started = true;
        this.activeProxyFetches += 1;
        innerSub = factory().subscribe({
          next: (val) => observer.next(val),
          error: (err) => {
            releaseSlot();
            observer.error(err);
          },
          complete: () => {
            releaseSlot();
            observer.complete();
          },
        });
      };

      if (this.activeProxyFetches < MAX_CONCURRENT_PROXY_FETCHES) {
        start();
      } else {
        this.proxyQueue.push(start);
      }

      return () => {
        cancelled = true;
        if (!started) {
          const idx = this.proxyQueue.indexOf(start);
          if (idx !== -1) {
            this.proxyQueue.splice(idx, 1);
          }
        } else {
          innerSub?.unsubscribe();
          releaseSlot();
        }
      };
    });
  }

  private drainProxyQueue(): void {
    while (this.activeProxyFetches < MAX_CONCURRENT_PROXY_FETCHES && this.proxyQueue.length > 0) {
      const next = this.proxyQueue.shift();
      next?.();
    }
  }

  /**
   * Descarga la foto a través del proxy autenticado de la API (pasa por el backend,
   * no directo a R2). Se usa como último recurso cuando la URL firmada directa de R2
   * no responde desde la red del usuario (p. ej. bloqueos de red hacia Cloudflare R2).
   */
  getPhotoProxyUrl(photoId: string, variant: PhotoVariant = 'thumb'): Observable<string> {
    const key = this.cacheKey(photoId, variant);
    return this.fetchProxyBlobUrl(photoId, variant, key);
  }

  getPhotoObjectUrl(photoId: string): Observable<string> {
    const key = this.cacheKey(photoId, 'full');
    const cached = this.mediaCache.get(key);
    if (cached && cached.isBlob) {
      this.mediaCache.delete(key);
      this.mediaCache.set(key, cached);
      return of(cached.url);
    }
    return this.fetchProxyBlobUrl(photoId, 'full', key);
  }

  invalidatePhotoUrl(photoId: string, variant?: PhotoVariant): void {
    if (variant) {
      this.evictCacheKey(this.cacheKey(photoId, variant));
      return;
    }
    this.evictCacheKey(this.cacheKey(photoId, 'thumb'));
    this.evictCacheKey(this.cacheKey(photoId, 'full'));
  }

  private storeInCache(key: string, entry: CachedMediaEntry): void {
    const existing = this.mediaCache.get(key);
    if (existing) {
      if (existing.isBlob && existing.url !== entry.url) {
        setTimeout(() => URL.revokeObjectURL(existing.url), 10000);
      }
      this.mediaCache.delete(key);
    } else if (this.mediaCache.size >= MAX_CACHED_MEDIA) {
      const oldestKey = this.mediaCache.keys().next().value;
      if (oldestKey) {
        this.evictCacheKey(oldestKey, true);
      }
    }
    this.mediaCache.set(key, entry);
  }

  private evictCacheKey(key: string, deferredRevoke = false): void {
    const existing = this.mediaCache.get(key);
    if (!existing) return;
    if (existing.isBlob) {
      if (deferredRevoke) {
        setTimeout(() => URL.revokeObjectURL(existing.url), 10000);
      } else {
        URL.revokeObjectURL(existing.url);
      }
    }
    this.mediaCache.delete(key);
  }

  clearBlobCache(): void {
    for (const entry of this.mediaCache.values()) {
      if (entry.isBlob) {
        URL.revokeObjectURL(entry.url);
      }
    }
    this.mediaCache.clear();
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

  downloadLooseZip(productId: string, fallbackName?: string): Observable<void> {
    return this.http
      .get(`${this.productsApi}/${productId}/download-zip`, {
        observe: 'response',
        responseType: 'blob',
      })
      .pipe(
        tap((res) => {
          const blob = res.body;
          if (!blob) return;
          const neutralFallback = fallbackName || `fotos_${this.generateNeutralBaseNum()}.zip`;
          const filename =
            this.extractFilename(res.headers.get('Content-Disposition')) || neutralFallback;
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

  isIosDevice(): boolean {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isIosUa = /iPhone|iPad|iPod/i.test(ua);
    const isIpadOs = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return isIosUa || isIpadOs;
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

  private generateNeutralBaseNum(): number {
    return 1000 + Math.floor(Math.random() * 8800);
  }

  async preparePhotoFiles(photos: Photo[], _prefix = ''): Promise<File[]> {
    const baseNum = this.generateNeutralBaseNum();
    const files: File[] = new Array(photos.length);
    const CONCURRENCY = 5;
    let cursor = 0;

    const worker = async (): Promise<void> => {
      while (cursor < photos.length) {
        const idx = cursor++;
        const photo = photos[idx];
        const blob = await firstValueFrom(
          this.http.get(`${this.photosApi}/${photo.id}/file`, { responseType: 'blob' })
        );
        const ext = this.extensionFromMime(photo.mime_type || blob.type);
        const filename = `IMG_${baseNum + idx}.${ext}`;
        files[idx] = new File([blob], filename, {
          type: photo.mime_type || blob.type || 'image/jpeg',
        });
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, photos.length) }, () => worker())
    );
    return files;
  }

  async sharePreparedFiles(
    files: File[]
  ): Promise<'shared' | 'cancelled' | 'gesture_expired' | 'unsupported'> {
    if (!files.length || !this.canShareMobileFiles()) {
      return 'unsupported';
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
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        return 'gesture_expired';
      }
      throw err;
    }
  }

  async sharePhotosToDevice(
    photos: Photo[],
    prefix = 'producto'
  ): Promise<'shared' | 'cancelled' | 'gesture_expired' | 'unsupported'> {
    if (!photos.length || !this.canShareMobileFiles()) {
      return 'unsupported';
    }
    const files = await this.preparePhotoFiles(photos, prefix);
    return this.sharePreparedFiles(files);
  }

  async downloadPhotosIndividually(photos: Photo[], _prefix = ''): Promise<void> {
    if (!photos.length) return;

    const baseNum = this.generateNeutralBaseNum();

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
        prepared[index] = {
          objectUrl,
          filename: `IMG_${baseNum + index}.${ext}`,
        };
      }
    };

    await Promise.all(
      Array.from({ length: Math.min(CONCURRENCY, photos.length) }, () => worker())
    );

    // Dispara la descarga individual de cada foto en orden con nombre corto neutro estilo cámara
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

  downloadSinglePhoto(photoId: string, fallbackName?: string): Observable<void> {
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
          const ext = this.extensionFromMime(blob.type || 'image/jpeg');
          const neutralFallback = fallbackName || `IMG_${this.generateNeutralBaseNum()}.${ext}`;
          const filename = this.extractFilename(res.headers.get('Content-Disposition')) || neutralFallback;
          this.triggerBrowserDownload(blob, filename);
        }),
        map(() => void 0)
      );
  }

  downloadFolderZip(folderId: string, fallbackName?: string, includeText = true): Observable<void> {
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
          const neutralFallback = fallbackName || `fotos_${this.generateNeutralBaseNum()}.zip`;
          const filename = this.extractFilename(res.headers.get('Content-Disposition')) || neutralFallback;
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
      this.invalidatePhotoUrl(id);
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
