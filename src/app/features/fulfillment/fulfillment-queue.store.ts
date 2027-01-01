import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import {
  SaleAttachment,
  ShipmentQueueItem,
  ShipmentStatus,
  TenantCarrier,
} from '../../core/models/commerce.model';
import { AuthService } from '../../core/services/auth.service';
import { FulfillmentService } from '../../core/services/fulfillment.service';
import { SalesService } from '../../core/services/sales.service';
import { ToastService } from '../../core/services/toast.service';

export interface ShipmentDraft {
  carrier_id: string;
  tracking_number: string;
  packer_notes: string;
}

@Injectable()
export class FulfillmentQueueStore {
  private readonly auth = inject(AuthService);
  private readonly fulfillmentService = inject(FulfillmentService);
  private readonly salesService = inject(SalesService);
  private readonly toast = inject(ToastService);

  readonly loading = signal(true);
  readonly items = signal<ShipmentQueueItem[]>([]);
  readonly hasMore = signal(false);
  readonly nextCursor = signal<string | null>(null);
  readonly loadingMore = signal(false);
  readonly counts = signal<Record<string, number>>({});
  readonly carriers = signal<TenantCarrier[]>([]);
  readonly statusFilter = signal<ShipmentStatus | null>('pending_pack');
  readonly searchQuery = signal('');
  readonly busyId = signal<string | null>(null);
  readonly seedingCarriers = signal(false);
  readonly viewer = signal<{
    url: string;
    kind: 'image' | 'pdf' | 'web';
    title: string;
    isObjectUrl: boolean;
  } | null>(null);

  readonly canPack = computed(
    () => this.auth.hasPermission('fulfillment:pack') || this.auth.hasPermission('sales:manage')
  );
  readonly canPrintLabel = computed(
    () =>
      this.auth.hasPermission('fulfillment:print_label') ||
      this.auth.hasPermission('fulfillment:pack') ||
      this.auth.hasPermission('sales:manage')
  );
  readonly canSeedCarriers = computed(
    () => this.auth.hasPermission('sales:manage') && this.carriers().length === 0
  );

  private readonly drafts = new Map<string, ShipmentDraft>();
  private streamAbort: AbortController | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  init(): void {
    this.destroyed = false;
    this.loadQueue(false);
    this.reconnectTimer = setTimeout(() => this.connectLiveStream(), 600);
  }

  destroy(): void {
    this.destroyed = true;
    this.disconnectLiveStream();
  }

  private disconnectLiveStream(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.streamAbort) {
      this.streamAbort.abort();
      this.streamAbort = null;
    }
  }

  private connectLiveStream(): void {
    if (this.destroyed || typeof fetch === 'undefined') {
      return;
    }
    const token = this.auth.accessToken();
    if (!token) {
      return;
    }
    this.disconnectLiveStream();
    const controller = new AbortController();
    this.streamAbort = controller;

    void fetch(this.fulfillmentService.streamUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'text/event-stream',
      },
      signal: controller.signal,
    })
      .then(async (resp) => {
        if (!resp.ok || !resp.body) {
          throw new Error(`SSE status ${resp.status}`);
        }
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (!this.destroyed) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            if (frame.includes('event: queue_updated')) {
              this.loadQueue(true);
            }
          }
        }
      })
      .catch(() => {
        // Reintento suave si no fue cancelado manualmente
      })
      .finally(() => {
        if (!this.destroyed && this.streamAbort === controller) {
          this.reconnectTimer = setTimeout(() => this.connectLiveStream(), 8000);
        }
      });
  }

  loadCarriers(): void {
    this.salesService.listCarriers(true).subscribe({
      next: (res) => this.carriers.set(res.items),
      error: () => {},
    });
  }

  seedDefaultCarriers(): void {
    this.seedingCarriers.set(true);
    this.salesService.seedDefaultCarriers().subscribe({
      next: (res) => {
        this.carriers.set(res.items);
        this.toast.success('Transportistas habituales añadidos.');
        this.seedingCarriers.set(false);
      },
      error: () => {
        this.toast.error('No se pudieron cargar los transportistas.');
        this.seedingCarriers.set(false);
      },
    });
  }

  loadQueue(silent = false): void {
    if (!silent) {
      this.loading.set(true);
    }
    this.hasMore.set(false);
    this.nextCursor.set(null);
    this.fulfillmentService
      .listShipments({
        status: this.statusFilter(),
        q: this.searchQuery(),
        limit: 50,
      })
      .subscribe({
        next: (res) => {
          this.items.set(res.items);
          this.counts.set(res.counts_by_status);
          for (const item of res.items) {
            this.drafts.set(item.id, {
              carrier_id: item.carrier_id || '',
              tracking_number: item.tracking_number || '',
              packer_notes: item.packer_notes || '',
            });
          }
          this.hasMore.set(res.has_more);
          this.nextCursor.set(res.next_cursor ?? null);
          this.loading.set(false);
        },
        error: () => {
          if (!silent) {
            this.toast.error('Error cargando la cola de empaquetado.');
          }
          this.loading.set(false);
        },
      });
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (!cursor || !this.hasMore() || this.loadingMore() || this.loading()) return;
    this.loadingMore.set(true);
    this.fulfillmentService
      .listShipments({
        status: this.statusFilter(),
        q: this.searchQuery(),
        limit: 50,
        cursor,
      })
      .subscribe({
        next: (res) => {
          for (const item of res.items) {
            this.drafts.set(item.id, {
              carrier_id: item.carrier_id || '',
              tracking_number: item.tracking_number || '',
              packer_notes: item.packer_notes || '',
            });
          }
          this.items.update((list) => [...list, ...res.items]);
          this.hasMore.set(res.has_more);
          this.nextCursor.set(res.next_cursor ?? null);
          this.loadingMore.set(false);
        },
        error: () => {
          this.toast.error('No se pudieron cargar más envíos.');
          this.loadingMore.set(false);
        },
      });
  }

  setStatusFilter(status: ShipmentStatus | null): void {
    this.statusFilter.set(status);
    this.loadQueue();
  }

  setSearch(q: string): void {
    this.searchQuery.set(q);
    this.loadQueue();
  }

  draftFor(item: ShipmentQueueItem): ShipmentDraft {
    let draft = this.drafts.get(item.id);
    if (!draft) {
      draft = {
        carrier_id: item.carrier_id || '',
        tracking_number: item.tracking_number || '',
        packer_notes: item.packer_notes || '',
      };
      this.drafts.set(item.id, draft);
    }
    return draft;
  }

  closeViewer(): void {
    const v = this.viewer();
    if (v?.isObjectUrl) {
      URL.revokeObjectURL(v.url);
    }
    this.viewer.set(null);
  }

  async printViewer(): Promise<void> {
    const v = this.viewer();
    if (!v) {
      return;
    }
    if (v.kind === 'image') {
      await this.printImagesOnTopWindow([v.url], v.title);
      return;
    }
    window.open(v.url, '_blank', 'noopener,noreferrer');
  }

  private showInAppViewer(
    url: string,
    kind: 'image' | 'pdf' | 'web',
    title: string,
    isObjectUrl: boolean
  ): void {
    this.closeViewer();
    this.viewer.set({ url, kind, title, isObjectUrl });
  }

  /**
   * Imprime usando `window.print()` sobre la ventana principal con `#sf-print-sheet` (@media print):
   * abre directamente el gestor de impresión nativo en Android PWA, iOS AirPrint y navegadores de escritorio.
   */
  private async printImagesOnTopWindow(urls: string[], title: string): Promise<void> {
    document.getElementById('sf-print-sheet')?.remove();

    const sheet = document.createElement('div');
    sheet.id = 'sf-print-sheet';

    const imgs = urls.map((u) => {
      const img = document.createElement('img');
      img.className = 'sf-print-page';
      img.src = u;
      img.alt = title;
      sheet.appendChild(img);
      return img;
    });

    document.body.appendChild(sheet);

    await Promise.all(
      imgs.map(
        (img) =>
          new Promise<void>((resolve) => {
            if (img.complete && img.naturalWidth > 0) {
              resolve();
              return;
            }
            img.onload = () => resolve();
            img.onerror = () => resolve();
          })
      )
    );

    const prevTitle = document.title;
    document.title = title;
    document.body.classList.add('sf-printing-label');

    const cleanup = () => {
      document.body.classList.remove('sf-printing-label');
      document.title = prevTitle;
      sheet.remove();
    };

    window.addEventListener('afterprint', cleanup, { once: true });
    // Respaldo por si el navegador móvil no dispara `afterprint`
    setTimeout(cleanup, 60_000);

    await new Promise<void>((r) => setTimeout(r, 80));
    window.print();
  }

  /** Renderiza páginas de un PDF a imágenes PNG vía pdf.js (sin abrir visor PDF). */
  async pdfBlobToImages(blob: Blob, maxPages = 6, scale = 2.2): Promise<string[]> {
    const pdfjs = await import('pdfjs-dist');
    // @ts-ignore worker empaquetado para ejecutar sin CDN
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs');
    (globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
    const data = new Uint8Array(await blob.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data }).promise;
    const pages: string[] = [];
    const total = Math.min(pdf.numPages, maxPages);
    for (let n = 1; n <= total; n++) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        continue;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      pages.push(canvas.toDataURL('image/png'));
    }
    return pages;
  }

  /** Convierte un Blob (imagen o PDF) en una imagen lista para previsualizar en la tarjeta. */
  async renderBlobPreviewImage(blob: Blob): Promise<{ url: string; isObjectUrl: boolean } | null> {
    if (blob.type.startsWith('image/')) {
      return { url: URL.createObjectURL(blob), isObjectUrl: true };
    }
    const pages = await this.pdfBlobToImages(blob, 1, 1.6);
    if (pages.length === 0) {
      return null;
    }
    return { url: pages[0], isObjectUrl: false };
  }

  private async printBlobDirect(blob: Blob, title: string): Promise<void> {
    if (blob.type.startsWith('image/')) {
      const objUrl = URL.createObjectURL(blob);
      try {
        await this.printImagesOnTopWindow([objUrl], title);
      } finally {
        setTimeout(() => URL.revokeObjectURL(objUrl), 65_000);
      }
      return;
    }
    const pages = await this.pdfBlobToImages(blob, 6, 2.2);
    if (pages.length === 0) {
      throw new Error('empty-pdf');
    }
    await this.printImagesOnTopWindow(pages, title);
  }

  async printPrivateAttachment(item: ShipmentQueueItem, att: SaleAttachment): Promise<void> {
    this.busyId.set(item.id);
    try {
      const blob = await firstValueFrom(
        this.salesService.getAttachmentBlob(item.sale_id, att.id)
      );
      await this.printBlobDirect(blob, `Etiqueta ${item.sale_code}`);
      const updated = await firstValueFrom(this.fulfillmentService.markLabelPrinted(item.id));
      this.replaceItem(updated);
    } catch {
      try {
        const resolved = await this.salesService.resolveAttachmentViewUrl(item.sale_id, att.id, false);
        window.open(resolved.url, '_blank', 'noopener,noreferrer');
      } catch {
        this.toast.error('No se pudo imprimir la etiqueta privada.');
      }
    } finally {
      this.busyId.set(null);
    }
  }

  async printExternalLabelUrl(item: ShipmentQueueItem): Promise<void> {
    const url = item.shipping_label_url?.trim();
    if (!url) {
      return;
    }
    this.busyId.set(item.id);
    try {
      const blob = await firstValueFrom(this.fulfillmentService.getExternalLabelBlob(item.id));
      await this.printBlobDirect(blob, `Etiqueta ${item.sale_code}`);
      const updated = await firstValueFrom(this.fulfillmentService.markLabelPrinted(item.id));
      this.replaceItem(updated);
    } catch {
      // Si la URL externa no es un PDF/imagen directa, la abrimos en el navegador
      window.open(url, '_blank', 'noopener,noreferrer');
      try {
        const updated = await firstValueFrom(this.fulfillmentService.markLabelPrinted(item.id));
        this.replaceItem(updated);
      } catch {
        // sin bloqueo
      }
    } finally {
      this.busyId.set(null);
    }
  }

  async openAttachment(saleId: string, att: SaleAttachment): Promise<void> {
    const popup = window.open('', '_blank');
    if (popup) {
      popup.opener = null;
    }
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(saleId, att.id, false);
      if (popup && !popup.closed) {
        popup.location.href = resolved.url;
      } else {
        const a = document.createElement('a');
        a.href = resolved.url;
        a.target = '_blank';
        a.rel = 'external noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      if (resolved.isObjectUrl) {
        setTimeout(() => URL.revokeObjectURL(resolved.url), 60_000);
      }
    } catch {
      if (popup && !popup.closed) {
        popup.close();
      }
      this.toast.error('No se pudo abrir el archivo adjunto.');
    }
  }

  uploadPackageEvidence(item: ShipmentQueueItem, file: File): void {
    this.busyId.set(item.id);
    this.salesService.uploadAttachment(item.sale_id, 'package_evidence', file).subscribe({
      next: () => {
        this.toast.success('Foto de evidencia del paquete guardada.');
        this.busyId.set(null);
        this.loadQueue();
      },
      error: (err) => {
        this.toast.error(err?.error?.detail || 'No se pudo subir la foto del paquete.');
        this.busyId.set(null);
      },
    });
  }

  saveDetails(item: ShipmentQueueItem): void {
    const draft = this.draftFor(item);
    this.busyId.set(item.id);
    this.fulfillmentService
      .updateShipment(item.id, {
        carrier_id: draft.carrier_id || null,
        tracking_number: draft.tracking_number.trim() || null,
        packer_notes: draft.packer_notes.trim() || null,
      })
      .subscribe({
        next: (updated) => {
          this.replaceItem(updated);
          this.toast.success('Datos del envío guardados.');
          this.busyId.set(null);
        },
        error: () => {
          this.toast.error('No se pudieron guardar los datos.');
          this.busyId.set(null);
        },
      });
  }

  savePackerNote(item: ShipmentQueueItem, note: string): void {
    const cleaned = note.trim() || null;
    const draft = this.draftFor(item);
    draft.packer_notes = cleaned || '';
    this.busyId.set(item.id);
    this.fulfillmentService
      .updateShipment(item.id, {
        carrier_id: draft.carrier_id || null,
        tracking_number: draft.tracking_number.trim() || null,
        packer_notes: cleaned,
      })
      .subscribe({
        next: (updated) => {
          this.replaceItem(updated);
          this.toast.success(cleaned ? 'Nota guardada.' : 'Nota eliminada.');
          this.busyId.set(null);
        },
        error: () => {
          this.toast.error('No se pudo guardar la nota.');
          this.busyId.set(null);
        },
      });
  }

  reportIssue(item: ShipmentQueueItem, reason: string): void {
    const cleaned = reason.trim();
    if (!cleaned) return;
    const draft = this.draftFor(item);
    draft.packer_notes = cleaned;
    this.busyId.set(item.id);
    this.fulfillmentService
      .updateShipment(item.id, {
        status: 'issue',
        carrier_id: draft.carrier_id || null,
        tracking_number: draft.tracking_number.trim() || null,
        packer_notes: cleaned,
      })
      .subscribe({
        next: () => {
          this.toast.success(`Incidencia reportada en ${item.sale_code}.`);
          this.busyId.set(null);
          this.loadQueue();
        },
        error: () => {
          this.toast.error('No se pudo reportar la incidencia.');
          this.busyId.set(null);
        },
      });
  }

  transitionStatus(item: ShipmentQueueItem, nextStatus: ShipmentStatus): void {
    const draft = this.draftFor(item);
    this.busyId.set(item.id);
    this.fulfillmentService
      .updateShipment(item.id, {
        status: nextStatus,
        carrier_id: draft.carrier_id || null,
        tracking_number: draft.tracking_number.trim() || null,
        packer_notes: draft.packer_notes.trim() || null,
      })
      .subscribe({
        next: () => {
          this.toast.success(`Pedido ${item.sale_code} actualizado.`);
          this.busyId.set(null);
          this.loadQueue();
        },
        error: () => {
          this.toast.error('No se pudo actualizar el estado del envío.');
          this.busyId.set(null);
        },
      });
  }

  private replaceItem(updated: ShipmentQueueItem): void {
    this.items.update((list) => list.map((it) => (it.id === updated.id ? updated : it)));
    this.drafts.set(updated.id, {
      carrier_id: updated.carrier_id || '',
      tracking_number: updated.tracking_number || '',
      packer_notes: updated.packer_notes || '',
    });
  }
}
