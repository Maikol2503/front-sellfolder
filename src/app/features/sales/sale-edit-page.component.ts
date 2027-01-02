import { CommonModule, Location } from '@angular/common';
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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ProductSummary } from '../../core/models/catalog.model';
import {
  SaleAttachment,
  SaleAttachmentKind,
  SaleDetail,
  SaleItemInput,
  SalePriceMode,
  SaleSkuLookupResponse,
  ShipmentStatus,
  UpdateSaleRequest,
} from '../../core/models/commerce.model';
import { SalesService } from '../../core/services/sales.service';
import { ToastService } from '../../core/services/toast.service';
import { splitTotalEvenly, sumItemPrices } from '../../core/utils/bundle-pricing';
import { compressImageForUpload } from '../../core/utils/image-compressor';
import {
  SHIPMENT_STATUS_OPTIONS,
  shipmentBadgeClass,
  shipmentStatusLabel,
} from '../../core/utils/shipment-status';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import { ProductPickerModalComponent } from './product-picker-modal.component';
import { SalesStore } from './sales.store';

interface EditBundleRow {
  key: string;
  productId: string | null;
  folderId: string | null;
  sku: string;
  title: string;
  unitPrice: string;
  coverPhotoId: string | null;
  lookingUp: boolean;
  match: SaleSkuLookupResponse | null;
}

const FALLBACK_CHANNELS = [
  'Vinted',
  'Wallapop',
  'Milanuncios',
  'Vestiaire Collective',
  'Instagram',
  'Tienda física',
];

function isoToLocalInput(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return '';
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
}

@Component({
  selector: 'app-sale-edit-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, SecureImgComponent, ProductPickerModalComponent],
  providers: [SalesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sale-edit-page.component.html',
  styleUrl: './sale-edit-page.component.css',
})
export class SaleEditPageComponent implements OnInit, OnDestroy {
  readonly store = inject(SalesStore);
  private readonly salesService = inject(SalesService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly location = inject(Location);

  readonly attachmentUrls = signal<Record<string, string>>({});
  readonly cancelConfirmSale = signal<SaleDetail | null>(null);
  readonly returnRestoreConfirm = signal<{
    detail: SaleDetail;
    payload: UpdateSaleRequest;
    nextStatus: 'returned' | 'not_collected';
  } | null>(null);
  readonly labelMode = signal<'none' | 'url' | 'file'>('none');
  readonly bundleRows = signal<EditBundleRow[]>([]);
  readonly priceMode = signal<SalePriceMode>('split');
  readonly pickerOpen = signal(false);

  readonly isBundle = computed(() => this.bundleRows().length > 1);
  readonly selectedCatalogProductIds = computed(() => {
    const ids: string[] = [];
    const rows = this.bundleRows();
    if (rows.length > 0) {
      for (const r of rows) {
        if (r.productId) ids.push(r.productId);
      }
    } else {
      const pid = this.store.expandedDetail()?.product_id;
      if (pid) ids.push(pid);
    }
    return ids;
  });
  readonly hasBlockedBundleSku = computed(() =>
    this.bundleRows().some((r) => !!r.match?.has_active_sale && r.match.product_id !== r.productId)
  );

  readonly shipmentStatusOptions = SHIPMENT_STATUS_OPTIONS;

  editSku = '';
  editProductDetail = '';
  editPrice = '';
  editChannelChoice = '';
  editCustomMarketplace = '';
  editSellerUserId = '';
  editSoldAtLocal = '';
  editShipmentStatus: ShipmentStatus = 'pending_pack';
  editLabelUrl = '';
  editNotes = '';

  private bundleRowSeq = 0;
  private readonly bundleSkuTimers = new Map<string, ReturnType<typeof setTimeout>>();

  readonly channelOptions = computed(() => {
    const mps = this.store.marketplaces();
    if (mps.length > 0) {
      return mps.map((m) => ({ value: `id:${m.id}`, label: m.name, code: m.code }));
    }
    return FALLBACK_CHANNELS.map((name) => ({
      value: `name:${name}`,
      label: name,
      code: name.toLowerCase(),
    }));
  });

  private lastLoadedSaleId = '';
  private readonly objectUrlsToRevoke: string[] = [];

  constructor() {
    effect(() => {
      const detail = this.store.expandedDetail();
      if (!detail) {
        this.lastLoadedSaleId = '';
        return;
      }
      if (detail.id === this.lastLoadedSaleId) {
        return;
      }
      this.lastLoadedSaleId = detail.id;
      this.editSku = detail.product_code_snapshot || '';
      this.editProductDetail = detail.product_title_snapshot || '';
      this.editPrice = detail.sale_price;
      this.editSellerUserId = detail.seller_user_id || '';
      this.editSoldAtLocal = isoToLocalInput(detail.sold_at);
      this.editShipmentStatus = detail.shipment_status || 'pending_pack';
      this.editLabelUrl = detail.shipping_label_url || '';
      this.editNotes = detail.notes || '';

      if (detail.items && detail.items.length > 1) {
        const rows: EditBundleRow[] = detail.items.map((it) => ({
          key: `eb-${++this.bundleRowSeq}`,
          productId: it.product_id,
          folderId: it.folder_id,
          sku: it.product_code_snapshot || '',
          title: it.product_title_snapshot || '',
          unitPrice: it.unit_price || '0.00',
          coverPhotoId: it.cover_photo_id || null,
          lookingUp: false,
          match: null,
        }));
        this.bundleRows.set(rows);
        const splitCheck = splitTotalEvenly(detail.sale_price, rows.length);
        const matchesSplit = rows.every((r, idx) => Number(r.unitPrice) === Number(splitCheck[idx]));
        this.priceMode.set(matchesSplit ? 'split' : 'individual');
      } else {
        this.bundleRows.set([]);
        this.priceMode.set('split');
      }

      const hasLabelFiles = detail.attachments.some((a) => a.kind === 'shipping_label');
      if (hasLabelFiles) {
        this.labelMode.set('file');
      } else if (detail.shipping_label_url?.trim()) {
        this.labelMode.set('url');
      } else {
        this.labelMode.set('none');
      }

      const opts = this.channelOptions();
      const rawName = (detail.marketplace_name_snapshot || '').trim();
      if (detail.marketplace_id && opts.some((o) => o.value === `id:${detail.marketplace_id}`)) {
        this.editChannelChoice = `id:${detail.marketplace_id}`;
        this.editCustomMarketplace = '';
      } else if (!rawName || rawName.toLowerCase() === 'sin especificar') {
        this.editChannelChoice = '';
        this.editCustomMarketplace = '';
      } else {
        const matched = opts.find((o) => o.label.toLowerCase() === rawName.toLowerCase());
        if (matched) {
          this.editChannelChoice = matched.value;
          this.editCustomMarketplace = '';
        } else {
          this.editChannelChoice = '__custom__';
          this.editCustomMarketplace = rawName;
        }
      }
    });

    effect(() => {
      const detail = this.store.expandedDetail();
      if (!detail) {
        return;
      }
      const existing = this.attachmentUrls();
      for (const att of detail.attachments) {
        if (!att.mime_type.startsWith('image/') || existing[att.id]) {
          continue;
        }
        void this.resolveAttachmentPreview(detail.id, att.id);
      }
    });
  }

  ngOnInit(): void {
    const saleId = this.route.snapshot.paramMap.get('id');
    if (!saleId) {
      void this.router.navigate(['/sales']);
      return;
    }
    this.store.openEditor(saleId);
  }

  ngOnDestroy(): void {
    for (const t of this.bundleSkuTimers.values()) {
      clearTimeout(t);
    }
    this.bundleSkuTimers.clear();
    for (const url of this.objectUrlsToRevoke) {
      URL.revokeObjectURL(url);
    }
    this.objectUrlsToRevoke.length = 0;
  }

  onProductsPicked(picked: ProductSummary[]): void {
    this.pickerOpen.set(false);
    const alreadyIds = new Set(this.selectedCatalogProductIds());
    const fresh = picked.filter((p) => !alreadyIds.has(p.id));
    if (fresh.length === 0) return;

    const detail = this.store.expandedDetail();
    const toRow = (prod: ProductSummary): EditBundleRow => ({
      key: `eb-${++this.bundleRowSeq}`,
      productId: prod.id,
      folderId: null,
      sku: prod.code || '',
      title: prod.name || '',
      unitPrice: prod.base_price || '',
      coverPhotoId: prod.cover_photo_id,
      lookingUp: false,
      match: {
        found: true,
        sku: prod.code || '',
        product_id: prod.id,
        product_code: prod.code,
        product_title: prod.name,
        product_status: prod.status,
        base_price: prod.base_price,
        cover_photo_id: prod.cover_photo_id,
        has_active_sale: false,
      },
    });

    if (this.bundleRows().length === 0 && detail) {
      const firstRow: EditBundleRow = {
        key: `eb-${++this.bundleRowSeq}`,
        productId: detail.product_id,
        folderId: detail.folder_id,
        sku: this.editSku.trim(),
        title: this.editProductDetail.trim(),
        unitPrice: this.editPrice || '0.00',
        coverPhotoId: detail.product_cover_photo_id,
        lookingUp: false,
        match: null,
      };
      this.bundleRows.set([firstRow, ...fresh.map(toRow)]);
      this.priceMode.set('split');
      return;
    }

    this.bundleRows.update((list) => [...list, ...fresh.map(toRow)]);
    if (this.priceMode() === 'individual') {
      this.recalcEditTotalFromIndividual();
    }
  }

  addBundleRow(): void {
    const detail = this.store.expandedDetail();
    if (this.bundleRows().length === 0 && detail) {
      const firstRow: EditBundleRow = {
        key: `eb-${++this.bundleRowSeq}`,
        productId: detail.product_id,
        folderId: detail.folder_id,
        sku: this.editSku.trim(),
        title: this.editProductDetail.trim(),
        unitPrice: this.editPrice || '0.00',
        coverPhotoId: detail.product_cover_photo_id,
        lookingUp: false,
        match: null,
      };
      const secondRow: EditBundleRow = {
        key: `eb-${++this.bundleRowSeq}`,
        productId: null,
        folderId: null,
        sku: '',
        title: '',
        unitPrice: '',
        coverPhotoId: null,
        lookingUp: false,
        match: null,
      };
      this.bundleRows.set([firstRow, secondRow]);
      this.priceMode.set('split');
      return;
    }
    this.bundleRows.update((list) => [
      ...list,
      {
        key: `eb-${++this.bundleRowSeq}`,
        productId: null,
        folderId: null,
        sku: '',
        title: '',
        unitPrice: '',
        coverPhotoId: null,
        lookingUp: false,
        match: null,
      },
    ]);
  }

  removeBundleRow(key: string): void {
    const t = this.bundleSkuTimers.get(key);
    if (t) {
      clearTimeout(t);
      this.bundleSkuTimers.delete(key);
    }
    const next = this.bundleRows().filter((r) => r.key !== key);
    if (next.length <= 1) {
      if (next.length === 1) {
        this.editSku = next[0].sku;
        this.editProductDetail = next[0].title;
        if (this.priceMode() === 'individual' && next[0].unitPrice) {
          this.editPrice = next[0].unitPrice;
        }
      }
      this.bundleRows.set([]);
      this.priceMode.set('split');
      return;
    }
    this.bundleRows.set(next);
    if (this.priceMode() === 'individual') {
      this.recalcEditTotalFromIndividual();
    }
  }

  onBundleRowSkuChanged(key: string, value: string): void {
    const prev = this.bundleSkuTimers.get(key);
    if (prev) {
      clearTimeout(prev);
      this.bundleSkuTimers.delete(key);
    }
    const cleaned = value.trim();
    this.bundleRows.update((list) =>
      list.map((r) =>
        r.key === key
          ? { ...r, sku: value, productId: null, lookingUp: !!cleaned, match: cleaned ? r.match : null }
          : r
      )
    );
    if (!cleaned) return;
    const timer = setTimeout(() => {
      this.bundleSkuTimers.delete(key);
      this.salesService.lookupSku(cleaned).subscribe({
        next: (res) => {
          this.bundleRows.update((list) =>
            list.map((r) => {
              if (r.key !== key) return r;
              return {
                ...r,
                lookingUp: false,
                match: res,
                productId: res.found ? res.product_id : null,
                coverPhotoId: res.found ? res.cover_photo_id : r.coverPhotoId,
                title: res.found && res.product_title && !r.title.trim() ? res.product_title : r.title,
                unitPrice: res.found && res.base_price && !r.unitPrice.trim() ? res.base_price : r.unitPrice,
              };
            })
          );
          if (this.priceMode() === 'individual') {
            this.recalcEditTotalFromIndividual();
          }
        },
        error: () => {
          this.bundleRows.update((list) =>
            list.map((r) => (r.key === key ? { ...r, lookingUp: false, match: null } : r))
          );
        },
      });
    }, 260);
    this.bundleSkuTimers.set(key, timer);
  }

  setEditPriceMode(mode: SalePriceMode): void {
    if (this.priceMode() === mode) return;
    if (mode === 'individual') {
      const parts = splitTotalEvenly(this.editPrice, this.bundleRows().length);
      this.bundleRows.update((list) =>
        list.map((r, idx) => ({
          ...r,
          unitPrice: r.unitPrice.trim() ? r.unitPrice : parts[idx] || '0.00',
        }))
      );
      this.priceMode.set('individual');
      this.recalcEditTotalFromIndividual();
    } else {
      this.recalcEditTotalFromIndividual();
      this.priceMode.set('split');
    }
  }

  splitPreviewForIndex(idx: number): string {
    const parts = splitTotalEvenly(this.editPrice, this.bundleRows().length);
    return parts[idx] ?? '0.00';
  }

  recalcEditTotalFromIndividual(): void {
    this.editPrice = sumItemPrices(this.bundleRows().map((r) => r.unitPrice));
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.returnRestoreConfirm()) {
      this.returnRestoreConfirm.set(null);
      return;
    }
    if (this.cancelConfirmSale()) {
      this.cancelConfirmSale.set(null);
    }
  }

  shipmentStatusLabel(status: ShipmentStatus): string {
    return shipmentStatusLabel(status);
  }

  shipmentBadgeClass(status: ShipmentStatus): string {
    return shipmentBadgeClass(status);
  }

  goBack(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      void this.router.navigate(['/sales']);
    }
  }

  private async resolveAttachmentPreview(saleId: string, attachmentId: string): Promise<void> {
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(saleId, attachmentId, false);
      if (resolved.isObjectUrl) {
        this.objectUrlsToRevoke.push(resolved.url);
      }
      this.attachmentUrls.update((prev) => ({ ...prev, [attachmentId]: resolved.url }));
    } catch {
      // Silencioso
    }
  }

  productPhotoAttachments(detail: SaleDetail): SaleAttachment[] {
    return detail.attachments.filter(
      (a) => a.kind === 'package_evidence' || a.kind === 'item_reference'
    );
  }

  labelAttachments(detail: SaleDetail): SaleAttachment[] {
    return detail.attachments.filter((a) => a.kind === 'shipping_label');
  }

  selectLabelMode(mode: 'url' | 'file'): void {
    if (mode === 'url') {
      this.labelMode.set('url');
    } else {
      this.editLabelUrl = '';
      this.labelMode.set('file');
    }
  }

  resetLabelMode(): void {
    this.editLabelUrl = '';
    this.labelMode.set('none');
  }

  async onUploadAttachment(saleId: string, kind: SaleAttachmentKind, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0];
    input.value = '';
    if (!rawFile) return;

    let readyFile: File;
    try {
      readyFile = rawFile.type.startsWith('image/')
        ? await compressImageForUpload(rawFile)
        : rawFile;
    } catch {
      this.toast.error('No se pudo preparar la imagen. Prueba con otra foto.');
      return;
    }
    if (kind === 'shipping_label') {
      this.editLabelUrl = '';
      this.labelMode.set('file');
    }
    this.store.uploadAttachment(saleId, kind, readyFile);
  }

  onDeleteLabelAttachment(saleId: string, att: SaleAttachment, remainingCount: number): void {
    this.store.deleteAttachment(saleId, att);
    if (remainingCount <= 1) {
      this.labelMode.set('none');
    }
  }

  async saveSaleEdits(ev: Event): Promise<void> {
    ev.preventDefault();
    const detail = this.store.expandedDetail();
    if (!detail || !this.store.canManage()) {
      return;
    }

    let marketplaceId: string | null = null;
    let marketplaceName: string | null = null;
    if (this.editChannelChoice.startsWith('id:')) {
      marketplaceId = this.editChannelChoice.slice(3);
    } else if (this.editChannelChoice === '__custom__') {
      marketplaceName = this.editCustomMarketplace.trim() || null;
    } else if (this.editChannelChoice.startsWith('name:')) {
      marketplaceName = this.editChannelChoice.slice(5);
    }

    const effectiveLabelUrl =
      this.labelMode() === 'url' ? (this.editLabelUrl.trim() || null) : null;

    const rows = this.bundleRows();
    const editingBundle = rows.length > 1;
    const mode = this.priceMode();
    if (editingBundle && mode === 'individual') {
      this.recalcEditTotalFromIndividual();
    }

    let itemsPayload: SaleItemInput[] | undefined;
    if (editingBundle) {
      const splitParts = splitTotalEvenly(this.editPrice || '0.00', rows.length);
      itemsPayload = rows.map((r, idx) => ({
        sku: r.sku.trim() || null,
        product_id: r.productId,
        folder_id: r.folderId,
        product_title_snapshot: r.title.trim() || null,
        unit_price:
          mode === 'individual'
            ? (String(r.unitPrice || '').trim() || '0.00')
            : splitParts[idx],
      }));
    } else if (detail.items && detail.items.length > 1) {
      // Se redujo un lote a 1 producto
      itemsPayload = [
        {
          sku: this.editSku.trim() || null,
          product_id: detail.product_id,
          folder_id: detail.folder_id,
          product_title_snapshot: this.editProductDetail.trim() || null,
          unit_price: String(this.editPrice ?? '').trim() || '0.00',
        },
      ];
    }

    const payload: UpdateSaleRequest = {
      product_code_snapshot: editingBundle ? undefined : (this.editSku.trim() || null),
      product_title_snapshot: editingBundle ? undefined : (this.editProductDetail.trim() || null),
      items: itemsPayload,
      price_mode: editingBundle ? mode : undefined,
      sale_price: String(this.editPrice ?? '').trim() || '0.00',
      marketplace_id: marketplaceId,
      marketplace_name: marketplaceName,
      seller_user_id: this.editSellerUserId || undefined,
      sold_at: this.editSoldAtLocal ? new Date(this.editSoldAtLocal).toISOString() : undefined,
      shipment_status: this.editShipmentStatus,
      shipping_label_url: effectiveLabelUrl,
      notes: this.editNotes.trim() || null,
    };

    const statusChangedToReturn =
      (this.editShipmentStatus === 'returned' || this.editShipmentStatus === 'not_collected') &&
      this.editShipmentStatus !== detail.shipment_status;

    if (statusChangedToReturn && detail.product_id) {
      this.returnRestoreConfirm.set({
        detail,
        payload,
        nextStatus: this.editShipmentStatus as 'returned' | 'not_collected',
      });
      return;
    }

    await this.commitSaleEdits(detail, payload);
  }

  async confirmReturnRestore(restoreProductAvailable: boolean): Promise<void> {
    const pending = this.returnRestoreConfirm();
    if (!pending) return;
    this.returnRestoreConfirm.set(null);
    await this.commitSaleEdits(pending.detail, {
      ...pending.payload,
      restore_product_available: restoreProductAvailable,
    });
  }

  private async commitSaleEdits(detail: SaleDetail, payload: UpdateSaleRequest): Promise<void> {
    const ok = await this.store.updateSale(detail.id, payload);
    if (ok) {
      if (this.labelMode() !== 'file') {
        for (const att of this.labelAttachments(detail)) {
          this.store.deleteAttachment(detail.id, att);
        }
      }
      this.goBack();
    }
  }

  requestCancelSale(detail: SaleDetail): void {
    this.cancelConfirmSale.set(detail);
  }

  confirmCancelSale(restoreProductAvailable?: boolean): void {
    const sale = this.cancelConfirmSale();
    if (!sale) return;
    this.cancelConfirmSale.set(null);
    this.store.cancelSale(sale, restoreProductAvailable);
    this.goBack();
  }

  deleteCurrentSale(detail: SaleDetail): void {
    this.store.deleteSale(detail);
    this.goBack();
  }
}
