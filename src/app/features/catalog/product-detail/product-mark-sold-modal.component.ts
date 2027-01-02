import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ProductSummary } from '../../../core/models/catalog.model';
import {
  CreateSaleRequest,
  SaleItemInput,
  SalePriceMode,
  SaleSkuLookupResponse,
  TenantMarketplace,
} from '../../../core/models/commerce.model';
import { AuthService } from '../../../core/services/auth.service';
import { SalesService } from '../../../core/services/sales.service';
import { TeamService } from '../../../core/services/team.service';
import { ToastService } from '../../../core/services/toast.service';
import { splitTotalEvenly, sumItemPrices } from '../../../core/utils/bundle-pricing';
import { compressImageForUpload } from '../../../core/utils/image-compressor';
import { SecureImgComponent } from '../../../shared/components/secure-img/secure-img.component';
import { ProductPickerModalComponent } from '../../sales/product-picker-modal.component';

export interface MarkSoldSaleSubmitEvent {
  payload: CreateSaleRequest;
  labelFile: File | null;
  packagePhotoFile: File | null;
  extraPhotoFiles: File[];
}

interface ModalBundleExtra {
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
  selector: 'app-product-mark-sold-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, SecureImgComponent, ProductPickerModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sold-backdrop" (click)="close.emit()">
      <form class="sold-modal" (click)="$event.stopPropagation()" (submit)="onSubmit($event)">
        <header class="sold-head">
          <h3>Registrar venta</h3>
          <button type="button" class="close-btn" (click)="close.emit()" aria-label="Cerrar">✕</button>
        </header>

        <div class="sold-body">
          <!-- 1. Producto(s) (tarjeta unificada para 1 producto o lote) -->
          <section class="form-section">
            <div class="section-head-row">
              <span class="section-title">
                {{ isBundle() ? 'Productos del lote (' + totalItemsCount() + ')' : 'Producto' }}
              </span>
              @if (isBundle()) {
                <span class="bundle-badge">Lote</span>
              }
            </div>

            <div class="bundle-items-list">
              <!-- Producto principal (#1, de la carpeta actual) -->
              <div class="bundle-item-card">
                <div class="bundle-item-media">
                  <div class="bundle-item-thumb">
                    @if (photoPreviewUrl(); as customUrl) {
                      <img [src]="customUrl" class="photo-img" alt="Foto adjunta" />
                      <button
                        type="button"
                        class="thumb-clear-btn"
                        (click)="clearProductPhoto($event)"
                        title="Quitar foto"
                        aria-label="Quitar foto"
                      >
                        ✕
                      </button>
                    } @else if (coverPhotoId(); as coverId) {
                      <app-secure-img
                        [photoId]="coverId"
                        variant="thumb"
                        [alt]="productDetail || 'Producto'"
                      />
                    } @else {
                      <span class="thumb-empty-label">Sin foto</span>
                    }
                  </div>

                  <div class="bundle-thumb-actions">
                    <label class="thumb-icon-btn" title="Hacer foto con la cámara" aria-label="Cámara">
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                        <circle cx="12" cy="13" r="4" />
                      </svg>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        (change)="onPickProductPhoto($event)"
                        hidden
                      />
                    </label>

                    <label class="thumb-icon-btn" title="Elegir de la galería" aria-label="Galería">
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                        <circle cx="8.5" cy="8.5" r="1.5" />
                        <polyline points="21 15 16 10 5 21" />
                      </svg>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        (change)="onPickProductPhoto($event)"
                        hidden
                      />
                    </label>
                  </div>
                </div>

                <div class="bundle-item-fields">
                  <div class="bundle-item-top">
                    <div class="sku-readonly" [class.is-empty]="!productCode()">
                      {{ productCode() ? '#' + productCode() : 'Sin código' }}
                    </div>
                    @if (isBundle() && priceMode() === 'individual') {
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        class="field-input bundle-price-input"
                        name="primaryUnitPrice"
                        [(ngModel)]="primaryUnitPrice"
                        (ngModelChange)="recalcTotalFromIndividual()"
                        placeholder="0.00 €"
                      />
                    } @else if (isBundle()) {
                      <span class="bundle-split-pill">{{ splitPreviewForIndex(0) }} €</span>
                    }
                  </div>

                  <input
                    type="text"
                    class="field-input bundle-title-input"
                    name="productDetail"
                    [(ngModel)]="productDetail"
                    placeholder="Detalle de la prenda / producto"
                  />
                </div>
              </div>

              <!-- Productos adicionales del lote (#2, #3...) -->
              @for (item of extraItems(); track item.key; let idx = $index) {
                <div class="bundle-item-card">
                  <div class="bundle-item-media">
                    <div class="bundle-item-thumb">
                      @if (item.photoPreviewUrl; as customUrl) {
                        <img [src]="customUrl" class="photo-img" alt="Foto" />
                        <button
                          type="button"
                          class="thumb-clear-btn"
                          (click)="clearExtraPhoto(item.key, $event)"
                          title="Quitar foto"
                          aria-label="Quitar foto"
                        >
                          ✕
                        </button>
                      } @else if (item.match?.cover_photo_id; as cid) {
                        <app-secure-img [photoId]="cid" variant="thumb" alt="Foto" />
                      } @else {
                        <span class="thumb-empty-label">Sin foto</span>
                      }
                    </div>
                    <div class="bundle-thumb-actions">
                      <label class="thumb-icon-btn" title="Hacer foto con la cámara" aria-label="Cámara">
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                          <circle cx="12" cy="13" r="4" />
                        </svg>
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          (change)="onPickExtraPhoto(item.key, $event)"
                          hidden
                        />
                      </label>
                      <label class="thumb-icon-btn" title="Elegir de la galería" aria-label="Galería">
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          aria-hidden="true"
                        >
                          <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                          <circle cx="8.5" cy="8.5" r="1.5" />
                          <polyline points="21 15 16 10 5 21" />
                        </svg>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          (change)="onPickExtraPhoto(item.key, $event)"
                          hidden
                        />
                      </label>
                    </div>
                  </div>
                  <div class="bundle-item-fields">
                    <div class="bundle-item-top">
                      <input
                        type="text"
                        class="field-input bundle-sku-input"
                        [name]="'mExtraSku_' + item.key"
                        [ngModel]="item.sku"
                        (ngModelChange)="onExtraSkuChanged(item.key, $event)"
                        placeholder="SKU (opcional)"
                        autocomplete="off"
                      />
                      @if (priceMode() === 'individual') {
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          class="field-input bundle-price-input"
                          [name]="'mExtraPrice_' + item.key"
                          [(ngModel)]="item.unitPrice"
                          (ngModelChange)="recalcTotalFromIndividual()"
                          placeholder="0.00 €"
                        />
                      } @else {
                        <span class="bundle-split-pill">{{ splitPreviewForIndex(idx + 1) }} €</span>
                      }
                      <button
                        type="button"
                        class="bundle-remove-btn"
                        (click)="removeExtraItem(item.key)"
                        aria-label="Quitar del lote"
                      >
                        ✕
                      </button>
                    </div>
                    <input
                      type="text"
                      class="field-input bundle-title-input"
                      [name]="'mExtraTitle_' + item.key"
                      [(ngModel)]="item.title"
                      placeholder="Detalle de la prenda / producto"
                    />
                    @if (item.lookingUp) {
                      <p class="sku-status">Buscando SKU...</p>
                    } @else if (item.match?.found && item.match?.has_active_sale) {
                      <p class="sku-status is-warn">Este producto ya tiene una venta activa.</p>
                    } @else if (item.match?.found) {
                      <p class="sku-status is-ok">
                        {{ item.match?.product_code ? '#' + item.match?.product_code + ' · ' : '' }}{{ item.match?.product_title || 'En catálogo' }}
                      </p>
                    }
                  </div>
                </div>
              }
            </div>

            <div class="product-picker-actions">
              <button type="button" class="picker-catalog-btn" (click)="pickerOpen.set(true)">
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
                <span>Elegir del catálogo</span>
              </button>

              <button type="button" class="add-bundle-btn" (click)="addExtraItem()">
                ＋ Añadir manualmente
              </button>
            </div>
          </section>

          <!-- 2. Datos de la venta -->
          <section class="form-section">
            <span class="section-title">Datos de la venta</span>

            <div class="form-grid">
              <label class="field">
                <span>Vendedor</span>
                <select class="field-input" name="sellerUserId" [(ngModel)]="sellerUserId">
                  <option value="">Sin especificar</option>
                  @for (s of sellers(); track s.id) {
                    <option [value]="s.id">{{ s.full_name }}</option>
                  }
                </select>
              </label>

              <label class="field">
                <span>Dónde se vendió</span>
                <select class="field-input" name="channelChoice" [(ngModel)]="channelChoice">
                  <option value="">Sin especificar</option>
                  @for (opt of channelOptions(); track opt.value) {
                    <option [value]="opt.value">{{ opt.label }}</option>
                  }
                  <option value="__custom__">Otro...</option>
                </select>
              </label>

              @if (channelChoice === '__custom__') {
                <label class="field field-wide">
                  <span>Nombre del lugar</span>
                  <input
                    type="text"
                    class="field-input"
                    name="customChannel"
                    [(ngModel)]="customChannel"
                    placeholder="Ej. eBay, Depop, Feria..."
                  />
                </label>
              }

              @if (isBundle()) {
                <div class="field field-wide">
                  <span>Cómo repartir el precio del lote</span>
                  <div class="price-mode-toggle">
                    <button
                      type="button"
                      class="price-mode-btn"
                      [class.is-active]="priceMode() === 'split'"
                      (click)="setPriceMode('split')"
                    >
                      Dividir total
                    </button>
                    <button
                      type="button"
                      class="price-mode-btn"
                      [class.is-active]="priceMode() === 'individual'"
                      (click)="setPriceMode('individual')"
                    >
                      Precio individual
                    </button>
                  </div>
                </div>
              }

              <label class="field">
                <span>{{ isBundle() ? 'Precio total del lote (€)' : 'Precio (€)' }}</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  class="field-input"
                  name="salePrice"
                  [(ngModel)]="salePrice"
                  [readonly]="isBundle() && priceMode() === 'individual'"
                  placeholder="0.00"
                />
              </label>

              <label class="field">
                <span>Fecha</span>
                <input
                  type="datetime-local"
                  class="field-input"
                  name="soldAtLocal"
                  [(ngModel)]="soldAtLocal"
                />
              </label>
            </div>
          </section>

          <!-- 5. Etiqueta (elegir URL o Foto/PDF) -->
          <section class="form-section">
            <div class="section-head-row">
              <span class="section-title">Etiqueta</span>
              @if (labelMode() !== 'none') {
                <button type="button" class="label-change-btn" (click)="resetLabelMode()">
                  Cambiar
                </button>
              }
            </div>

            @if (labelMode() === 'none') {
              <div class="label-mode-picker">
                <button
                  type="button"
                  class="media-action-btn label-choice-btn"
                  (click)="selectLabelMode('url')"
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
                    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                  </svg>
                  <span>URL de etiqueta</span>
                </button>

                <label class="media-action-btn label-choice-btn">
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
                    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                    <circle cx="8.5" cy="8.5" r="1.5" />
                    <polyline points="21 15 16 10 5 21" />
                  </svg>
                  <span>Foto / PDF</span>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    (change)="onPickLabelFile($event)"
                    hidden
                  />
                </label>
              </div>
            } @else if (labelMode() === 'url') {
              <input
                type="url"
                class="field-input"
                name="labelUrl"
                [(ngModel)]="labelUrl"
                placeholder="URL de etiqueta (https://...)"
              />
            } @else {
              <div class="label-upload-row">
                @if (labelPreviewUrl(); as url) {
                  <div class="label-thumb-wrap">
                    <img [src]="url" class="photo-img" alt="Etiqueta" />
                    <button
                      type="button"
                      class="media-remove-btn"
                      (click)="clearLabelFile($event)"
                      aria-label="Quitar etiqueta"
                    >
                      ✕
                    </button>
                  </div>
                } @else if (labelFile() && labelIsPdf()) {
                  <div class="label-pdf-pill">
                    <span class="pdf-tag">PDF</span>
                    <span>Etiqueta adjunta</span>
                    <button
                      type="button"
                      class="pdf-remove-btn"
                      (click)="clearLabelFile($event)"
                      aria-label="Quitar etiqueta"
                    >
                      ✕
                    </button>
                  </div>
                }
              </div>
            }
          </section>

          <!-- 6. Nota -->
          <section class="form-section">
            <span class="section-title">Nota</span>
            <textarea
              class="field-input note-input"
              name="notes"
              rows="2"
              [(ngModel)]="notes"
              placeholder="Nota opcional..."
            ></textarea>
          </section>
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
            <button type="button" class="btn btn-subtle" [disabled]="saving()" (click)="close.emit()">
              Cancelar
            </button>
            <button type="submit" class="btn btn-primary" [disabled]="saving() || hasAnyBlockedSku()">
              {{ saving() ? 'Guardando...' : 'Guardar' }}
            </button>
          </div>
        </footer>
      </form>
    </div>

    @if (pickerOpen()) {
      <app-product-picker-modal
        [excludeProductIds]="selectedCatalogProductIds()"
        (confirm)="onProductsPicked($event)"
        (close)="pickerOpen.set(false)"
      />
    }
  `,
  styles: [`
    :host {
      display: contents;
    }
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
      max-width: 520px;
      max-height: 90vh;
      max-height: 90dvh;
      overflow: hidden;
      background: var(--bg-surface);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-md);
      display: flex;
      flex-direction: column;
    }
    .sold-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 1rem 1.2rem 0.8rem;
      border-bottom: 1px solid var(--border-subtle);
      flex-shrink: 0;
    }
    .sold-head h3 {
      margin: 0;
      font-size: 1.1rem;
      font-weight: 800;
      color: var(--text-primary);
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
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .sold-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      overflow-x: hidden;
      padding: 0.25rem 1.2rem 0.9rem;
      display: flex;
      flex-direction: column;
      gap: 0;
    }
    .form-section {
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
      padding: 0.9rem 0;
      border-top: 1px solid var(--border-subtle);
      min-width: 0;
    }
    .form-section:first-child {
      padding-top: 0.55rem;
      border-top: none;
    }
    .section-title {
      font-size: 0.72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }
    .sku-readonly {
      font-size: 1.15rem;
      font-weight: 800;
      letter-spacing: -0.01em;
      color: var(--text-primary);
      flex: 1;
    }
    .sku-readonly.is-empty {
      font-size: 0.88rem;
      font-weight: 600;
      color: var(--text-muted);
    }
    .thumb-empty-label {
      font-size: 0.66rem;
      font-weight: 600;
      color: var(--text-muted);
      text-align: center;
      padding: 0 0.2rem;
    }
    .bundle-badge {
      padding: 0.14rem 0.5rem;
      border-radius: var(--radius-pill);
      background: var(--brand-soft);
      color: var(--brand-on-soft);
      font-size: 0.72rem;
      font-weight: 700;
    }
    .bundle-primary-row {
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .bundle-price-input {
      width: 92px;
      flex-shrink: 0;
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .bundle-split-pill {
      padding: 0.32rem 0.58rem;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      border: 1px solid var(--border-color);
      color: var(--text-secondary);
      font-size: 0.76rem;
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .bundle-items-list {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      margin-top: 0.25rem;
    }
    .bundle-item-card {
      display: flex;
      align-items: flex-start;
      gap: 0.65rem;
      padding: 0.6rem;
      border-radius: var(--radius-md);
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
    }
    .bundle-item-media {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.32rem;
      flex-shrink: 0;
    }
    .bundle-item-thumb {
      position: relative;
      width: 62px;
      height: 78px;
      border-radius: var(--radius-sm);
      overflow: hidden;
      background: var(--bg-media);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.76rem;
      font-weight: 700;
      color: var(--text-muted);
      flex-shrink: 0;
    }
    .thumb-clear-btn {
      position: absolute;
      top: 4px;
      right: 4px;
      width: 20px;
      height: 20px;
      border-radius: var(--radius-pill);
      border: none;
      background: rgba(15, 23, 42, 0.72);
      color: var(--text-on-brand);
      font-size: 0.66rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .bundle-thumb-actions {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      width: 62px;
    }
    .thumb-icon-btn {
      flex: 1;
      height: 25px;
      border-radius: var(--radius-sm);
      background: var(--bg-surface);
      color: var(--text-secondary);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: background 0.14s ease, color 0.14s ease;
    }
    .thumb-icon-btn:hover {
      background: var(--bg-card-hover);
      color: var(--brand);
    }
    .bundle-item-fields {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }
    .bundle-item-top {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }
    .bundle-sku-input {
      flex: 1;
      min-width: 0;
      font-weight: 600;
    }
    .bundle-title-input {
      font-size: 0.82rem;
      padding: 0.42rem 0.65rem;
    }
    .bundle-remove-btn {
      width: 28px;
      height: 28px;
      border: none;
      border-radius: var(--radius-pill);
      background: var(--bg-surface);
      color: var(--text-muted);
      cursor: pointer;
      flex-shrink: 0;
    }
    .bundle-remove-btn:hover {
      background: var(--danger-soft);
      color: var(--danger);
    }
    .product-picker-actions {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
      margin-top: 0.15rem;
    }
    .picker-catalog-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.4rem 0.78rem;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-color);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
    }
    .picker-catalog-btn:hover {
      background: var(--bg-card-hover);
      border-color: var(--brand);
      color: var(--brand);
    }
    .add-bundle-btn {
      align-self: flex-start;
      border: none;
      background: transparent;
      color: var(--brand);
      font-size: 0.8rem;
      font-weight: 600;
      padding: 0.22rem 0.1rem;
      cursor: pointer;
    }
    .add-bundle-btn:hover {
      text-decoration: underline;
    }
    .sku-status {
      margin: 0;
      font-size: 0.76rem;
      color: var(--text-muted);
    }
    .sku-status.is-ok { color: var(--success); font-weight: 600; }
    .sku-status.is-warn { color: var(--danger); font-weight: 600; }
    .price-mode-toggle {
      display: flex;
      gap: 0.42rem;
    }
    .price-mode-btn {
      flex: 1;
      padding: 0.44rem 0.7rem;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-color);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
    }
    .price-mode-btn.is-active {
      background: var(--selected-bg);
      color: var(--selected-text);
      border-color: var(--brand);
    }
    .photo-block {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      gap: 0.65rem;
      min-width: 0;
    }
    .photo-actions {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      flex-wrap: wrap;
    }
    .media-action-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.42rem;
      padding: 0.56rem 0.9rem;
      border-radius: var(--radius-md);
      background: var(--bg-card);
      color: var(--text-primary);
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.14s ease, color 0.14s ease;
    }
    .media-action-btn:hover {
      background: var(--bg-card-hover);
      color: var(--brand);
    }
    .media-strip {
      display: flex;
      gap: 0.6rem;
      flex-wrap: wrap;
    }
    .photo-frame {
      position: relative;
      width: 112px;
      aspect-ratio: 4 / 5;
      border-radius: var(--radius-md);
      background: var(--bg-media);
      overflow: hidden;
      flex-shrink: 0;
    }
    .photo-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .media-remove-btn {
      position: absolute;
      top: 6px;
      right: 6px;
      width: 24px;
      height: 24px;
      border-radius: var(--radius-pill);
      border: none;
      background: rgba(15, 23, 42, 0.72);
      color: var(--bg-surface);
      font-size: 0.72rem;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .form-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0.68rem;
      min-width: 0;
    }
    .field {
      display: flex;
      flex-direction: column;
      gap: 0.28rem;
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--text-secondary);
      min-width: 0;
    }
    .field-wide {
      grid-column: 1 / -1;
    }
    .field-input {
      width: 100%;
      max-width: 100%;
      min-width: 0;
      padding: 0.56rem 0.76rem;
      border-radius: var(--radius-md);
      border: 1px solid var(--border-color);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.88rem;
      outline: none;
      -webkit-appearance: none;
      appearance: none;
    }
    .field-input:focus {
      border-color: var(--brand);
    }
    .label-upload-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      min-width: 0;
    }
    .section-head-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .label-change-btn {
      border: none;
      background: transparent;
      color: var(--brand);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0.15rem 0.35rem;
      border-radius: var(--radius-sm);
    }
    .label-change-btn:hover {
      background: var(--brand-soft);
    }
    .label-mode-picker {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }
    .label-choice-btn {
      flex: 1 1 0;
      min-width: 140px;
      border: none;
    }
    .label-file-btn {
      width: 100%;
    }
    .label-thumb-wrap {
      position: relative;
      width: 92px;
      aspect-ratio: 4 / 5;
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--bg-media);
    }
    .label-pdf-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.48rem 0.8rem;
      border-radius: var(--radius-md);
      background: var(--bg-card);
      color: var(--text-primary);
      font-size: 0.84rem;
      font-weight: 600;
    }
    .pdf-tag {
      padding: 0.16rem 0.42rem;
      border-radius: var(--radius-sm);
      background: var(--danger-soft);
      color: var(--danger);
      font-size: 0.72rem;
      font-weight: 800;
    }
    .pdf-remove-btn {
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-weight: 700;
      cursor: pointer;
      padding: 0.1rem 0.2rem;
    }
    .pdf-remove-btn:hover {
      color: var(--danger);
    }
    .note-input {
      resize: vertical;
      min-height: 62px;
      font-family: inherit;
    }
    .sold-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.65rem;
      padding: 0.85rem 1.2rem;
      border-top: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      flex-shrink: 0;
    }
    .link-only-sold {
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-size: 0.8rem;
      font-weight: 600;
      text-decoration: underline;
      cursor: pointer;
      padding: 0.25rem 0;
    }
    .link-only-sold:hover:not(:disabled) {
      color: var(--text-primary);
    }
    .footer-right {
      display: flex;
      gap: 0.5rem;
    }
    .btn-subtle {
      background: var(--bg-card);
      color: var(--text-primary);
    }
    .btn-subtle:hover {
      background: var(--bg-card-hover);
    }
    @media (max-width: 980px) {
      .sold-backdrop {
        align-items: flex-end;
        padding: 0;
      }
      .sold-modal {
        max-width: 100%;
        max-height: 92dvh;
        border-radius: var(--radius-lg) var(--radius-lg) 0 0;
      }
      .sold-head {
        padding: 0.9rem 1rem 0.75rem;
      }
      .sold-body {
        padding: 0.2rem 1rem 0.9rem;
      }
      .photo-actions {
        width: 100%;
      }
      .photo-actions .media-action-btn {
        flex: 1;
        min-width: 110px;
      }
      .form-grid {
        grid-template-columns: 1fr;
      }
      .sold-footer {
        flex-direction: column-reverse;
        align-items: stretch;
        gap: 0.55rem;
        padding: 0.8rem 1rem calc(1rem + env(safe-area-inset-bottom));
      }
      .footer-right {
        display: grid;
        grid-template-columns: 1fr 1.4fr;
        gap: 0.55rem;
      }
      .link-only-sold {
        text-align: center;
      }
    }
  `],
})
export class ProductMarkSoldModalComponent implements OnInit, OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly salesService = inject(SalesService);
  private readonly teamService = inject(TeamService);
  private readonly toast = inject(ToastService);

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
  readonly photoFile = signal<File | null>(null);
  readonly photoPreviewUrl = signal<string | null>(null);
  readonly labelFile = signal<File | null>(null);
  readonly labelPreviewUrl = signal<string | null>(null);
  readonly labelIsPdf = signal(false);
  readonly labelMode = signal<'none' | 'url' | 'file'>('none');
  readonly extraItems = signal<ModalBundleExtra[]>([]);
  readonly priceMode = signal<SalePriceMode>('split');
  readonly pickerOpen = signal(false);

  readonly isBundle = computed(() => this.extraItems().length > 0);
  readonly totalItemsCount = computed(() => 1 + this.extraItems().length);
  readonly selectedCatalogProductIds = computed(() => {
    const ids: string[] = [];
    const pid = this.productId();
    if (pid) ids.push(pid);
    for (const it of this.extraItems()) {
      if (it.match?.found && it.match.product_id) {
        ids.push(it.match.product_id);
      }
    }
    return ids;
  });
  readonly hasAnyBlockedSku = computed(() =>
    this.extraItems().some((it) => !!it.match?.has_active_sale)
  );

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

  productDetail = '';
  primaryUnitPrice = '';
  sellerUserId = '';
  channelChoice = 'name:Vinted';
  customChannel = '';
  salePrice = '';
  soldAtLocal = currentLocalDateTimeInput();
  labelUrl = '';
  notes = '';

  private readonly extraSkuTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private extraSeq = 0;

  ngOnInit(): void {
    this.productDetail = this.productTitle() || '';
    if (this.defaultPrice()) {
      this.salePrice = this.defaultPrice() || '';
    }

    const me = this.auth.user();
    if (me) {
      this.sellerUserId = me.id;
      this.sellers.set([{ id: me.id, full_name: me.full_name }]);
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

  ngOnDestroy(): void {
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

  onProductsPicked(picked: ProductSummary[]): void {
    this.pickerOpen.set(false);
    const alreadyIds = new Set(this.selectedCatalogProductIds());
    const fresh = picked.filter((p) => !alreadyIds.has(p.id));
    if (fresh.length === 0) return;

    const wasSingle = this.extraItems().length === 0;
    if (wasSingle && this.salePrice && !this.primaryUnitPrice) {
      this.primaryUnitPrice = this.salePrice;
    }
    const additions: ModalBundleExtra[] = fresh.map((prod) => ({
      key: `mextra-${++this.extraSeq}`,
      sku: prod.code || '',
      title: prod.name || '',
      unitPrice: prod.base_price || '',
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
      photoFile: null,
      photoPreviewUrl: null,
    }));
    this.extraItems.update((list) => [...list, ...additions]);
    if (this.priceMode() === 'individual') {
      this.recalcTotalFromIndividual();
    }
  }

  addExtraItem(): void {
    const wasSingle = this.extraItems().length === 0;
    const key = `mextra-${++this.extraSeq}`;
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
    const t = this.extraSkuTimers.get(key);
    if (t) {
      clearTimeout(t);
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
    const prev = this.extraSkuTimers.get(key);
    if (prev) {
      clearTimeout(prev);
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
      this.salesService.lookupSku(cleaned).subscribe({
        next: (res) => {
          this.extraItems.update((list) =>
            list.map((it) => {
              if (it.key !== key) return it;
              const nextTitle =
                res.found && res.product_title && !it.title.trim() ? res.product_title : it.title;
              const nextPrice =
                res.found && res.base_price && !it.unitPrice.trim() ? res.base_price : it.unitPrice;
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
    this.salePrice = sumItemPrices([
      this.primaryUnitPrice,
      ...this.extraItems().map((it) => it.unitPrice),
    ]);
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

  async onPickProductPhoto(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0] ?? null;
    input.value = '';
    if (!rawFile) return;

    this.revokePhotoPreview();
    const file = rawFile.type.startsWith('image/')
      ? await compressImageForUpload(rawFile)
      : rawFile;
    this.photoFile.set(file);
    this.photoPreviewUrl.set(URL.createObjectURL(file));
  }

  clearProductPhoto(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
    this.revokePhotoPreview();
    this.photoFile.set(null);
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

  async onPickExtraPhoto(key: string, event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const rawFile = input.files?.[0] ?? null;
    input.value = '';
    if (!rawFile) return;

    let file = rawFile;
    if (rawFile.type.startsWith('image/')) {
      try {
        file = await compressImageForUpload(rawFile);
      } catch {
        this.toast.error('No se pudo procesar la imagen. Prueba con otra foto.');
        return;
      }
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
      marketplaceName = this.customChannel.trim() || 'Vinted';
    } else if (this.channelChoice.startsWith('name:')) {
      marketplaceName = this.channelChoice.slice(5);
    }

    let itemsPayload: SaleItemInput[] | null = null;
    if (isBundle) {
      const splitParts = splitTotalEvenly(salePrice || '0.00', 1 + extras.length);
      itemsPayload = [
        {
          product_id: this.productId(),
          folder_id: this.folderId(),
          sku: this.productCode(),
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

    this.confirmSale.emit({
      payload: {
        product_id: this.productId(),
        folder_id: this.folderId(),
        sku: this.productCode(),
        product_title_snapshot: isBundle ? null : (this.productDetail.trim() || null),
        items: itemsPayload,
        price_mode: isBundle ? mode : null,
        marketplace_id: marketplaceId,
        marketplace_name: marketplaceName,
        seller_user_id: this.sellerUserId || null,
        sale_price: salePrice || '0.00',
        currency: 'EUR',
        sold_at: this.soldAtLocal ? new Date(this.soldAtLocal).toISOString() : null,
        shipping_label_url: this.labelMode() === 'url' ? (this.labelUrl.trim() || null) : null,
        notes: this.notes.trim() || null,
      },
      labelFile: this.labelMode() === 'file' ? this.labelFile() : null,
      packagePhotoFile: this.photoFile(),
      extraPhotoFiles: extras
        .map((it) => it.photoFile)
        .filter((f): f is File => f !== null),
    });
  }
}
