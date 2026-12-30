import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import {
  SaleAttachment,
  SaleAttachmentKind,
  SaleStatus,
  SaleSummary,
  ShipmentStatus,
  UpdateSaleRequest,
} from '../../core/models/commerce.model';
import { SalesService } from '../../core/services/sales.service';
import { compressImageForUpload } from '../../core/utils/image-compressor';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import { SalesStore } from './sales.store';

interface SaleStatusOption {
  value: SaleStatus | null;
  label: string;
}

function isoToLocalInput(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

@Component({
  selector: 'app-sales',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, SecureImgComponent],
  providers: [SalesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sales.component.html',
  styleUrl: './sales.component.css',
})
export class SalesComponent implements OnInit, OnDestroy {
  readonly store = inject(SalesStore);
  private readonly salesService = inject(SalesService);

  readonly filterMenuOpen = signal(false);
  readonly pullDistance = signal(0);
  readonly refreshing = signal(false);
  readonly fallbackThumbUrls = signal<Record<string, string>>({});
  readonly editorAttachmentUrls = signal<Record<string, string>>({});

  // Borrador del modal editor de venta
  editPrice = '';
  editMarketplaceName = '';
  editSellerUserId = '';
  editSoldAtLocal = '';
  editLabelUrl = '';
  editNotes = '';

  private touchStartY: number | null = null;
  private readonly pullThreshold = 64;
  private lastLoadedEditId = '';
  private readonly loadedThumbKeys = new Map<string, string>();
  private readonly objectUrlsToRevoke: string[] = [];

  readonly statusOptions: SaleStatusOption[] = [
    { value: null, label: 'Todas' },
    { value: 'confirmed', label: 'Confirmadas' },
    { value: 'cancelled', label: 'Canceladas' },
  ];

  readonly excelOptions: { value: boolean | null; label: string }[] = [
    { value: null, label: 'Todas' },
    { value: false, label: 'Sin registrar en Excel' },
    { value: true, label: 'Registradas en Excel' },
  ];

  readonly activeFilterLabel = computed(() => {
    const excel = this.store.excelFilter();
    if (excel === false) {
      return 'Sin registrar en Excel';
    }
    if (excel === true) {
      return 'Registradas en Excel';
    }
    const current = this.store.statusFilter();
    if (current === 'confirmed') {
      return 'Ventas confirmadas';
    }
    if (current === 'cancelled') {
      return 'Ventas canceladas';
    }
    return 'Ventas';
  });

  readonly hasCustomFilter = computed(
    () =>
      this.store.statusFilter() !== null ||
      this.store.excelFilter() !== null ||
      this.store.searchQuery().trim().length > 0
  );

  constructor() {
    effect(() => {
      const detail = this.store.expandedDetail();
      if (!detail) {
        this.lastLoadedEditId = '';
        return;
      }
      if (detail.id === this.lastLoadedEditId) {
        return;
      }
      this.lastLoadedEditId = detail.id;
      this.editPrice = detail.sale_price;
      this.editMarketplaceName = detail.marketplace_name_snapshot;
      this.editSellerUserId = detail.seller_user_id || '';
      this.editSoldAtLocal = isoToLocalInput(detail.sold_at);
      this.editLabelUrl = detail.shipping_label_url || '';
      this.editNotes = detail.notes || '';
    });

    effect(() => {
      const detail = this.store.expandedDetail();
      if (!detail) {
        return;
      }
      const existing = this.editorAttachmentUrls();
      for (const att of detail.attachments) {
        if (!att.mime_type.startsWith('image/') || existing[att.id]) {
          continue;
        }
        void this.resolveEditorAttachmentPreview(detail.id, att.id);
      }
    });

    effect(() => {
      const list = this.store.sales();
      for (const sale of list) {
        if (sale.product_cover_photo_id) {
          continue;
        }
        const att =
          this.firstAttachment(sale, 'package_evidence') ??
          this.firstAttachment(sale, 'item_reference');
        if (!att) {
          continue;
        }
        if (this.loadedThumbKeys.get(sale.id) === att.id) {
          continue;
        }
        this.loadedThumbKeys.set(sale.id, att.id);
        void this.resolveFallbackThumb(sale.id, att.id);
      }
    });
  }

  ngOnInit(): void {
    this.store.init();
  }

  ngOnDestroy(): void {
    for (const url of this.objectUrlsToRevoke) {
      URL.revokeObjectURL(url);
    }
    this.objectUrlsToRevoke.length = 0;
  }

  private async resolveFallbackThumb(saleId: string, attachmentId: string): Promise<void> {
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(saleId, attachmentId, false);
      if (resolved.isObjectUrl) {
        this.objectUrlsToRevoke.push(resolved.url);
      }
      this.fallbackThumbUrls.update((prev) => ({ ...prev, [saleId]: resolved.url }));
    } catch {
      // Silencioso: se mantiene el icono de respaldo
    }
  }

  private async resolveEditorAttachmentPreview(saleId: string, attachmentId: string): Promise<void> {
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(saleId, attachmentId, false);
      if (resolved.isObjectUrl) {
        this.objectUrlsToRevoke.push(resolved.url);
      }
      this.editorAttachmentUrls.update((prev) => ({ ...prev, [attachmentId]: resolved.url }));
    } catch {
      // Silencioso
    }
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.filterMenuOpen()) {
      this.filterMenuOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.store.expandedSaleId()) {
      this.store.closeEditor();
    }
  }

  toggleFilterMenu(ev: Event): void {
    ev.stopPropagation();
    this.filterMenuOpen.update((v) => !v);
  }

  selectStatus(status: SaleStatus | null): void {
    this.store.setStatusFilter(status);
    this.filterMenuOpen.set(false);
  }

  selectExcelFilter(value: boolean | null): void {
    this.store.setExcelFilter(value);
    this.filterMenuOpen.set(false);
  }

  openSaleEditor(sale: SaleSummary): void {
    this.store.openEditor(sale.id);
  }

  async saveSaleEdits(ev: Event): Promise<void> {
    ev.preventDefault();
    const detail = this.store.expandedDetail();
    if (!detail || !this.store.canManage()) {
      return;
    }
    const payload: UpdateSaleRequest = {
      sale_price: String(this.editPrice ?? '').trim() || '0.00',
      marketplace_name: this.editMarketplaceName.trim() || undefined,
      seller_user_id: this.editSellerUserId || undefined,
      sold_at: this.editSoldAtLocal ? new Date(this.editSoldAtLocal).toISOString() : undefined,
      shipping_label_url: this.editLabelUrl.trim() || null,
      notes: this.editNotes.trim() || null,
    };
    const ok = await this.store.updateSale(detail.id, payload);
    if (ok) {
      this.store.closeEditor();
    }
  }

  onTouchStart(ev: TouchEvent): void {
    if (window.scrollY > 2 || ev.touches.length !== 1 || this.refreshing()) {
      this.touchStartY = null;
      return;
    }
    this.touchStartY = ev.touches[0].clientY;
  }

  onTouchMove(ev: TouchEvent): void {
    if (this.touchStartY === null || ev.touches.length !== 1) {
      return;
    }
    const delta = ev.touches[0].clientY - this.touchStartY;
    if (delta <= 0) {
      this.pullDistance.set(0);
      return;
    }
    this.pullDistance.set(Math.min(96, Math.round(delta * 0.45)));
  }

  onTouchEnd(): void {
    if (this.touchStartY === null) {
      return;
    }
    const pulled = this.pullDistance();
    this.touchStartY = null;
    this.pullDistance.set(0);
    if (pulled >= this.pullThreshold) {
      this.refreshing.set(true);
      this.store.loadSales();
      setTimeout(() => this.refreshing.set(false), 750);
    }
  }

  firstAttachment(sale: SaleSummary, kind: SaleAttachmentKind): SaleAttachment | null {
    return sale.attachments?.find((a) => a.kind === kind) ?? null;
  }

  hasPrice(sale: SaleSummary): boolean {
    return Number(sale.sale_price || 0) > 0;
  }

  async onUploadAttachment(saleId: string, kind: SaleAttachmentKind, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0];
    input.value = '';
    if (rawFile) {
      const readyFile = rawFile.type.startsWith('image/')
        ? await compressImageForUpload(rawFile)
        : rawFile;
      this.store.uploadAttachment(saleId, kind, readyFile);
    }
  }

  attachmentKindLabel(kind: SaleAttachmentKind): string {
    switch (kind) {
      case 'shipping_label':
        return '🏷️ Etiqueta';
      case 'item_reference':
        return '👕 Prenda';
      case 'package_evidence':
        return '📦 Paquete';
    }
  }

  shipmentStatusLabel(status: ShipmentStatus): string {
    switch (status) {
      case 'awaiting_label':
        return 'Sin etiqueta';
      case 'pending_pack':
        return 'Por empaquetar';
      case 'packed':
        return 'Empaquetado';
      case 'shipped':
        return 'Enviado';
      case 'issue':
        return 'Incidencia';
      case 'cancelled':
        return 'Cancelado';
    }
  }

  shipmentBadgeClass(status: ShipmentStatus): string {
    switch (status) {
      case 'awaiting_label':
        return 'pill-channel';
      case 'pending_pack':
        return 'pill-pending';
      case 'packed':
        return 'pill-packed';
      case 'shipped':
        return 'pill-shipped';
      case 'issue':
      case 'cancelled':
        return 'pill-danger';
    }
  }
}
