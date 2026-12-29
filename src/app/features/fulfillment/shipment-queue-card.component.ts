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
      <!-- IZQUIERDA: Portada + detalles + controles + botones -->
      <div class="card-details-col">
        <div class="details-head">
          <div class="thumb-wrap">
            @if (item().product_cover_photo_id; as coverId) {
              <div class="thumb-box">
                <app-secure-img
                  [photoId]="coverId"
                  variant="thumb"
                  [alt]="item().product_title_snapshot || item().sale_code"
                />
              </div>
            } @else {
              <div class="thumb-placeholder">
                <span>{{ item().is_external_product ? 'EXT' : '📦' }}</span>
              </div>
            }
          </div>

          <div class="head-info">
            <div class="card-top">
              <span class="sale-code">{{ item().sale_code }}</span>
              <span class="pill pill-channel">{{ item().marketplace_name_snapshot }}</span>
              <span class="pill" [ngClass]="statusBadgeClass(item().status)">
                {{ statusLabel(item().status) }}
              </span>
              @if (item().label_printed_at) {
                <span class="pill pill-printed">
                  🖨️ Impresa {{ item().label_printed_at | date: 'dd/MM HH:mm' }}
                </span>
              }
            </div>

            <div class="item-title">
              {{ item().product_code_snapshot ? '#' + item().product_code_snapshot + ' · ' : '' }}
              {{ item().product_title_snapshot || 'Artículo sin título' }}
            </div>

            <div class="item-meta">
              <span>Vendedor: {{ item().seller_name_snapshot }}</span>
              <span>·</span>
              <span>{{ item().sale_price }} {{ item().currency }}</span>
              <span>·</span>
              <span>Vendido {{ item().sold_at | date: 'dd/MM HH:mm' }}</span>
            </div>

            @if (item().sale_notes) {
              <p class="sale-note">Nota venta: {{ item().sale_notes }}</p>
            }
          </div>
        </div>

        <div class="label-actions">
          @for (att of attachmentsByKind('item_reference'); track att.id) {
            <button type="button" class="btn btn-subtle btn-sm" (click)="openAttachment.emit(att)">
              👕 Ver foto prenda
            </button>
          }

          @for (att of attachmentsByKind('package_evidence'); track att.id) {
            <button type="button" class="btn btn-subtle btn-sm" (click)="openAttachment.emit(att)">
              📦 Evidencia paquete
            </button>
          }

          @if (canPack()) {
            <label
              class="btn btn-subtle btn-sm upload-trigger"
              title="Abrir cámara para foto del paquete"
            >
              📷 Foto paquete
              <input
                type="file"
                accept="image/*"
                capture="environment"
                (change)="onFilePicked($event)"
                hidden
              />
            </label>
          }
        </div>

        <div class="packer-controls">
          <select class="ctrl-input" [disabled]="!canPack()" [(ngModel)]="draft().carrier_id">
            <option value="">Transportista...</option>
            @for (c of carriers(); track c.id) {
              <option [value]="c.id">{{ c.name }}</option>
            }
          </select>

          <input
            type="text"
            class="ctrl-input"
            [disabled]="!canPack()"
            [(ngModel)]="draft().tracking_number"
            placeholder="Nº de seguimiento / tracking"
          />

          @if (item().tracking_url) {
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
          <div class="quick-status-row">
            @if (item().status !== 'packed' && item().status !== 'shipped') {
              <button
                type="button"
                class="btn btn-primary btn-sm"
                [disabled]="busy()"
                (click)="changeStatus.emit('packed')"
              >
                ✓ Marcar empaquetado
              </button>
            }
            @if (item().status !== 'shipped') {
              <button
                type="button"
                class="btn btn-success btn-sm"
                [disabled]="busy()"
                (click)="changeStatus.emit('shipped')"
              >
                🚚 Marcar enviado
              </button>
            }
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

      <!-- DERECHA: Vista previa visual de la etiqueta + botón Imprimir directo -->
      <aside class="card-label-col">
        <div class="label-box-head">
          <span class="label-box-title">🏷️ Etiqueta de envío</span>
          @if (externalOpenUrl(); as openUrl) {
            <a
              [href]="openUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="label-open-link"
            >
              Abrir ↗
            </a>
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
              class="btn btn-primary btn-sm btn-print-full"
              [disabled]="!canPrintLabel()"
              (click)="printPrivate.emit(lblAtt)"
            >
              🖨️ Imprimir etiqueta
            </button>
          } @else if (item().shipping_label_url) {
            <button
              type="button"
              class="btn btn-primary btn-sm btn-print-full"
              [disabled]="!canPrintLabel()"
              (click)="printExternal.emit()"
            >
              🖨️ Imprimir etiqueta
            </button>
          }
        </div>
      </aside>
    </article>
  `,
  styles: [`
    .queue-card {
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      padding: 0.95rem 1.05rem;
      display: flex;
      gap: 1.1rem;
      align-items: stretch;
    }
    .card-details-col {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }
    .details-head {
      display: flex;
      gap: 0.85rem;
      align-items: flex-start;
    }
    .thumb-wrap {
      flex-shrink: 0;
    }
    .thumb-box, .thumb-placeholder {
      width: 72px;
      height: 90px;
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--bg-media);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--text-muted);
    }
    .head-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.28rem;
    }
    .card-top { display: flex; align-items: center; gap: 0.42rem; flex-wrap: wrap; }
    .sale-code { font-weight: 700; font-size: 0.95rem; color: var(--text-primary); }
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
    .label-actions, .packer-controls, .notes-row, .quick-status-row {
      display: flex;
      gap: 0.45rem;
      flex-wrap: wrap;
      align-items: center;
      margin-top: 0.15rem;
    }
    .btn-subtle { background: var(--bg-surface); color: var(--text-primary); }
    .btn-success { background: var(--success); color: var(--bg-surface); }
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

    /* Columna derecha: vista visual de la etiqueta */
    .card-label-col {
      width: 290px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      background: var(--bg-surface);
      border-radius: var(--radius-md);
      padding: 0.65rem;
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
    .label-open-link {
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--brand);
      text-decoration: none;
    }
    .label-preview-stage {
      flex: 1;
      min-height: 230px;
      max-height: 300px;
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
      max-height: 300px;
      object-fit: contain;
      display: block;
      cursor: pointer;
      background: var(--bg-surface);
    }
    .label-preview-frame {
      width: 100%;
      height: 250px;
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

    @media (max-width: 980px) {
      .queue-card {
        flex-direction: column;
        padding: 0.85rem;
      }
      .thumb-box, .thumb-placeholder {
        width: 60px;
        height: 75px;
      }
      .ctrl-input {
        width: 100%;
      }
      .card-label-col {
        width: 100%;
      }
      .label-preview-stage {
        min-height: 220px;
        max-height: 320px;
      }
      .label-preview-frame {
        height: 260px;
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

  readonly loadingPreview = signal(false);
  readonly previewKind = signal<PreviewKind>('none');
  readonly previewImageUrl = signal<string | null>(null);
  readonly previewFrameUrl = signal<SafeResourceUrl | null>(null);
  readonly externalOpenUrl = signal<string | null>(null);

  private objectUrlToRevoke: string | null = null;
  private lastPreviewKey = '';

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
  }

  ngOnDestroy(): void {
    this.revokeObjectUrl();
  }

  private revokeObjectUrl(): void {
    if (this.objectUrlToRevoke) {
      URL.revokeObjectURL(this.objectUrlToRevoke);
      this.objectUrlToRevoke = null;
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

  onFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      this.uploadEvidence.emit(file);
    }
  }

  statusLabel(status: ShipmentStatus): string {
    switch (status) {
      case 'awaiting_label':
        return 'Sin etiqueta';
      case 'pending_pack':
        return 'Pendiente';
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
