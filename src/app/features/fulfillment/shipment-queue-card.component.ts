import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';

import {
  SaleAttachment,
  ShipmentQueueItem,
  ShipmentStatus,
  TenantCarrier,
} from '../../core/models/commerce.model';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import { ShipmentDraft } from './fulfillment-queue.store';

@Component({
  selector: 'app-shipment-queue-card',
  standalone: true,
  imports: [CommonModule, FormsModule, SecureImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="queue-card">
      <div class="card-left">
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

      <div class="card-body">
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

        <div class="label-actions">
          @for (att of attachmentsByKind('shipping_label'); track att.id) {
            <button
              type="button"
              class="btn btn-ai btn-sm"
              [disabled]="!canPrintLabel()"
              (click)="printPrivate.emit(att)"
            >
              🖨️ Imprimir etiqueta ({{ att.original_filename }})
            </button>
          }

          @if (item().shipping_label_url) {
            <button
              type="button"
              class="btn btn-ai btn-sm"
              [disabled]="!canPrintLabel()"
              (click)="printExternal.emit()"
            >
              🖨️ Abrir etiqueta externa
            </button>
          }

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
            <label class="btn btn-subtle btn-sm upload-trigger">
              📷 Foto paquete
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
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
    </article>
  `,
  styles: [`
    .queue-card {
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      padding: 0.95rem 1.05rem;
      display: flex;
      gap: 1rem;
      align-items: flex-start;
    }
    .card-left { flex-shrink: 0; }
    .thumb-box, .thumb-placeholder {
      width: 78px;
      height: 98px;
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--bg-media);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.85rem;
      font-weight: 700;
      color: var(--text-muted);
    }
    .card-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.45rem; }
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
    .label-actions, .packer-controls, .notes-row, .quick-status-row { display: flex; gap: 0.45rem; flex-wrap: wrap; align-items: center; margin-top: 0.18rem; }
    .btn-subtle { background: var(--bg-surface); color: var(--text-primary); }
    .btn-success { background: var(--success); color: var(--bg-surface); }
    .btn-danger-soft { background: var(--danger-soft); color: var(--danger); }
    .btn-sm { padding: 0.38rem 0.78rem; font-size: 0.8rem; }
    .upload-trigger { background: var(--bg-surface); }
    .ctrl-input { padding: 0.46rem 0.7rem; border-radius: var(--radius-md); border: 1px solid var(--border-color); background: var(--bg-surface); color: var(--text-primary); font-size: 0.84rem; outline: none; min-width: 170px; }
    .ctrl-input:focus { border-color: var(--brand); }
    .ctrl-notes { flex: 1; min-width: 220px; }
    .tracking-link { font-size: 0.82rem; font-weight: 600; color: var(--brand); }
    @media (max-width: 980px) {
      .queue-card { flex-direction: column; }
      .thumb-box, .thumb-placeholder { width: 64px; height: 80px; }
      .ctrl-input { width: 100%; }
    }
  `],
})
export class ShipmentQueueCardComponent {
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
