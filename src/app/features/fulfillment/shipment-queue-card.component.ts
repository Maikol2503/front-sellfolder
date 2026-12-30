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
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import { FulfillmentQueueStore, ShipmentDraft } from './fulfillment-queue.store';

type PreviewKind = 'none' | 'image' | 'pdf' | 'web';

@Component({
  selector: 'app-shipment-queue-card',
  standalone: true,
  imports: [CommonModule, FormsModule, SecureImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="queue-card">
      <div class="card-main">
      <!-- IZQUIERDA: Portada + detalles + controles -->
      <div class="card-details-col">
        <div class="details-head">
          <div class="thumbs-group">
            @if (item().product_cover_photo_id; as coverId) {
              <div class="thumb-box" title="Foto de la prenda">
                <app-secure-img
                  [photoId]="coverId"
                  variant="thumb"
                  [alt]="item().product_title_snapshot || 'Prenda'"
                />
              </div>
            } @else if (itemRefPhotoUrl(); as refUrl) {
              <div
                class="thumb-box thumb-clickable"
                (click)="openItemRefPhoto()"
                title="Foto de la prenda"
              >
                <img [src]="refUrl" alt="Prenda" />
              </div>
            }

            @if (packagePhotoUrl(); as pkgUrl) {
              <div
                class="thumb-box thumb-clickable"
                (click)="openPackagePhoto()"
                title="Foto del paquete"
              >
                <img [src]="pkgUrl" alt="Paquete" />
              </div>
            }

            @if (!item().product_cover_photo_id && !itemRefPhotoUrl() && !packagePhotoUrl()) {
              <div class="thumb-placeholder">
                <span>📦</span>
              </div>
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

            @if (item().product_title_snapshot) {
              <div class="item-title">
                {{ item().product_title_snapshot }}
              </div>
            }

            @if (hasPrice() || item().seller_name_snapshot || item().tracking_url) {
              <div class="item-meta">
                @if (hasPrice()) {
                  <span>{{ item().sale_price }} {{ item().currency }}</span>
                }
                @if (hasPrice() && item().seller_name_snapshot) {
                  <span>·</span>
                }
                @if (item().seller_name_snapshot) {
                  <span>{{ item().seller_name_snapshot }}</span>
                }
                @if (item().tracking_url) {
                  @if (hasPrice() || item().seller_name_snapshot) {
                    <span>·</span>
                  }
                  <a
                    [href]="item().tracking_url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="tracking-link"
                  >
                    Seguir ↗
                  </a>
                }
              </div>
            }

            @if (item().sale_notes) {
              <p class="sale-note">{{ item().sale_notes }}</p>
            }

            <button
              type="button"
              class="btn btn-subtle btn-sm details-toggle-btn"
              (click)="detailsOpen.set(!detailsOpen())"
            >
              {{ detailsOpen() ? 'Menos ▴' : 'Detalles ▾' }}
              @if (hasExtraDetails() && !detailsOpen()) {
                <span class="details-alert-dot" aria-hidden="true"></span>
              }
            </button>
          </div>
        </div>

        <!-- Detalles secundarios (plegados por defecto en móvil para no saturar) -->
        <div class="extra-details" [class.is-open]="detailsOpen()">
          <div class="extra-meta">
            <span>Pedido: {{ item().sale_code }}</span>
            <span>·</span>
            <span>Vendido: {{ item().sold_at | date: 'dd/MM HH:mm' }}</span>
          </div>

          <div class="notes-row">
            <input
              type="text"
              class="ctrl-input ctrl-notes"
              [disabled]="!canPack()"
              [(ngModel)]="draft().packer_notes"
              placeholder="Notas del empaquetador (caja, peso, incidencia...)"
            />
            @if (canPack()) {
              <button
                type="button"
                class="btn btn-subtle btn-sm"
                [disabled]="busy()"
                (click)="saveDetails.emit()"
              >
                Guardar datos
              </button>
            }
          </div>

          @if (canPack()) {
            <div class="secondary-status-row">
              @if (item().status !== 'issue' && item().status !== 'shipped') {
                <button
                  type="button"
                  class="btn btn-danger-soft btn-sm"
                  [disabled]="busy()"
                  (click)="changeStatus.emit('issue')"
                >
                  ⚠ Incidencia
                </button>
              }
              @if (item().status !== 'pending_pack' && item().status !== 'cancelled') {
                <button
                  type="button"
                  class="btn btn-subtle btn-sm"
                  [disabled]="busy()"
                  (click)="changeStatus.emit('pending_pack')"
                >
                  ↩ Volver a pendiente
                </button>
              }
            </div>
          }
        </div>
      </div>

      <!-- DERECHA: Vista previa visual de la etiqueta + botón Imprimir directo -->
      <aside class="card-label-col">
        <div class="label-box-head">
          <span class="label-box-title">🏷️ Etiqueta de envío</span>
          <div class="label-head-actions">
            @if (primaryLabelAttachment(); as lblAtt) {
              <button
                type="button"
                class="label-head-print"
                [disabled]="!canPrintLabel()"
                (click)="printPrivate.emit(lblAtt)"
              >
                🖨️ Imprimir
              </button>
              <button
                type="button"
                class="label-open-link"
                (click)="openAttachment.emit(lblAtt)"
              >
                Abrir ↗
              </button>
            } @else if (item().shipping_label_url; as extUrl) {
              <button
                type="button"
                class="label-head-print"
                [disabled]="!canPrintLabel()"
                (click)="printExternal.emit()"
              >
                🖨️ Imprimir
              </button>
              <a
                [href]="extUrl"
                target="_blank"
                rel="external noopener noreferrer"
                class="label-open-link"
              >
                Abrir ↗
              </a>
            }
          </div>
        </div>

        <div class="label-preview-stage">
          @if (loadingPreview()) {
            <div class="label-placeholder">Cargando etiqueta...</div>
          } @else if (previewKind() === 'image' && previewImageUrl()) {
            <img
              [src]="previewImageUrl()!"
              class="label-preview-img"
              [alt]="'Etiqueta ' + item().sale_code"
              (click)="onPrimaryPrint()"
            />
          } @else if ((previewKind() === 'pdf' || previewKind() === 'web') && previewFrameUrl()) {
            <iframe
              [src]="previewFrameUrl()!"
              class="label-preview-frame"
              [title]="'Etiqueta ' + item().sale_code"
              loading="lazy"
              referrerpolicy="no-referrer"
            ></iframe>
          } @else {
            <div class="label-placeholder">Sin etiqueta adjunta</div>
          }
        </div>

        <div class="label-print-actions">
          @if (primaryLabelAttachment(); as lblAtt) {
            <button
              type="button"
              class="btn btn-quiet btn-sm btn-print-full"
              [disabled]="!canPrintLabel()"
              (click)="printPrivate.emit(lblAtt)"
            >
              🖨️ Imprimir etiqueta
            </button>
          } @else if (item().shipping_label_url) {
            <button
              type="button"
              class="btn btn-quiet btn-sm btn-print-full"
              [disabled]="!canPrintLabel()"
              (click)="printExternal.emit()"
            >
              🖨️ Imprimir etiqueta
            </button>
          }
        </div>
      </aside>
      </div>

      <!-- PIE DE TARJETA: Botones de Empaquetado y Enviado abajo del todo (tonos suaves) -->
      @if (canPack() && item().status !== 'shipped') {
        <footer class="card-footer-actions">
          @if (item().status !== 'packed') {
            <button
              type="button"
              class="btn btn-quiet btn-sm footer-action-btn"
              [disabled]="busy()"
              (click)="changeStatus.emit('packed')"
            >
              ✓ Empaquetado
            </button>
          }
          <button
            type="button"
            class="btn btn-quiet-success btn-sm footer-action-btn"
            [disabled]="busy()"
            (click)="changeStatus.emit('shipped')"
          >
            🚚 Enviado
          </button>
        </footer>
      }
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
    .card-footer-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.55rem;
      padding-top: 0.72rem;
      border-top: 1px solid var(--border-subtle);
    }
    .footer-action-btn {
      min-width: 170px;
      flex: 0 1 200px;
      justify-content: center;
    }
    .card-details-col {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 0.85rem;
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
    .pill-shipped { background: var(--success-soft); color: var(--success); }
    .pill-danger { background: var(--danger-soft); color: var(--danger); }
    .item-title { font-weight: 600; color: var(--text-primary); font-size: 0.95rem; }
    .item-meta { display: flex; gap: 0.4rem; flex-wrap: wrap; font-size: 0.8rem; color: var(--text-muted); }
    .sale-note { margin: 0; font-size: 0.83rem; color: var(--text-secondary); }
    .label-actions, .packer-controls, .notes-row, .quick-status-row, .secondary-status-row {
      display: flex;
      gap: 0.45rem;
      flex-wrap: wrap;
      align-items: center;
      margin-top: 0.15rem;
    }
    .extra-details {
      display: flex;
      flex-direction: column;
      gap: 0.52rem;
      padding-top: 0.72rem;
      border-top: 1px solid var(--border-subtle);
    }
    .extra-meta {
      display: flex;
      gap: 0.35rem;
      flex-wrap: wrap;
      font-size: 0.76rem;
      color: var(--text-muted);
    }
    .details-toggle-btn {
      display: none;
      position: relative;
      align-self: flex-start;
      margin-top: 0.25rem;
    }
    .details-alert-dot {
      position: absolute;
      top: -2px;
      right: -2px;
      width: 8px;
      height: 8px;
      border-radius: var(--radius-pill);
      background: var(--file-badge);
      border: 1.5px solid var(--bg-card);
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
    .label-head-actions {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
      flex-shrink: 0;
    }
    .label-head-print {
      display: inline-flex;
      align-items: center;
      gap: 0.28rem;
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--text-primary);
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      border-radius: var(--radius-pill);
      padding: 0.22rem 0.62rem;
      cursor: pointer;
    }
    .label-head-print:hover:not(:disabled) {
      background: var(--bg-card-hover);
      color: var(--brand);
    }
    .label-head-print:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .label-open-link {
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--brand);
      text-decoration: none;
      border: none;
      background: transparent;
      padding: 0;
      cursor: pointer;
    }
    .label-preview-stage {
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
    .label-placeholder {
      padding: 1rem;
      text-align: center;
      font-size: 0.8rem;
      color: var(--text-muted);
    }
    .label-print-actions {
      display: flex;
      gap: 0.4rem;
    }
    .btn-print-full {
      width: 100%;
      justify-content: center;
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
      .card-footer-actions {
        justify-content: stretch;
        padding-top: 0.65rem;
        border-top: 1px solid var(--border-color);
      }
      .footer-action-btn {
        min-width: 0;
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
      .item-title {
        font-size: 0.8rem;
        line-height: 1.25;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .item-meta {
        font-size: 0.72rem;
        gap: 0.3rem;
      }
      .sale-note {
        font-size: 0.74rem;
        line-height: 1.25;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .details-toggle-btn {
        display: inline-flex;
      }
      .extra-details {
        display: none;
        padding-top: 0.45rem;
        border-top: 1px solid var(--border-color);
      }
      .extra-details.is-open {
        display: flex;
      }
      .ctrl-input {
        width: 100%;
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
  readonly hasExtraDetails = computed(
    () =>
      Boolean(this.item().packer_notes?.trim()) ||
      Boolean(this.item().sale_notes?.trim()) ||
      Boolean(this.item().tracking_number?.trim()) ||
      this.item().status === 'issue'
  );
  readonly detailsOpen = signal(false);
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

  statusBadgeClass(status: ShipmentStatus): string {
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
