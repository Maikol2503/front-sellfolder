import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ProductSummary } from '../../core/models/catalog.model';
import {
  CreateSaleRequest,
  SaleItemInput,
  SalePriceMode,
  SaleSkuLookupResponse,
  TenantMarketplace,
} from '../../core/models/commerce.model';
import { ToastService } from '../../core/services/toast.service';
import { splitTotalEvenly, sumItemPrices } from '../../core/utils/bundle-pricing';
import { compressImageForUpload } from '../../core/utils/image-compressor';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import { ProductPickerModalComponent } from './product-picker-modal.component';
import { SalesStore, SellerOption } from './sales.store';

export interface CreateSaleSubmitEvent {
  payload: CreateSaleRequest;
  labelFile: File | null;
  itemPhotoFile: File | null;
  packagePhotoFile: File | null;
  extraPhotoFiles: File[];
}

export interface BundleExtraDraft {
  key: string;
  sku: string;
  title: string;
  unitPrice: string;
  lookingUp: boolean;
  match: SaleSkuLookupResponse | null;
  photoFile: File | null;
  photoPreviewUrl: string | null;
}

const FALLBACK_CHANNELS = [
  'Vinted',
  'Wallapop',
  'Milanuncios',
  'Vestiaire Collective',
  'Instagram',
  'Tienda física',
];

function currentLocalDateTimeInput(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

@Component({
  selector: 'app-sale-create-form',
  standalone: true,
  imports: [CommonModule, FormsModule, SecureImgComponent, ProductPickerModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sale-create-form.component.html',
  styleUrl: './sale-create-form.component.css',
})
export class SaleCreateFormComponent implements OnDestroy {
  private readonly store = inject(SalesStore);
  private readonly toast = inject(ToastService);

  readonly marketplaces = input<TenantMarketplace[]>([]);
  readonly sellers = input<SellerOption[]>([]);
  readonly defaultSellerId = input('');
  readonly initialProducts = input<ProductSummary[]>([]);
  readonly saving = input(false);

  readonly submitSale = output<CreateSaleSubmitEvent>();
  readonly cancel = output<void>();

  readonly channelOptions = computed(() => {
    const mps = this.marketplaces();
    if (mps.length > 0) {
      return mps.map((m) => ({ value: `id:${m.id}`, label: m.name, code: m.code }));
    }
    return FALLBACK_CHANNELS.map((name) => ({
      value: `name:${name}`,
      label: name,
      code: name.toLowerCase(),
    }));
  });

  readonly lookingUpSku = signal(false);
  readonly skuMatch = signal<SaleSkuLookupResponse | null>(null);
  readonly photoFile = signal<File | null>(null);
  readonly photoPreviewUrl = signal<string | null>(null);
  readonly labelFile = signal<File | null>(null);
  readonly labelPreviewUrl = signal<string | null>(null);
  readonly labelIsPdf = signal(false);
  readonly labelMode = signal<'none' | 'url' | 'file'>('none');
  readonly extraItems = signal<BundleExtraDraft[]>([]);
  readonly priceMode = signal<SalePriceMode>('split');
  readonly pickerOpen = signal(false);

  readonly isBundle = computed(() => this.extraItems().length > 0);
  readonly totalItemsCount = computed(() => 1 + this.extraItems().length);
  readonly selectedCatalogProductIds = computed(() => {
    const ids: string[] = [];
    const primary = this.skuMatch();
    if (primary?.found && primary.product_id) {
      ids.push(primary.product_id);
    }
    for (const it of this.extraItems()) {
      if (it.match?.found && it.match.product_id) {
        ids.push(it.match.product_id);
      }
    }
    return ids;
  });
  readonly hasAnyBlockedSku = computed(
    () =>
      !!this.skuMatch()?.has_active_sale ||
      this.extraItems().some((it) => !!it.match?.has_active_sale)
  );

  sku = '';
  productDetail = '';
  primaryUnitPrice = '';
  sellerUserId = '';
  channelChoice = 'name:Vinted';
  customMarketplaceName = '';
  salePrice = '';
  soldAtLocal = currentLocalDateTimeInput();
  labelUrl = '';
  notes = '';

  private skuTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly extraSkuTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private extraItemSeq = 0;
  private appliedInitialProducts = false;

  constructor() {
    effect(() => {
      const preselected = this.initialProducts();
      if (!this.appliedInitialProducts && preselected.length > 0) {
        this.appliedInitialProducts = true;
        this.applyPickedProducts(preselected);
      }
    });

    effect(() => {
      const defSeller = this.defaultSellerId();
      if (!this.sellerUserId && defSeller) {
        this.sellerUserId = defSeller;
      }
    });

    effect(() => {
      const opts = this.channelOptions();
      if (opts.length > 0 && this.channelChoice !== '' && this.channelChoice !== '__custom__') {
        const vinted = opts.find(
          (o) => o.code === 'vinted' || o.label.toLowerCase() === 'vinted'
        );
        if (
          this.channelChoice === 'name:Vinted' ||
          !opts.some((o) => o.value === this.channelChoice)
        ) {
          this.channelChoice = (vinted ?? opts[0]).value;
        }
      }
    });
  }

  ngOnDestroy(): void {
    if (this.skuTimer) {
      clearTimeout(this.skuTimer);
    }
    for (const t of this.extraSkuTimers.values()) {
      clearTimeout(t);
    }
    this.extraSkuTimers.clear();
    for (const it of this.extraItems()) {
      if (it.photoPreviewUrl) {
        URL.revokeObjectURL(it.photoPreviewUrl);
      }
    }
    this.revokePhotoPreview();
    this.revokeLabelPreview();
  }

  private revokePhotoPreview(): void {
    const prev = this.photoPreviewUrl();
    if (prev) {
      URL.revokeObjectURL(prev);
      this.photoPreviewUrl.set(null);
    }
  }

  private revokeLabelPreview(): void {
    const prev = this.labelPreviewUrl();
    if (prev) {
      URL.revokeObjectURL(prev);
      this.labelPreviewUrl.set(null);
    }
  }

  onSkuChanged(value: string): void {
    if (this.skuTimer) {
      clearTimeout(this.skuTimer);
    }
    const cleaned = value.trim();
    if (!cleaned) {
      this.skuMatch.set(null);
      this.lookingUpSku.set(false);
      return;
    }
    this.lookingUpSku.set(true);
    this.skuTimer = setTimeout(() => {
      this.store.lookupSku(cleaned).subscribe({
        next: (res) => {
          this.skuMatch.set(res);
          this.lookingUpSku.set(false);
          if (res.found && res.base_price && !this.salePrice) {
            this.salePrice = res.base_price;
          }
          if (res.found && res.product_title && !this.productDetail.trim()) {
            this.productDetail = res.product_title;
          }
        },
        error: () => {
          this.skuMatch.set(null);
          this.lookingUpSku.set(false);
        },
      });
    }, 260);
  }

  async onPickProductPhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0] ?? null;
    input.value = '';
    if (!rawFile) return;

    let file: File;
    try {
      file = rawFile.type.startsWith('image/')
        ? await compressImageForUpload(rawFile)
        : rawFile;
    } catch {
      this.toast.error('No se pudo preparar la imagen. Prueba con otra foto.');
      return;
    }
    this.revokePhotoPreview();
    this.photoFile.set(file);
    this.photoPreviewUrl.set(URL.createObjectURL(file));
  }

  clearProductPhoto(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.revokePhotoPreview();
    this.photoFile.set(null);
  }

  async onPickExtraPhoto(key: string, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0] ?? null;
    input.value = '';
    if (!rawFile) return;

    let file: File;
    try {
      file = rawFile.type.startsWith('image/')
        ? await compressImageForUpload(rawFile)
        : rawFile;
    } catch {
      this.toast.error('No se pudo preparar la imagen. Prueba con otra foto.');
      return;
    }
    const nextUrl = URL.createObjectURL(file);
    this.extraItems.update((list) =>
      list.map((it) => {
        if (it.key !== key) return it;
        if (it.photoPreviewUrl) {
          URL.revokeObjectURL(it.photoPreviewUrl);
        }
        return { ...it, photoFile: file, photoPreviewUrl: nextUrl };
      })
    );
  }

  clearExtraPhoto(key: string, event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.extraItems.update((list) =>
      list.map((it) => {
        if (it.key !== key) return it;
        if (it.photoPreviewUrl) {
          URL.revokeObjectURL(it.photoPreviewUrl);
        }
        return { ...it, photoFile: null, photoPreviewUrl: null };
      })
    );
  }

  selectLabelMode(mode: 'url' | 'file'): void {
    if (mode === 'url') {
      this.revokeLabelPreview();
      this.labelFile.set(null);
      this.labelIsPdf.set(false);
    } else {
      this.labelUrl = '';
    }
    this.labelMode.set(mode);
  }

  resetLabelMode(): void {
    this.labelUrl = '';
    this.revokeLabelPreview();
    this.labelFile.set(null);
    this.labelIsPdf.set(false);
    this.labelMode.set('none');
  }

  async onPickLabelFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0] ?? null;
    input.value = '';
    if (!rawFile) return;

    this.labelUrl = '';
    this.revokeLabelPreview();
    const file = rawFile.type.startsWith('image/')
      ? await compressImageForUpload(rawFile)
      : rawFile;
    this.labelFile.set(file);
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    this.labelIsPdf.set(isPdf);
    if (!isPdf) {
      this.labelPreviewUrl.set(URL.createObjectURL(file));
    }
    this.labelMode.set('file');
  }

  clearLabelFile(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.revokeLabelPreview();
    this.labelFile.set(null);
    this.labelIsPdf.set(false);
    this.labelMode.set('none');
  }

  openProductPicker(): void {
    this.pickerOpen.set(true);
  }

  onProductsPicked(picked: ProductSummary[]): void {
    this.pickerOpen.set(false);
    this.applyPickedProducts(picked);
  }

  private productToMatch(prod: ProductSummary): SaleSkuLookupResponse {
    return {
      found: true,
      sku: prod.code || '',
      product_id: prod.id,
      product_code: prod.code,
      product_title: prod.name,
      product_status: prod.status,
      base_price: prod.base_price,
      cover_photo_id: prod.cover_photo_id,
      has_active_sale: false,
    };
  }

  private applyPickedProducts(picked: ProductSummary[]): void {
    if (picked.length === 0) return;
    const alreadyIds = new Set(this.selectedCatalogProductIds());
    const fresh = picked.filter((p) => !alreadyIds.has(p.id));
    if (fresh.length === 0) return;

    let queue = [...fresh];
    const primaryEmpty =
      !this.sku.trim() && !this.skuMatch()?.found && !this.productDetail.trim() && !this.photoFile();
    if (primaryEmpty) {
      const first = queue.shift()!;
      this.sku = first.code || '';
      this.productDetail = first.name || '';
      this.skuMatch.set(this.productToMatch(first));
      if (first.base_price) {
        this.primaryUnitPrice = first.base_price;
        if (!this.salePrice) {
          this.salePrice = first.base_price;
        }
      }
    }

    if (queue.length > 0) {
      const wasSingle = this.extraItems().length === 0;
      if (wasSingle && this.salePrice && !this.primaryUnitPrice) {
        this.primaryUnitPrice = this.salePrice;
      }
      const additions: BundleExtraDraft[] = queue.map((prod) => ({
        key: `extra-${++this.extraItemSeq}`,
        sku: prod.code || '',
        title: prod.name || '',
        unitPrice: prod.base_price || '',
        lookingUp: false,
        match: this.productToMatch(prod),
        photoFile: null,
        photoPreviewUrl: null,
      }));
      this.extraItems.update((list) => [...list, ...additions]);
      if (this.priceMode() === 'individual') {
        this.recalcTotalFromIndividual();
      }
    }
  }

  addExtraItem(): void {
    const wasSingle = this.extraItems().length === 0;
    const key = `extra-${++this.extraItemSeq}`;
    if (wasSingle && this.salePrice && !this.primaryUnitPrice) {
      this.primaryUnitPrice = this.salePrice;
    }
    this.extraItems.update((list) => [
      ...list,
      {
        key,
        sku: '',
        title: '',
        unitPrice: '',
        lookingUp: false,
        match: null,
        photoFile: null,
        photoPreviewUrl: null,
      },
    ]);
  }

  removeExtraItem(key: string): void {
    const timer = this.extraSkuTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.extraSkuTimers.delete(key);
    }
    const existing = this.extraItems().find((it) => it.key === key);
    if (existing?.photoPreviewUrl) {
      URL.revokeObjectURL(existing.photoPreviewUrl);
    }
    this.extraItems.update((list) => list.filter((it) => it.key !== key));
    if (this.extraItems().length === 0) {
      if (this.priceMode() === 'individual' && this.primaryUnitPrice) {
        this.salePrice = this.primaryUnitPrice;
      }
      this.priceMode.set('split');
    } else if (this.priceMode() === 'individual') {
      this.recalcTotalFromIndividual();
    }
  }

  onExtraSkuChanged(key: string, value: string): void {
    const prevTimer = this.extraSkuTimers.get(key);
    if (prevTimer) {
      clearTimeout(prevTimer);
      this.extraSkuTimers.delete(key);
    }
    const cleaned = value.trim();
    this.extraItems.update((list) =>
      list.map((it) =>
        it.key === key
          ? { ...it, sku: value, lookingUp: !!cleaned, match: cleaned ? it.match : null }
          : it
      )
    );
    if (!cleaned) return;
    const timer = setTimeout(() => {
      this.extraSkuTimers.delete(key);
      this.store.lookupSku(cleaned).subscribe({
        next: (res) => {
          this.extraItems.update((list) =>
            list.map((it) => {
              if (it.key !== key) return it;
              const nextTitle =
                res.found && res.product_title && !it.title.trim()
                  ? res.product_title
                  : it.title;
              const nextPrice =
                res.found && res.base_price && !it.unitPrice.trim()
                  ? res.base_price
                  : it.unitPrice;
              return { ...it, lookingUp: false, match: res, title: nextTitle, unitPrice: nextPrice };
            })
          );
          if (this.priceMode() === 'individual') {
            this.recalcTotalFromIndividual();
          }
        },
        error: () => {
          this.extraItems.update((list) =>
            list.map((it) => (it.key === key ? { ...it, lookingUp: false, match: null } : it))
          );
        },
      });
    }, 260);
    this.extraSkuTimers.set(key, timer);
  }

  setPriceMode(mode: SalePriceMode): void {
    if (this.priceMode() === mode) return;
    if (mode === 'individual') {
      const parts = splitTotalEvenly(this.salePrice, this.totalItemsCount());
      this.primaryUnitPrice = parts[0] || '0.00';
      this.extraItems.update((list) =>
        list.map((it, idx) => ({
          ...it,
          unitPrice: it.unitPrice.trim() ? it.unitPrice : parts[idx + 1] || '0.00',
        }))
      );
      this.priceMode.set('individual');
      this.recalcTotalFromIndividual();
    } else {
      this.recalcTotalFromIndividual();
      this.priceMode.set('split');
    }
  }

  splitPreviewForIndex(index: number): string {
    const parts = splitTotalEvenly(this.salePrice, this.totalItemsCount());
    return parts[index] ?? '0.00';
  }

  recalcTotalFromIndividual(): void {
    const prices = [this.primaryUnitPrice, ...this.extraItems().map((it) => it.unitPrice)];
    this.salePrice = sumItemPrices(prices);
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    const extras = this.extraItems();
    const isBundle = extras.length > 0;
    const mode = this.priceMode();
    if (isBundle && mode === 'individual') {
      this.recalcTotalFromIndividual();
    }
    const salePrice = String(this.salePrice ?? '').trim();

    let marketplaceId: string | null = null;
    let marketplaceName: string | null = null;
    if (this.channelChoice.startsWith('id:')) {
      marketplaceId = this.channelChoice.slice(3);
    } else if (this.channelChoice === '__custom__') {
      marketplaceName = this.customMarketplaceName.trim() || 'Vinted';
    } else if (this.channelChoice.startsWith('name:')) {
      marketplaceName = this.channelChoice.slice(5);
    }

    const soldAtIso = this.soldAtLocal ? new Date(this.soldAtLocal).toISOString() : null;
    const match = this.skuMatch();

    let itemsPayload: SaleItemInput[] | null = null;
    if (isBundle) {
      const splitParts = splitTotalEvenly(salePrice || '0.00', 1 + extras.length);
      itemsPayload = [
        {
          sku: this.sku.trim() || null,
          product_id: match?.found ? match.product_id : null,
          product_title_snapshot: this.productDetail.trim() || null,
          unit_price: mode === 'individual' ? (String(this.primaryUnitPrice || '').trim() || '0.00') : splitParts[0],
        },
        ...extras.map((it, idx) => ({
          sku: it.sku.trim() || null,
          product_id: it.match?.found ? it.match.product_id : null,
          product_title_snapshot: it.title.trim() || null,
          unit_price:
            mode === 'individual'
              ? (String(it.unitPrice || '').trim() || '0.00')
              : splitParts[idx + 1],
        })),
      ];
    }

    this.submitSale.emit({
      payload: {
        sku: this.sku.trim() || null,
        product_id: match?.found ? match.product_id : null,
        product_title_snapshot: isBundle ? null : (this.productDetail.trim() || null),
        items: itemsPayload,
        price_mode: isBundle ? mode : null,
        marketplace_id: marketplaceId,
        marketplace_name: marketplaceName,
        seller_user_id: this.sellerUserId || null,
        sale_price: salePrice || '0.00',
        currency: 'EUR',
        sold_at: soldAtIso,
        shipping_label_url: this.labelMode() === 'url' ? (this.labelUrl.trim() || null) : null,
        notes: this.notes.trim() || null,
      },
      labelFile: this.labelMode() === 'file' ? this.labelFile() : null,
      itemPhotoFile: null,
      packagePhotoFile: this.photoFile(),
      extraPhotoFiles: extras
        .map((it) => it.photoFile)
        .filter((f): f is File => f !== null),
    });
  }
}
