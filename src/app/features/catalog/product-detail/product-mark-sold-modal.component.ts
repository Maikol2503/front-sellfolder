import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import {
  CreateSaleRequest,
  SaleAttachmentKind,
  TenantMarketplace,
} from '../../../core/models/commerce.model';
import { AuthService } from '../../../core/services/auth.service';
import { SalesService } from '../../../core/services/sales.service';
import { TeamService } from '../../../core/services/team.service';
import { compressImageForUpload } from '../../../core/utils/image-compressor';
import { SecureImgComponent } from '../../../shared/components/secure-img/secure-img.component';

export interface MarkSoldSaleSubmitEvent {
  payload: CreateSaleRequest;
  labelFile: File | null;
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
  selector: 'app-product-mark-sold-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, SecureImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sold-backdrop" (click)="close.emit()">
      <form class="sold-modal" (click)="$event.stopPropagation()" (submit)="onSubmit($event)">
        <header class="sold-head">
          <div class="sold-prod-preview">
            <div class="sold-thumb">
              @if (coverPhotoId(); as photoId) {
                <app-secure-img [photoId]="photoId" variant="thumb" [alt]="productTitle() || 'Producto'" />
              } @else {
                <span>📦</span>
              }
            </div>
            <div class="sold-head-copy">
              <h3>Registrar venta</h3>
              <p>
                {{ productCode() ? '#' + productCode() + ' · ' : '' }}
                {{ productTitle() || 'Producto del catálogo' }}
              </p>
            </div>
          </div>
          <button type="button" class="close-btn" (click)="close.emit()" aria-label="Cerrar">✕</button>
        </header>

        <div class="form-grid">
          <label class="field">
            <span>Vendedor (opcional)</span>
            <select class="field-input" name="sellerUserId" [(ngModel)]="sellerUserId">
              <option value="">Sin especificar</option>
              @for (s of sellers(); track s.id) {
                <option [value]="s.id">{{ s.full_name }}</option>
              }
            </select>
          </label>

          <label class="field">
            <span>Lugar de venta (opcional)</span>
            <select class="field-input" name="channelChoice" [(ngModel)]="channelChoice">
              <option value="">Sin especificar</option>
              @for (opt of channelOptions(); track opt.value) {
                <option [value]="opt.value">{{ opt.label }}</option>
              }
              <option value="__custom__">Otro lugar...</option>
            </select>
          </label>

          @if (channelChoice === '__custom__') {
            <label class="field field-wide">
              <span>Nombre del lugar de venta</span>
              <input
                type="text"
                class="field-input"
                name="customChannel"
                [(ngModel)]="customChannel"
                placeholder="Ej. eBay, Depop, Tienda física..."
              />
            </label>
          }

          <label class="field">
            <span>Precio de venta (€) (opcional)</span>
            <input
              type="number"
              step="0.01"
              min="0"
              class="field-input"
              name="salePrice"
              [(ngModel)]="salePrice"
              placeholder="0.00"
            />
          </label>

          <label class="field">
            <span>Fecha de venta</span>
            <input
              type="datetime-local"
              class="field-input"
              name="soldAtLocal"
              [(ngModel)]="soldAtLocal"
            />
          </label>

          <label class="field field-wide">
            <span>URL de etiqueta de envío (opcional)</span>
            <input
              type="url"
              class="field-input"
              name="labelUrl"
              [(ngModel)]="labelUrl"
              (ngModelChange)="labelUrlSignal.set($event)"
              placeholder="https://..."
            />
          </label>

          <div class="field field-wide">
            <span>Etiqueta o foto del paquete (opcional)</span>
            <div class="uploads-strip">
              <label class="upload-pill" [class.has-file]="!!labelFile()">
                <span>🏷️ {{ labelFile() ? labelFile()!.name : 'Foto o PDF de etiqueta' }}</span>
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  (change)="onPickFile($event, 'shipping_label')"
                  hidden
                />
                @if (labelFile()) {
                  <button type="button" class="clear-file" (click)="clearFile($event, 'shipping_label')">✕</button>
                }
              </label>

              <label class="upload-pill" [class.has-file]="!!packagePhotoFile()">
                <span>📦 {{ packagePhotoFile() ? packagePhotoFile()!.name : 'Foto del paquete' }}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  (change)="onPickFile($event, 'package_evidence')"
                  hidden
                />
                @if (packagePhotoFile()) {
                  <button type="button" class="clear-file" (click)="clearFile($event, 'package_evidence')">✕</button>
                }
              </label>
            </div>
          </div>

          <label class="field field-wide">
            <span>Notas (opcional)</span>
            <input
              type="text"
              class="field-input"
              name="notes"
              [(ngModel)]="notes"
              placeholder="Observaciones para ventas o empaquetado..."
            />
          </label>
        </div>

        <div class="fulfillment-hint" [class.is-active]="willActivateFulfillment()">
          @if (willActivateFulfillment()) {
            <span>✓ Con etiqueta adjunta: se activará automáticamente en <strong>Envíos</strong>.</span>
          } @else {
            <span>Sin etiqueta todavía: se guardará en <strong>Ventas</strong> y pasará a Envíos al añadir la etiqueta.</span>
          }
        </div>

        <footer class="sold-footer">
          <button
            type="button"
            class="link-only-sold"
            [disabled]="saving()"
            (click)="markSoldOnly.emit()"
          >
            Solo marcar vendido
          </button>

          <div class="footer-right">
            <button type="button" class="btn btn-secondary btn-sm" [disabled]="saving()" (click)="close.emit()">
              Cancelar
            </button>
            <button type="submit" class="btn btn-primary btn-sm" [disabled]="saving()">
              {{ saving() ? 'Guardando...' : 'Confirmar venta' }}
            </button>
          </div>
        </footer>
      </form>
    </div>
  `,
  styles: [`
    .sold-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(2px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
      z-index: 1250;
    }
    .sold-modal {
      width: 100%;
      max-width: 540px;
      max-height: 92vh;
      overflow-y: auto;
      background: var(--bg-surface);
      border-radius: var(--radius-xl);
      padding: 1.25rem 1.35rem;
      box-shadow: var(--shadow-md);
      display: flex;
      flex-direction: column;
      gap: 0.95rem;
    }
    .sold-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
    }
    .sold-prod-preview {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-width: 0;
    }
    .sold-thumb {
      width: 48px;
      aspect-ratio: 4 / 5;
      border-radius: var(--radius-sm);
      overflow: hidden;
      background: var(--bg-media);
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sold-head-copy h3 {
      margin: 0;
      font-size: 1.08rem;
      font-weight: 700;
      color: var(--text-primary);
    }
    .sold-head-copy p {
      margin: 0.15rem 0 0;
      font-size: 0.83rem;
      color: var(--text-muted);
    }
    .close-btn {
      border: none;
      background: var(--bg-card);
      color: var(--text-secondary);
      width: 32px;
      height: 32px;
      border-radius: var(--radius-pill);
      cursor: pointer;
      flex-shrink: 0;
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.7rem;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.28rem;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--text-secondary);
    }
    .field-wide {
      grid-column: 1 / -1;
    }
    .field-input {
      width: 100%;
      padding: 0.52rem 0.75rem;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-color);
      background: var(--bg-card);
      color: var(--text-primary);
      outline: none;
    }
    .field-input:focus {
      background: var(--bg-surface);
      border-color: var(--brand);
    }
    .uploads-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
    }
    .upload-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.44rem 0.82rem;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      color: var(--text-secondary);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      max-width: 100%;
    }
    .upload-pill.has-file {
      background: var(--selected-bg);
      color: var(--selected-text);
    }
    .clear-file {
      border: none;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font-weight: 700;
      padding: 0 0.15rem;
    }
    .fulfillment-hint {
      padding: 0.55rem 0.8rem;
      border-radius: var(--radius-md);
      background: var(--bg-card);
      color: var(--text-secondary);
      font-size: 0.8rem;
    }
    .fulfillment-hint.is-active {
      background: var(--success-soft);
      color: var(--success);
    }
    .sold-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
      padding-top: 0.25rem;
    }
    .link-only-sold {
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0.25rem 0;
    }
    .link-only-sold:hover:not(:disabled) {
      color: var(--text-primary);
    }
    .footer-right {
      display: flex;
      gap: 0.45rem;
    }
    .btn-sm {
      padding: 0.45rem 0.92rem;
      font-size: 0.83rem;
    }
    @media (max-width: 640px) {
      .form-grid {
        grid-template-columns: 1fr;
      }
    }
  `],
})
export class ProductMarkSoldModalComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly salesService = inject(SalesService);
  private readonly teamService = inject(TeamService);

  readonly productId = input.required<string>();
  readonly folderId = input<string | null>(null);
  readonly productCode = input<string | null>(null);
  readonly productTitle = input<string | null>(null);
  readonly defaultPrice = input<string | null>(null);
  readonly coverPhotoId = input<string | null>(null);
  readonly saving = input(false);

  readonly confirmSale = output<MarkSoldSaleSubmitEvent>();
  readonly markSoldOnly = output<void>();
  readonly close = output<void>();

  readonly marketplaces = signal<TenantMarketplace[]>([]);
  readonly sellers = signal<{ id: string; full_name: string }[]>([]);
  readonly labelFile = signal<File | null>(null);
  readonly packagePhotoFile = signal<File | null>(null);
  readonly labelUrlSignal = signal('');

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

  readonly willActivateFulfillment = computed(
    () => !!this.labelFile() || this.labelUrlSignal().trim().length > 0
  );

  sellerUserId = '';
  channelChoice = 'name:Vinted';
  customChannel = '';
  salePrice = '';
  soldAtLocal = currentLocalDateTimeInput();
  labelUrl = '';
  notes = '';

  ngOnInit(): void {
    const me = this.auth.user();
    if (me) {
      this.sellerUserId = me.id;
      this.sellers.set([{ id: me.id, full_name: me.full_name }]);
    }
    if (this.defaultPrice()) {
      this.salePrice = this.defaultPrice() || '';
    }

    this.salesService.listMarketplaces(true).subscribe({
      next: (res) => {
        this.marketplaces.set(res.items);
        if (res.items.length > 0) {
          const vinted = res.items.find(
            (m) => m.code === 'vinted' || m.name.toLowerCase() === 'vinted'
          );
          this.channelChoice = `id:${(vinted ?? res.items[0]).id}`;
        }
      },
      error: () => {},
    });

    if (this.auth.hasPermission('team:manage')) {
      this.teamService.listMembers(100, 0).subscribe({
        next: (res) => {
          const active = res.items
            .filter((m) => m.is_active)
            .map((m) => ({ id: m.user.id, full_name: m.user.full_name }));
          if (active.length > 0) {
            this.sellers.set(active);
          }
        },
        error: () => {},
      });
    }
  }

  async onPickFile(event: Event, kind: SaleAttachmentKind): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0] ?? null;
    input.value = '';
    const file =
      rawFile && rawFile.type.startsWith('image/')
        ? await compressImageForUpload(rawFile)
        : rawFile;
    if (kind === 'shipping_label') {
      this.labelFile.set(file);
    } else if (kind === 'package_evidence') {
      this.packagePhotoFile.set(file);
    }
  }

  clearFile(event: Event, kind: SaleAttachmentKind): void {
    event.preventDefault();
    event.stopPropagation();
    if (kind === 'shipping_label') {
      this.labelFile.set(null);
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
      marketplaceName = this.customChannel.trim() || 'Vinted';
    } else if (this.channelChoice.startsWith('name:')) {
      marketplaceName = this.channelChoice.slice(5);
    }

    this.confirmSale.emit({
      payload: {
        product_id: this.productId(),
        folder_id: this.folderId(),
        sku: this.productCode(),
        product_title_snapshot: this.productTitle(),
        marketplace_id: marketplaceId,
        marketplace_name: marketplaceName,
        seller_user_id: this.sellerUserId || null,
        sale_price: salePrice || '0.00',
        currency: 'EUR',
        sold_at: this.soldAtLocal ? new Date(this.soldAtLocal).toISOString() : null,
        shipping_label_url: this.labelUrl.trim() || null,
        notes: this.notes.trim() || null,
      },
      labelFile: this.labelFile(),
      packagePhotoFile: this.packagePhotoFile(),
    });
  }
}
