import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, defer, firstValueFrom, from } from 'rxjs';

import { environment } from '../../../environments/environment';
import { DirectDeliveryService } from './direct-delivery.service';
import {
  CreateSaleRequest,
  SaleAttachment,
  SaleAttachmentKind,
  SaleAttachmentSignedUrl,
  SaleDetail,
  SaleListResponse,
  SaleSkuLookupResponse,
  SaleStatus,
  TenantCarrierListResponse,
  TenantMarketplaceListResponse,
  UpdateSaleRequest,
} from '../models/commerce.model';

export interface ListSalesQuery {
  q?: string;
  status?: SaleStatus | null;
  shipment_status?: string | null;
  marketplace_id?: string | null;
  seller_user_id?: string | null;
  is_external_product?: boolean | null;
  is_exported_excel?: boolean | null;
  limit?: number;
  offset?: number;
  cursor?: string | null;
}

@Injectable({ providedIn: 'root' })
export class SalesService {
  private readonly http = inject(HttpClient);
  private readonly directDelivery = inject(DirectDeliveryService);
  private readonly salesApi = `${environment.apiUrl}/sales`;
  private readonly marketplacesApi = `${environment.apiUrl}/marketplaces`;
  private readonly carriersApi = `${environment.apiUrl}/carriers`;

  listMarketplaces(onlyActive = true): Observable<TenantMarketplaceListResponse> {
    const params = new HttpParams().set('only_active', String(onlyActive));
    return this.http.get<TenantMarketplaceListResponse>(this.marketplacesApi, { params });
  }

  seedDefaultMarketplaces(): Observable<TenantMarketplaceListResponse> {
    return this.http.post<TenantMarketplaceListResponse>(
      `${this.marketplacesApi}/seed-defaults`,
      {}
    );
  }

  listCarriers(onlyActive = true): Observable<TenantCarrierListResponse> {
    const params = new HttpParams().set('only_active', String(onlyActive));
    return this.http.get<TenantCarrierListResponse>(this.carriersApi, { params });
  }

  seedDefaultCarriers(): Observable<TenantCarrierListResponse> {
    return this.http.post<TenantCarrierListResponse>(`${this.carriersApi}/seed-defaults`, {});
  }

  listSales(query: ListSalesQuery = {}): Observable<SaleListResponse> {
    let params = new HttpParams()
      .set('limit', String(query.limit ?? 50))
      .set('offset', String(query.cursor ? 0 : (query.offset ?? 0)));

    if (query.cursor) {
      params = params.set('cursor', query.cursor);
    }

    if (query.q?.trim()) {
      params = params.set('q', query.q.trim());
    }
    if (query.status) {
      params = params.set('status', query.status);
    }
    if (query.shipment_status) {
      params = params.set('shipment_status', query.shipment_status);
    }
    if (query.marketplace_id) {
      params = params.set('marketplace_id', query.marketplace_id);
    }
    if (query.seller_user_id?.trim()) {
      params = params.set('seller_user_id', query.seller_user_id.trim());
    }
    if (query.is_external_product !== undefined && query.is_external_product !== null) {
      params = params.set('is_external_product', String(query.is_external_product));
    }
    if (query.is_exported_excel !== undefined && query.is_exported_excel !== null) {
      params = params.set('is_exported_excel', String(query.is_exported_excel));
    }
    return this.http.get<SaleListResponse>(this.salesApi, { params });
  }

  getSale(saleId: string): Observable<SaleDetail> {
    return this.http.get<SaleDetail>(`${this.salesApi}/${saleId}`);
  }

  lookupSku(sku: string): Observable<SaleSkuLookupResponse> {
    const params = new HttpParams().set('sku', sku.trim());
    return this.http.get<SaleSkuLookupResponse>(`${this.salesApi}/lookup-sku`, { params });
  }

  createSale(payload: CreateSaleRequest): Observable<SaleDetail> {
    return this.http.post<SaleDetail>(this.salesApi, payload);
  }

  updateSale(saleId: string, payload: UpdateSaleRequest): Observable<SaleDetail> {
    return this.http.patch<SaleDetail>(`${this.salesApi}/${saleId}`, payload);
  }

  toggleExcelExported(saleId: string): Observable<SaleDetail> {
    return this.http.post<SaleDetail>(`${this.salesApi}/${saleId}/toggle-excel`, {});
  }

  deleteSale(saleId: string): Observable<void> {
    return this.http.delete<void>(`${this.salesApi}/${saleId}`);
  }

  uploadAttachment(
    saleId: string,
    kind: SaleAttachmentKind,
    file: File
  ): Observable<SaleAttachment> {
    // Las imágenes ya llegan comprimidas desde el selector de archivos del front
    const form = new FormData();
    form.append('kind', kind);
    form.append('file', file, file.name);
    return this.http.post<SaleAttachment>(`${this.salesApi}/${saleId}/attachments`, form);
  }

  deleteAttachment(saleId: string, attachmentId: string): Observable<void> {
    return this.http.delete<void>(`${this.salesApi}/${saleId}/attachments/${attachmentId}`);
  }

  getAttachmentSignedUrl(
    saleId: string,
    attachmentId: string,
    download = false
  ): Observable<SaleAttachmentSignedUrl> {
    const params = new HttpParams().set('download', String(download));
    return this.http.get<SaleAttachmentSignedUrl>(
      `${this.salesApi}/${saleId}/attachments/${attachmentId}/url`,
      { params }
    );
  }

  private buildAttachmentProxyParams(download = false): HttpParams | undefined {
    let params = new HttpParams();
    if (download) {
      params = params.set('download', 'true');
    } else {
      const partition = this.directDelivery.getCachePartitionKey();
      if (partition) {
        params = params.set('u', partition);
      }
    }
    return params.keys().length > 0 ? params : undefined;
  }

  /**
   * Resuelve la URL utilizable en el navegador (Presigned URL directa en R2 o Blob autenticado en local).
   * Si la red bloquea el acceso directo a R2 (sonda compartida con las fotos), cae al proxy autenticado.
   */
  async resolveAttachmentViewUrl(
    saleId: string,
    attachmentId: string,
    download = false
  ): Promise<{ url: string; isObjectUrl: boolean; mimeType: string; filename: string }> {
    if (this.directDelivery.isBroken) {
      const blob = await firstValueFrom(
        this.http.get(`${this.salesApi}/${saleId}/attachments/${attachmentId}/file`, {
          params: this.buildAttachmentProxyParams(download),
          responseType: 'blob',
        })
      );
      const ext = blob.type.includes('pdf') ? 'pdf' : blob.type.includes('png') ? 'png' : 'jpg';
      return {
        url: URL.createObjectURL(blob),
        isObjectUrl: true,
        mimeType: blob.type || 'application/octet-stream',
        filename: `adjunto_${attachmentId.slice(0, 8)}.${ext}`,
      };
    }

    const meta = await firstValueFrom(
      this.getAttachmentSignedUrl(saleId, attachmentId, download)
    );
    if (meta.delivery === 'presigned' && meta.url) {
      const directOk = await firstValueFrom(this.directDelivery.ensureProbe(meta.url));
      if (directOk) {
        return {
          url: meta.url,
          isObjectUrl: false,
          mimeType: meta.mime_type,
          filename: meta.original_filename,
        };
      }
      // Vía directa bloqueada: descargar por el proxy autenticado de la API
    }
    const blob = await firstValueFrom(
      this.http.get(`${this.salesApi}/${saleId}/attachments/${attachmentId}/file`, {
        params: this.buildAttachmentProxyParams(download),
        responseType: 'blob',
      })
    );
    return {
      url: URL.createObjectURL(blob),
      isObjectUrl: true,
      mimeType: meta.mime_type,
      filename: meta.original_filename,
    };
  }

  getAttachmentBlob(saleId: string, attachmentId: string): Observable<Blob> {
    if (this.directDelivery.isBroken) {
      return this.fetchAttachmentProxyBlob(saleId, attachmentId);
    }
    return defer(() => from(this.resolveDirectOrProxyAttachmentBlob(saleId, attachmentId)));
  }

  private fetchAttachmentProxyBlob(saleId: string, attachmentId: string): Observable<Blob> {
    return this.http.get(`${this.salesApi}/${saleId}/attachments/${attachmentId}/file`, {
      params: this.buildAttachmentProxyParams(false),
      responseType: 'blob',
    });
  }

  private async resolveDirectOrProxyAttachmentBlob(
    saleId: string,
    attachmentId: string
  ): Promise<Blob> {
    try {
      const meta = await firstValueFrom(this.getAttachmentSignedUrl(saleId, attachmentId, false));
      if (meta.delivery === 'presigned' && meta.url && meta.url.includes('/_media/')) {
        const directOk = await firstValueFrom(this.directDelivery.ensureProbe(meta.url));
        if (directOk) {
          const resp = await fetch(meta.url, { mode: 'cors' });
          if (resp.ok && resp.headers.get('x-sf-media-edge') === '1') {
            return await resp.blob();
          }
        }
      }
    } catch {
      // Fallback silencioso al proxy autenticado de Railway
    }
    return firstValueFrom(this.fetchAttachmentProxyBlob(saleId, attachmentId));
  }
}
