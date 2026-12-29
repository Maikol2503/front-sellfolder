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
    this.loadCarriers();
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
    this.fulfillmentService
      .listShipments({
        status: this.statusFilter(),
        q: this.searchQuery(),
        limit: 100,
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

  private isMobileBrowser(): boolean {
    if (typeof navigator === 'undefined') {
      return false;
    }
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  }

  private printImageDirect(imageUrl: string, title: string): void {
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc || !iframe.contentWindow) {
      iframe.remove();
      window.open(imageUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    const safeTitle = title.replace(/[<>&"]/g, '');
    doc.open();
    doc.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${safeTitle}</title>
    <style>
      @page { margin: 0; }
      html, body { margin: 0; padding: 0; background: #fff; }
      img { display: block; max-width: 100%; height: auto; margin: 0 auto; }
    </style>
  </head>
  <body>
    <img id="sf-label" src="${imageUrl}" alt="Etiqueta" />
  </body>
</html>`);
    doc.close();

    const img = doc.getElementById('sf-label') as HTMLImageElement | null;
    const trigger = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        window.open(imageUrl, '_blank', 'noopener,noreferrer');
      } finally {
        setTimeout(() => iframe.remove(), 60_000);
      }
    };

    if (img && !img.complete) {
      img.onload = trigger;
      img.onerror = () => {
        iframe.remove();
        window.open(imageUrl, '_blank', 'noopener,noreferrer');
      };
    } else {
      setTimeout(trigger, 120);
    }
  }

  private printPdfDirect(pdfUrl: string): void {
    if (this.isMobileBrowser()) {
      const win = window.open(pdfUrl, '_blank', 'noopener,noreferrer');
      if (win) {
        win.focus();
      }
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.src = pdfUrl;
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch {
        window.open(pdfUrl, '_blank', 'noopener,noreferrer');
      } finally {
        setTimeout(() => iframe.remove(), 60_000);
      }
    };
    document.body.appendChild(iframe);
  }

  private isStandalonePwa(): boolean {
    if (typeof window === 'undefined') {
      return false;
    }
    return (
      window.matchMedia?.('(display-mode: standalone)').matches === true ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true
    );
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
      this.printImageDirect(v.url, v.title);
      return;
    }
    try {
      let target = v.url;
      let temp = false;
      if (!v.isObjectUrl) {
        const resp = await fetch(v.url);
        const blob = await resp.blob();
        target = URL.createObjectURL(blob);
        temp = true;
      }
      const iframe = document.createElement('iframe');
      iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      iframe.src = target;
      iframe.onload = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } finally {
          setTimeout(() => {
            iframe.remove();
            if (temp) {
              URL.revokeObjectURL(target);
            }
          }, 60_000);
        }
      };
      document.body.appendChild(iframe);
    } catch {
      window.open(v.url, '_blank', 'noopener,noreferrer');
    }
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

  private printImagesDirect(urls: string[], title: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      document.body.appendChild(iframe);
      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      if (!doc || !iframe.contentWindow) {
        iframe.remove();
        reject(new Error('no-iframe'));
        return;
      }
      const safeTitle = title.replace(/[<>&"]/g, '');
      const imgs = urls
        .map((u) => `<img class="sf-page" src="${u}" alt="Etiqueta" />`)
        .join('');
      doc.open();
      doc.write(`<!doctype html><html><head><meta charset="utf-8" /><title>${safeTitle}</title>
<style>@page{margin:0}html,body{margin:0;padding:0;background:#fff}
.sf-page{display:block;max-width:100%;height:auto;margin:0 auto;page-break-after:always}
.sf-page:last-child{page-break-after:auto}</style></head><body>${imgs}</body></html>`);
      doc.close();

      const all = Array.from(doc.querySelectorAll('img')) as HTMLImageElement[];
      let pending = all.filter((i) => !i.complete).length;
      const fire = () => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          resolve();
        } catch (err) {
          reject(err);
        } finally {
          setTimeout(() => iframe.remove(), 120_000);
        }
      };
      if (pending === 0) {
        setTimeout(fire, 150);
        return;
      }
      for (const img of all) {
        if (img.complete) {
          continue;
        }
        const done = () => {
          pending -= 1;
          if (pending <= 0) {
            fire();
          }
        };
        img.onload = done;
        img.onerror = () => {
          iframe.remove();
          reject(new Error('img-error'));
        };
      }
    });
  }

  /** Renderiza cada página del PDF a imagen (pdf.js) para imprimir directo sin abrir visor PDF. */
  private async pdfBlobToImages(blob: Blob): Promise<string[]> {
    const pdfjs = await import('pdfjs-dist');
    // @ts-ignore worker empaquetado para ejecutar sin CDN
    const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs');
    (globalThis as unknown as { pdfjsWorker?: unknown }).pdfjsWorker = worker;
    const data = new Uint8Array(await blob.arrayBuffer());
    const pdf = await pdfjs.getDocument({ data }).promise;
    const pages: string[] = [];
    const maxPages = Math.min(pdf.numPages, 6);
    for (let n = 1; n <= maxPages; n++) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: 2.2 });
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

  /**
   * Imprime directo: abre el diálogo de impresión del sistema/navegador (AirPrint, servicio de
   * impresión de Android, gestor de Chrome) sin mostrar visor PDF.
   */
  private async printDirect(url: string, mimeType: string, title: string): Promise<void> {
    const isImage = mimeType.startsWith('image/') || /\.(png|jpe?g|webp)(\?.*)?$/i.test(url);
    if (isImage) {
      await this.printImagesDirect([url], title);
      return;
    }
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error('fetch-failed');
    }
    const blob = await resp.blob();
    if (blob.type.startsWith('image/')) {
      const objUrl = URL.createObjectURL(blob);
      try {
        await this.printImagesDirect([objUrl], title);
      } finally {
        setTimeout(() => URL.revokeObjectURL(objUrl), 120_000);
      }
      return;
    }
    const pages = await this.pdfBlobToImages(blob);
    if (pages.length === 0) {
      throw new Error('empty-pdf');
    }
    await this.printImagesDirect(pages, title);
  }

  private async printWithFallback(
    url: string,
    mimeType: string,
    title: string,
    isObjectUrl: boolean
  ): Promise<void> {
    try {
      await this.printDirect(url, mimeType, title);
    } catch {
      // Si el origen no permite lectura (CORS) mostramos el visor interno con botón imprimir
      this.showInAppViewer(
        url,
        mimeType.startsWith('image/') ? 'image' : 'pdf',
        title,
        isObjectUrl
      );
      this.toast.info('Pulsa Imprimir en el visor para enviar la etiqueta.');
    }
  }

  async printPrivateAttachment(item: ShipmentQueueItem, att: SaleAttachment): Promise<void> {
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(item.sale_id, att.id, false);
      await this.printWithFallback(
        resolved.url,
        resolved.mimeType,
        `Etiqueta ${item.sale_code}`,
        resolved.isObjectUrl
      );
      const updated = await firstValueFrom(this.fulfillmentService.markLabelPrinted(item.id));
      this.replaceItem(updated);
    } catch {
      this.toast.error('No se pudo imprimir la etiqueta privada.');
    }
  }

  async printExternalLabelUrl(item: ShipmentQueueItem): Promise<void> {
    const url = item.shipping_label_url?.trim();
    if (!url) {
      return;
    }
    await this.printWithFallback(url, '', `Etiqueta ${item.sale_code}`, false);
    try {
      const updated = await firstValueFrom(this.fulfillmentService.markLabelPrinted(item.id));
      this.replaceItem(updated);
    } catch {
      this.toast.error('No se pudo registrar la impresión.');
    }
  }

  async openAttachment(saleId: string, att: SaleAttachment): Promise<void> {
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(saleId, att.id, false);
      window.open(resolved.url, '_blank', 'noopener,noreferrer');
      if (resolved.isObjectUrl) {
        setTimeout(() => URL.revokeObjectURL(resolved.url), 60_000);
      }
    } catch {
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
