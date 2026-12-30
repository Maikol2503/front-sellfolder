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

import {
  CreateSaleRequest,
  SaleAttachmentKind,
  SaleSkuLookupResponse,
  TenantMarketplace,
} from '../../core/models/commerce.model';
import { compressImageForUpload } from '../../core/utils/image-compressor';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import { SalesStore, SellerOption } from './sales.store';

export interface CreateSaleSubmitEvent {
  payload: CreateSaleRequest;
  labelFile: File | null;
  itemPhotoFile: File | null;
  packagePhotoFile: File | null;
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
  imports: [CommonModule, FormsModule, SecureImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sale-create-form.component.html',
  styleUrl: './sale-create-form.component.css',
})
export class SaleCreateFormComponent implements OnDestroy {
  private readonly store = inject(SalesStore);

  readonly marketplaces = input<TenantMarketplace[]>([]);
  readonly sellers = input<SellerOption[]>([]);
  readonly defaultSellerId = input('');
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
  readonly labelFile = signal<File | null>(null);
  readonly itemPhotoFile = signal<File | null>(null);
  readonly packagePhotoFile = signal<File | null>(null);
  readonly labelPreviewUrl = signal<string | null>(null);
  readonly labelIsPdf = signal(false);
  readonly itemPreviewUrl = signal<string | null>(null);
  readonly packagePreviewUrl = signal<string | null>(null);

  sku = '';
  sellerUserId = '';
  channelChoice = 'name:Vinted';
  customMarketplaceName = '';
  salePrice = '';
  soldAtLocal = currentLocalDateTimeInput();
  externalTitle = '';
  labelUrl = '';
  notes = '';

  private skuTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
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
    this.revokePreview('shipping_label');
    this.revokePreview('item_reference');
    this.revokePreview('package_evidence');
  }

  private revokePreview(kind: SaleAttachmentKind): void {
    const sig =
      kind === 'shipping_label'
        ? this.labelPreviewUrl
        : kind === 'item_reference'
          ? this.itemPreviewUrl
          : this.packagePreviewUrl;
    const prev = sig();
    if (prev) {
      URL.revokeObjectURL(prev);
      sig.set(null);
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
        },
        error: () => {
          this.skuMatch.set(null);
          this.lookingUpSku.set(false);
        },
      });
    }, 260);
  }

  async onPickFile(event: Event, kind: SaleAttachmentKind): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0] ?? null;
    input.value = '';
    this.revokePreview(kind);

    const file =
      rawFile && rawFile.type.startsWith('image/')
        ? await compressImageForUpload(rawFile)
        : rawFile;

    if (kind === 'shipping_label') {
      this.labelFile.set(file);
      const isPdf = Boolean(file && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')));
      this.labelIsPdf.set(isPdf);
      if (file && !isPdf) {
        this.labelPreviewUrl.set(URL.createObjectURL(file));
      }
    } else if (kind === 'item_reference') {
      this.itemPhotoFile.set(file);
      if (file) {
        this.itemPreviewUrl.set(URL.createObjectURL(file));
      }
    } else if (kind === 'package_evidence') {
      this.packagePhotoFile.set(file);
      if (file) {
        this.packagePreviewUrl.set(URL.createObjectURL(file));
      }
    }
  }

  clearFile(event: Event, kind: SaleAttachmentKind): void {
    event.preventDefault();
    event.stopPropagation();
    this.revokePreview(kind);
    if (kind === 'shipping_label') {
      this.labelFile.set(null);
      this.labelIsPdf.set(false);
    } else if (kind === 'item_reference') {
      this.itemPhotoFile.set(null);
    } else if (kind === 'package_evidence') {
      this.packagePhotoFile.set(null);
    }
  }

  onSubmit(event: Event): void {
    event.preventDefault();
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

    this.submitSale.emit({
      payload: {
        sku: this.sku.trim() || null,
        product_id: match?.found ? match.product_id : null,
        product_title_snapshot: !match?.found ? this.externalTitle.trim() || null : null,
        marketplace_id: marketplaceId,
        marketplace_name: marketplaceName,
        seller_user_id: this.sellerUserId || null,
        sale_price: salePrice || '0.00',
        currency: 'EUR',
        sold_at: soldAtIso,
        shipping_label_url: this.labelUrl.trim() || null,
        notes: this.notes.trim() || null,
      },
      labelFile: this.labelFile(),
      itemPhotoFile: this.itemPhotoFile(),
      packagePhotoFile: this.packagePhotoFile(),
    });
  }
}
