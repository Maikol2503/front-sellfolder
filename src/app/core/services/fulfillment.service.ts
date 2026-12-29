import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { environment } from '../../../environments/environment';
import {
  ShipmentListResponse,
  ShipmentQueueItem,
  ShipmentStatus,
  UpdateShipmentRequest,
} from '../models/commerce.model';

export interface ListShipmentsQuery {
  status?: ShipmentStatus | null;
  carrier_id?: string | null;
  q?: string;
  include_cancelled?: boolean;
  limit?: number;
  offset?: number;
  cursor?: string | null;
}

@Injectable({ providedIn: 'root' })
export class FulfillmentService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.apiUrl}/shipments`;

  listShipments(query: ListShipmentsQuery = {}): Observable<ShipmentListResponse> {
    let params = new HttpParams()
      .set('limit', String(query.limit ?? 50))
      .set('offset', String(query.cursor ? 0 : (query.offset ?? 0)));

    if (query.cursor) {
      params = params.set('cursor', query.cursor);
    }

    if (query.status) {
      params = params.set('status', query.status);
    }
    if (query.carrier_id) {
      params = params.set('carrier_id', query.carrier_id);
    }
    if (query.q?.trim()) {
      params = params.set('q', query.q.trim());
    }
    if (query.include_cancelled) {
      params = params.set('include_cancelled', 'true');
    }
    return this.http.get<ShipmentListResponse>(this.api, { params });
  }

  getShipment(shipmentId: string): Observable<ShipmentQueueItem> {
    return this.http.get<ShipmentQueueItem>(`${this.api}/${shipmentId}`);
  }

  updateShipment(
    shipmentId: string,
    payload: UpdateShipmentRequest
  ): Observable<ShipmentQueueItem> {
    return this.http.patch<ShipmentQueueItem>(`${this.api}/${shipmentId}`, payload);
  }

  markLabelPrinted(shipmentId: string): Observable<ShipmentQueueItem> {
    return this.http.post<ShipmentQueueItem>(`${this.api}/${shipmentId}/label-printed`, {});
  }

  getExternalLabelBlob(shipmentId: string): Observable<Blob> {
    return this.http.get(`${this.api}/${shipmentId}/external-label`, {
      responseType: 'blob',
    });
  }

  get streamUrl(): string {
    return `${this.api}/stream`;
  }
}
