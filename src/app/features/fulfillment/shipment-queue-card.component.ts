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
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import {
  SaleAttachment,
  ShipmentQueueItem,
  ShipmentStatus,
  TenantCarrier,
} from '../../core/models/commerce.model';
import { FulfillmentService } from '../../core/services/fulfillment.service';
import { SalesService } from '../../core/services/sales.service';
import { compressImageForUpload } from '../../core/utils/image-compressor';
import {
  isPostShippingStatus,
  shipmentBadgeClass,
  shipmentStatusLabel,
} from '../../core/utils/shipment-status';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import { FulfillmentQueueStore, ShipmentDraft } from './fulfillment-queue.store';

type PreviewKind = 'none' | 'image' | 'pdf' | 'web';

@Component({
  selector: 'app-shipment-queue-card',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, SecureImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="queue-card">
      <div class="card-main">
      <!-- IZQUIERDA: Acciones arriba + Portada + detalles -->
      <div class="card-details-col">
        @if (canPack() && showPackActions()) {
          <div class="pack-quick-actions">
            @if (item().status === 'packed') {
              <button
                type="button"
                class="btn btn-neutral-action pack-action-btn"
                [disabled]="busy()"
                (click)="changeStatus.emit('pending_pack')"
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="1 4 1 10 7 10" />
                  <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                </svg>
                <span>Por empaquetar</span>
              </button>
            } @else if (item().status === 'shipped') {
              <button
                type="button"
                class="btn btn-neutral-action pack-action-btn"
                [disabled]="busy()"
                (click)="changeStatus.emit('packed')"
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <polyline points="1 4 1 10 7 10" />
                  <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                </svg>
                <span>Volver a empaquetado</span>
              </button>
            }

            @if (item().status !== 'packed' && item().status !== 'shipped') {
              <button
                type="button"
                class="btn btn-neutral-action pack-action-btn"
                [disabled]="busy()"
                (click)="changeStatus.emit('packed')"
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                  <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                  <line x1="12" y1="22.08" x2="12" y2="12" />
                </svg>
                <span>Empaquetado</span>
              </button>
            }

            @if (item().status !== 'shipped') {
              <button
                type="button"
                class="btn btn-neutral-action pack-action-btn"
                [disabled]="busy()"
                (click)="changeStatus.emit('shipped')"
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <rect x="1" y="3" width="15" height="13" rx="1" />
                  <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                  <circle cx="5.5" cy="18.5" r="2.5" />
                  <circle cx="18.5" cy="18.5" r="2.5" />
                </svg>
                <span>Enviado</span>
              </button>
            }
          </div>
        }

        <div class="details-head">
          <div class="thumbs-group">
            @if (item().product_cover_photo_id; as coverId) {
              @if (item().product_id; as pid) {
                <a
                  class="thumb-box thumb-clickable"
                  [routerLink]="['/products', pid]"
                  title="Ver producto"
                >
                  <app-secure-img
                    [photoId]="coverId"
                    variant="thumb"
                    [alt]="item().product_title_snapshot || 'Prenda'"
                  />
                </a>
              } @else {
                <div class="thumb-box" title="Foto de la prenda">
                  <app-secure-img
                    [photoId]="coverId"
                    variant="thumb"
                    [alt]="item().product_title_snapshot || 'Prenda'"
                  />
                </div>
              }
            } @else if (itemRefPhotoUrl(); as refUrl) {
              @if (item().product_id; as pid) {
                <a
                  class="thumb-box thumb-clickable"
                  [routerLink]="['/products', pid]"
                  title="Ver producto"
                >
                  <img [src]="refUrl" alt="Prenda" />
                </a>
              } @else {
                <div
                  class="thumb-box thumb-clickable"
                  (click)="openItemRefPhoto()"
                  title="Foto de la prenda"
                >
                  <img [src]="refUrl" alt="Prenda" />
                </div>
              }
            }

            @if (packagePhotoUrl(); as pkgUrl) {
              @if (item().product_id; as pid) {
                <a
                  class="thumb-box thumb-clickable"
                  [routerLink]="['/products', pid]"
                  title="Ver producto"
                >
                  <img [src]="pkgUrl" alt="Paquete" />
                </a>
              } @else {
                <div
                  class="thumb-box thumb-clickable"
                  (click)="openPackagePhoto()"
                  title="Foto del paquete"
                >
                  <img [src]="pkgUrl" alt="Paquete" />
                </div>
              }
            }

            @if (!item().product_cover_photo_id && !itemRefPhotoUrl() && !packagePhotoUrl()) {
              @if (item().product_id; as pid) {
                <a
                  class="thumb-placeholder thumb-clickable"
                  [routerLink]="['/products', pid]"
                  title="Ver producto"
                >
                  <span>📦</span>
                </a>
              } @else {
                <div class="thumb-placeholder">
                  <span>📦</span>
                </div>
              }
            }
          </div>

          <div class="head-info">
            <div class="card-top">
              @if (item().product_code_snapshot) {
                <span class="sale-code">#{{ item().product_code_snapshot }}</span>
              }
              <span class="pill" [ngClass]="statusBadgeClass(item().status)">
                {{ statusLabel(item().status) }}
              </span>
            </div>

            @if (hasPrice()) {
              <div class="item-price">{{ item().sale_price }} {{ item().currency }}</div>
            }

            @if (item().sale_notes) {
              <p class="sale-note">{{ item().sale_notes }}</p>
            }

            <a
              [routerLink]="['/sales', item().sale_id]"
              class="sale-link-subtle"
              title="Ver venta"
            >
              Ver venta ↗
            </a>
          </div>
        </div>
      </div>

      <!-- DERECHA: Vista previa visual de la etiqueta + botón único Imprimir -->
      <aside class="card-label-col">
        <div class="label-box-head">
          <span class="label-box-title">🏷️ Etiqueta de envío</span>
          @if (primaryLabelAttachment() || item().shipping_label_url) {
            <button
              type="button"
              class="label-print-icon-btn"
              [disabled]="!canPrintLabel()"
              (click)="onPrimaryPrint()"
              title="Imprimir etiqueta"
              aria-label="Imprimir etiqueta"
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 6 2 18 2 18 9" />
                <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                <rect x="6" y="14" width="12" height="8" />
              </svg>
            </button>
          }
        </div>

        <div class="label-preview-stage">
          @if (loadingPreview()) {
            <div class="label-placeholder">Cargando etiqueta...</div>
          } @else if (previewKind() === 'image' && previewImageUrl()) {
            <img
              [src]="previewImageUrl()!"
              class="label-preview-img"
              [alt]="'Etiqueta ' + item().sale_code"
              title="Abrir etiqueta"
              (click)="onOpenLabel()"
            />
          } @else if ((previewKind() === 'pdf' || previewKind() === 'web') && previewFrameUrl()) {
            <iframe
              [src]="previewFrameUrl()!"
              class="label-preview-frame"
              [title]="'Etiqueta ' + item().sale_code"
              loading="lazy"
              referrerpolicy="no-referrer"
            ></iframe>
            <button
              type="button"
              class="label-iframe-open-overlay"
              (click)="onOpenLabel()"
              title="Abrir etiqueta"
              aria-label="Abrir etiqueta"
            ></button>
          } @else {
            <div class="label-placeholder">Sin etiqueta adjunta</div>
          }
        </div>
      </aside>
      </div>
    </article>
  `,
  styles: [`
    .queue-card {
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      padding: 1rem 1.15rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }
    .card-main {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 360px;
      gap: 1.25rem;
      align-items: stretch;
    }
    .pack-quick-actions {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
    }
    .pack-action-btn {
      flex: 1 1 160px;
      min-height: 42px;
      padding: 0.56rem 1rem;
      font-size: 0.87rem;
      gap: 0.48rem;
      border-radius: var(--radius-md);
      justify-content: center;
    }
    .btn-neutral-action {
      background: var(--bg-surface);
      color: var(--text-secondary);
      border: 1px solid var(--border-color);
      font-weight: 600;
    }
    .btn-neutral-action:hover:not(:disabled) {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .card-details-col {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: flex-start;
      gap: 0.72rem;
    }
    .details-head {
      display: flex;
      gap: 0.95rem;
      align-items: flex-start;
    }
    .thumbs-group {
      display: flex;
      gap: 0.45rem;
      flex-shrink: 0;
    }
    .thumb-box, .thumb-placeholder {
      width: 200px;
      height: 250px;
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--bg-media);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.4rem;
      font-weight: 700;
      color: var(--text-muted);
    }
    .thumb-box img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .thumb-clickable {
      cursor: pointer;
      text-decoration: none;
    }
    .head-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.28rem;
    }
    .card-top { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
    .sale-code { font-weight: 800; font-size: 1.55rem; line-height: 1.1; letter-spacing: -0.02em; color: var(--text-primary); }
    .pill { display: inline-flex; align-items: center; padding: 0.16rem 0.56rem; border-radius: var(--radius-pill); font-size: 0.74rem; font-weight: 600; }
    .pill-channel { background: var(--brand-soft); color: var(--brand-on-soft); }
    .pill-printed { background: var(--bg-surface); color: var(--text-secondary); }
    .pill-pending { background: var(--warning-soft); color: var(--warning); }
    .pill-packed { background: var(--selected-bg); color: var(--selected-text); }
    .pill-shipped { background: var(--selected-bg); color: var(--selected-text); }
    .pill-delivered { background: var(--brand-soft); color: var(--brand-on-soft); }
    .pill-completed { background: var(--success-soft); color: var(--success); }
    .pill-warning { background: var(--warning-soft); color: var(--warning); }
    .pill-danger { background: var(--danger-soft); color: var(--danger); }
    .item-price {
      font-size: 0.96rem;
      font-weight: 700;
      color: var(--text-primary);
    }
    .sale-note {
      margin: 0.15rem 0 0;
      font-size: 0.84rem;
      line-height: 1.35;
      color: var(--text-secondary);
      white-space: pre-line;
      word-break: break-word;
    }
    .sale-link-subtle {
      display: inline-flex;
      align-items: center;
      align-self: flex-start;
      margin-top: 0.25rem;
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--text-muted);
      text-decoration: none;
      transition: color 0.14s ease;
    }
    .sale-link-subtle:hover {
      color: var(--brand);
      text-decoration: underline;
    }
    .btn-subtle { background: var(--bg-surface); color: var(--text-primary); }
    .btn-quiet {
      background: var(--bg-surface);
      color: var(--text-primary);
      border: 1px solid var(--border-color);
      font-weight: 600;
    }
    .btn-quiet:hover:not(:disabled) {
      background: var(--bg-hover);
    }
    .btn-quiet-success {
      background: var(--success-soft);
      color: var(--success);
      border: 1px solid var(--success-border);
      font-weight: 600;
    }
    .btn-quiet-success:hover:not(:disabled) {
      filter: brightness(0.97);
    }
    .btn-danger-soft { background: var(--danger-soft); color: var(--danger); }
    .btn-sm { padding: 0.38rem 0.78rem; font-size: 0.8rem; }
    .upload-trigger { background: var(--bg-surface); cursor: pointer; }
    .ctrl-input {
      padding: 0.46rem 0.7rem;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-color);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.84rem;
      outline: none;
      min-width: 160px;
    }
    .ctrl-input:focus { border-color: var(--brand); }
    .ctrl-notes { flex: 1; min-width: 200px; }
    .tracking-link { font-size: 0.82rem; font-weight: 600; color: var(--brand); }

    /* Columna derecha: vista visual simétrica de la etiqueta / QR */
    .card-label-col {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
      background: var(--bg-surface);
      border-radius: var(--radius-md);
      padding: 0.7rem;
    }
    .label-box-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.4rem;
    }
    .label-box-title {
      font-size: 0.78rem;
      font-weight: 700;
      color: var(--text-secondary);
    }
    .label-print-icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-color);
      background: var(--bg-card);
      color: var(--text-primary);
      cursor: pointer;
      flex-shrink: 0;
      transition: background 0.14s ease, color 0.14s ease;
    }
    .label-print-icon-btn:hover:not(:disabled) {
      background: var(--bg-card-hover);
      color: var(--brand);
    }
    .label-print-icon-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .label-preview-stage {
      position: relative;
      flex: 1;
      min-height: 260px;
      max-height: 360px;
      border-radius: var(--radius-sm);
      overflow: hidden;
      background: var(--bg-media);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .label-preview-img {
      width: 100%;
      height: 100%;
      max-height: 360px;
      object-fit: contain;
      display: block;
      cursor: pointer;
      background: var(--bg-surface);
    }
    .label-preview-frame {
      width: 100%;
      height: 300px;
      border: 0;
      display: block;
      background: var(--bg-surface);
    }
    .label-iframe-open-overlay {
      position: absolute;
      inset: 0;
      border: none;
      background: transparent;
      cursor: pointer;
      padding: 0;
    }
    .label-placeholder {
      padding: 1rem;
      text-align: center;
      font-size: 0.8rem;
      color: var(--text-muted);
    }

    @media (max-width: 1180px) and (min-width: 981px) {
      .card-main {
        grid-template-columns: minmax(0, 1fr) 320px;
        gap: 1rem;
      }
      .thumb-box, .thumb-placeholder {
        width: 164px;
        height: 205px;
      }
    }

    @media (max-width: 980px) {
      .queue-card {
        padding: 0.75rem;
        gap: 0.65rem;
      }
      .card-main {
        display: flex;
        flex-direction: column;
        gap: 0.65rem;
      }
      .pack-quick-actions {
        width: 100%;
      }
      .pack-action-btn {
        flex: 1;
      }
      .details-head {
        gap: 0.72rem;
        align-items: center;
      }
      .thumbs-group {
        gap: 0.38rem;
      }
      .thumb-box, .thumb-placeholder {
        width: 104px;
        height: 130px;
      }
      .head-info {
        gap: 0.2rem;
      }
      .sale-code {
        font-size: 1.5rem;
      }
      .pill {
        font-size: 0.68rem;
        padding: 0.1rem 0.44rem;
      }
      .item-price {
        font-size: 0.88rem;
      }
      .sale-note {
        font-size: 0.78rem;
        line-height: 1.3;
      }
      .card-label-col {
        width: 100%;
        padding: 0.5rem;
      }
      .label-preview-stage {
        min-height: 300px;
        max-height: 460px;
      }
      .label-preview-img {
        max-height: 460px;
      }
      .label-preview-frame {
        height: 360px;
      }
    }
  `],
})
export class ShipmentQueueCardComponent implements OnDestroy {
  private readonly salesService = inject(SalesService);
  private readonly fulfillmentService = inject(FulfillmentService);
  private readonly store = inject(FulfillmentQueueStore);
  private readonly sanitizer = inject(DomSanitizer);

  readonly item = input.required<ShipmentQueueItem>();
  readonly draft = input.required<ShipmentDraft>();
  readonly carriers = input<TenantCarrier[]>([]);
  readonly canPack = input(false);
  readonly canPrintLabel = input(false);
  readonly busy = input(false);

  readonly printPrivate = output<SaleAttachment>();
  readonly printExternal = output<void>();
  readonly openAttachment = output<SaleAttachment>();
  readonly uploadEvidence = output<File>();
  readonly saveDetails = output<void>();
  readonly changeStatus = output<ShipmentStatus>();

  readonly primaryLabelAttachment = computed<SaleAttachment | null>(
    () => this.item().attachments.find((a) => a.kind === 'shipping_label') ?? null
  );
  readonly packagePhotoAttachment = computed<SaleAttachment | null>(
    () => this.item().attachments.find((a) => a.kind === 'package_evidence') ?? null
  );
  readonly itemRefPhotoAttachment = computed<SaleAttachment | null>(
    () => this.item().attachments.find((a) => a.kind === 'item_reference') ?? null
  );

  readonly hasPrice = computed(() => Number(this.item().sale_price || 0) > 0);
  readonly showPackActions = computed(() => {
    const st = this.item().status;
    return st === 'shipped' || (!isPostShippingStatus(st) && st !== 'cancelled');
  });
  readonly loadingPreview = signal(false);
  readonly previewKind = signal<PreviewKind>('none');
  readonly previewImageUrl = signal<string | null>(null);
  readonly previewFrameUrl = signal<SafeResourceUrl | null>(null);
  readonly externalOpenUrl = signal<string | null>(null);
  readonly packagePhotoUrl = signal<string | null>(null);
  readonly itemRefPhotoUrl = signal<string | null>(null);

  private objectUrlToRevoke: string | null = null;
  private packageObjectUrl: string | null = null;
  private itemRefObjectUrl: string | null = null;
  private lastPreviewKey = '';
  private lastPackagePhotoKey = '';
  private lastItemRefPhotoKey = '';

  constructor() {
    effect(() => {
      const current = this.item();
      const att = this.primaryLabelAttachment();
      const key = att ? `att:${att.id}` : `url:${current.shipping_label_url || ''}`;
      if (key === this.lastPreviewKey) {
        return;
      }
      this.lastPreviewKey = key;
      void this.loadLabelPreview(current, att);
    });

    effect(() => {
      const current = this.item();
      const pkg = this.packagePhotoAttachment();
      const key = pkg ? `pkg:${pkg.id}` : '';
      if (key === this.lastPackagePhotoKey) {
        return;
      }
      this.lastPackagePhotoKey = key;
      void this.loadSidePhoto(current, pkg, 'package');
    });

    effect(() => {
      const current = this.item();
      const ref = current.product_cover_photo_id ? null : this.itemRefPhotoAttachment();
      const key = ref ? `ref:${ref.id}` : '';
      if (key === this.lastItemRefPhotoKey) {
        return;
      }
      this.lastItemRefPhotoKey = key;
      void this.loadSidePhoto(current, ref, 'item');
    });
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
    if (this.packageObjectUrl) {
      URL.revokeObjectURL(this.packageObjectUrl);
      this.packageObjectUrl = null;
    }
    if (this.itemRefObjectUrl) {
      URL.revokeObjectURL(this.itemRefObjectUrl);
      this.itemRefObjectUrl = null;
    }
  }

  private revokeObjectUrl(): void {
    if (this.objectUrlToRevoke) {
      URL.revokeObjectURL(this.objectUrlToRevoke);
      this.objectUrlToRevoke = null;
    }
  }

  private async loadSidePhoto(
    current: ShipmentQueueItem,
    att: SaleAttachment | null,
    slot: 'package' | 'item'
  ): Promise<void> {
    if (slot === 'package') {
      if (this.packageObjectUrl) {
        URL.revokeObjectURL(this.packageObjectUrl);
        this.packageObjectUrl = null;
      }
      this.packagePhotoUrl.set(null);
    } else {
      if (this.itemRefObjectUrl) {
        URL.revokeObjectURL(this.itemRefObjectUrl);
        this.itemRefObjectUrl = null;
      }
      this.itemRefPhotoUrl.set(null);
    }

    if (!att) {
      return;
    }
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(
        current.sale_id,
        att.id,
        false
      );
      if (slot === 'package') {
        if (resolved.isObjectUrl) {
          this.packageObjectUrl = resolved.url;
        }
        this.packagePhotoUrl.set(resolved.url);
      } else {
        if (resolved.isObjectUrl) {
          this.itemRefObjectUrl = resolved.url;
        }
        this.itemRefPhotoUrl.set(resolved.url);
      }
    } catch {
      // Silencioso
    }
  }

  openPackagePhoto(): void {
    const pkg = this.packagePhotoAttachment();
    if (pkg) {
      this.openAttachment.emit(pkg);
    }
  }

  openItemRefPhoto(): void {
    const ref = this.itemRefPhotoAttachment();
    if (ref) {
      this.openAttachment.emit(ref);
    }
  }

  private async loadLabelPreview(
    current: ShipmentQueueItem,
    att: SaleAttachment | null
  ): Promise<void> {
    this.revokeObjectUrl();
    this.previewImageUrl.set(null);
    this.previewFrameUrl.set(null);
    this.externalOpenUrl.set(null);

    if (att) {
      this.loadingPreview.set(true);
      try {
        const blob = await firstValueFrom(
          this.salesService.getAttachmentBlob(current.sale_id, att.id)
        );
        const rendered = await this.store.renderBlobPreviewImage(blob);
        if (rendered) {
          if (rendered.isObjectUrl) {
            this.objectUrlToRevoke = rendered.url;
          }
          this.externalOpenUrl.set(rendered.url);
          this.previewKind.set('image');
          this.previewImageUrl.set(rendered.url);
        } else {
          this.previewKind.set('none');
        }
      } catch {
        this.previewKind.set('none');
      } finally {
        this.loadingPreview.set(false);
      }
      return;
    }

    const extUrl = current.shipping_label_url?.trim();
    if (extUrl && /^https?:\/\//i.test(extUrl)) {
      this.externalOpenUrl.set(extUrl);
      if (/\.(png|jpe?g|webp)(\?.*)?$/i.test(extUrl)) {
        this.previewKind.set('image');
        this.previewImageUrl.set(extUrl);
        return;
      }
      this.loadingPreview.set(true);
      try {
        const blob = await firstValueFrom(
          this.fulfillmentService.getExternalLabelBlob(current.id)
        );
        const rendered = await this.store.renderBlobPreviewImage(blob);
        if (rendered) {
          if (rendered.isObjectUrl) {
            this.objectUrlToRevoke = rendered.url;
          }
          this.previewKind.set('image');
          this.previewImageUrl.set(rendered.url);
          return;
        }
      } catch {
        // Respaldo iframe si la URL externa es una página web y no un PDF/imagen
      } finally {
        this.loadingPreview.set(false);
      }
      this.previewKind.set('web');
      this.previewFrameUrl.set(
        this.sanitizer.bypassSecurityTrustResourceUrl(extUrl)
      );
      return;
    }

    this.previewKind.set('none');
  }

  onPrimaryPrint(): void {
    if (!this.canPrintLabel()) {
      return;
    }
    const att = this.primaryLabelAttachment();
    if (att) {
      this.printPrivate.emit(att);
    } else if (this.item().shipping_label_url) {
      this.printExternal.emit();
    }
  }

  onOpenLabel(): void {
    const att = this.primaryLabelAttachment();
    if (att) {
      this.openAttachment.emit(att);
      return;
    }
    const extUrl = this.item().shipping_label_url?.trim();
    if (extUrl) {
      window.open(extUrl, '_blank', 'noopener,noreferrer');
    }
  }

  attachmentsByKind(kind: SaleAttachment['kind']): SaleAttachment[] {
    return this.item().attachments.filter((a) => a.kind === kind);
  }

  async onFilePicked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0];
    input.value = '';
    if (rawFile) {
      const readyFile = rawFile.type.startsWith('image/')
        ? await compressImageForUpload(rawFile)
        : rawFile;
      this.uploadEvidence.emit(readyFile);
    }
  }

  statusLabel(status: ShipmentStatus): string {
    return shipmentStatusLabel(status);
  }

  statusBadgeClass(status: ShipmentStatus): string {
    return shipmentBadgeClass(status);
  }
}
