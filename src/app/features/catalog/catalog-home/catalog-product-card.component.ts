import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ProductSummary } from '../../../core/models/catalog.model';
import { SecureImgComponent } from '../../../shared/components/secure-img/secure-img.component';

@Component({
  selector: 'app-catalog-product-card',
  standalone: true,
  imports: [RouterLink, SecureImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a
      [routerLink]="selectionMode() ? null : ['/products', item().id]"
      class="product-tile card"
      [class.tile-is-sold]="item().status === 'sold'"
      [class.tile-is-selectable]="selectionMode() && item().status !== 'sold'"
      [class.tile-is-selected]="selectionMode() && selected()"
      [class.tile-is-disabled-pick]="selectionMode() && item().status === 'sold'"
      (click)="onCardClick($event)"
    >
      <div class="tile-media">
        @if (item().cover_photo_id; as coverId) {
          <app-secure-img
            [photoId]="coverId"
            [alt]="item().code ? 'Producto #' + item().code : 'Foto de producto'"
          />
        } @else {
          <div class="media-placeholder">
            <span>Sin fotos aún</span>
          </div>
        }

        <div class="media-top-badges">
          @if (item().taken_by_names?.length) {
            <div
              class="media-takers-overlay"
              [title]="'Apartado por: ' + item().taken_by_names!.join(', ')"
            >
              @for (taker of item().taken_by_names!.slice(0, 3); track taker) {
                <span class="taker-chip">{{ taker }}</span>
              }
              @if (item().taken_by_names!.length > 3) {
                <span class="taker-more-chip">+{{ item().taken_by_names!.length - 3 }}</span>
              }
            </div>
          } @else {
            <span></span>
          }

          @if (selectionMode() && item().status !== 'sold') {
            <span class="select-check-badge" [class.is-checked]="selected()" aria-hidden="true">
              @if (selected()) {
                ✓
              }
            </span>
          } @else if (item().status === 'sold') {
            <span class="sold-badge">VENDIDO</span>
          }
        </div>
      </div>

      <div class="tile-info">
        <div class="tile-row-2">
          @if (item().code) {
            <span class="code-chip">#{{ item().code }}</span>
          }
          @if (item().base_price) {
            <span class="tile-price">{{ item().base_price }} €</span>
          }
          @if (item().size) {
            <span class="size-chip">Talla {{ item().size }}</span>
          }

          @if (item().total_folders_count > 0) {
            <span
              class="folders-indicator"
              [class.has-free]="item().available_folders_count > 0 && item().status !== 'sold'"
            >
              <span class="dot"></span>
              {{ item().available_folders_count }}/{{ item().total_folders_count }} carpetas libres
            </span>
          } @else if (item().loose_photos_count > 0) {
            <span class="loose-indicator">
              {{ item().loose_photos_count }}
              {{ item().loose_photos_count === 1 ? 'foto' : 'fotos' }}
            </span>
          } @else {
            <span class="loose-indicator">Vacío</span>
          }
        </div>
      </div>
    </a>
  `,
  styles: [`
    :host {
      display: block;
      min-width: 0;
    }
    .product-tile {
      overflow: hidden;
      display: flex;
      flex-direction: column;
      border: none;
      box-shadow: none;
      background: var(--bg-card);
      border-radius: var(--radius-lg);
      padding: 0.55rem 0.55rem 0.65rem;
      transition: background 0.14s ease;
    }
    .product-tile:hover {
      background: var(--bg-card-hover);
    }
    .tile-is-sold {
      opacity: 0.78;
    }
    .tile-is-selectable {
      cursor: pointer;
    }
    .tile-is-selected {
      background: var(--selected-bg) !important;
      outline: 2px solid var(--brand);
      outline-offset: -2px;
    }
    .tile-is-disabled-pick {
      opacity: 0.42;
      cursor: not-allowed;
    }
    .select-check-badge {
      width: 24px;
      height: 24px;
      border-radius: 999px;
      border: 2px solid rgba(255, 255, 255, 0.94);
      background: rgba(15, 23, 42, 0.36);
      color: #ffffff;
      font-size: 0.78rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .select-check-badge.is-checked {
      background: var(--brand);
      border-color: var(--brand);
    }
    .tile-media {
      position: relative;
      aspect-ratio: 4 / 5;
      border-radius: 10px;
      background: var(--bg-media);
      overflow: hidden;
    }
    .media-placeholder {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-muted);
      font-size: 0.82rem;
      font-weight: 500;
    }
    .media-top-badges {
      position: absolute;
      top: 0.55rem;
      left: 0.55rem;
      right: 0.55rem;
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.35rem;
      pointer-events: none;
    }
    .media-takers-overlay {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.25rem;
      min-width: 0;
    }
    .code-chip {
      background: var(--bg-surface);
      color: var(--text-secondary);
      padding: 0.12rem 0.45rem;
      border-radius: 5px;
      font-weight: 700;
      flex-shrink: 0;
    }
    .taker-chip {
      max-width: 92px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      background: rgba(15, 23, 42, 0.78);
      backdrop-filter: blur(4px);
      color: var(--bg-surface);
      font-size: 0.68rem;
      font-weight: 600;
      padding: 0.16rem 0.46rem;
      border-radius: 999px;
      line-height: 1.25;
    }
    .taker-more-chip {
      background: var(--warning-soft);
      color: var(--warning);
      font-size: 0.68rem;
      font-weight: 800;
      padding: 0.16rem 0.44rem;
      border-radius: 999px;
      line-height: 1.25;
    }
    .sold-badge {
      background: var(--danger);
      color: var(--bg-surface);
      font-size: 0.68rem;
      font-weight: 800;
      padding: 0.2rem 0.5rem;
      border-radius: 6px;
    }
    .tile-info {
      padding: 0.55rem 0.2rem 0;
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }
    .tile-price {
      font-size: 0.88rem;
      font-weight: 700;
      color: var(--text-primary);
      flex-shrink: 0;
    }
    .tile-row-2 {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.76rem;
    }
    .size-chip {
      background: var(--bg-surface);
      color: var(--text-secondary);
      padding: 0.12rem 0.45rem;
      border-radius: 5px;
      font-weight: 600;
    }
    .folders-indicator {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      color: var(--text-muted);
      font-weight: 600;
    }
    .folders-indicator .dot {
      width: 7px;
      height: 7px;
      border-radius: 999px;
      background: var(--warning);
    }
    .folders-indicator.has-free {
      color: var(--success);
    }
    .folders-indicator.has-free .dot {
      background: var(--success);
    }
    .loose-indicator {
      color: var(--text-muted);
    }
    @media (max-width: 640px) {
      .product-tile {
        padding: 0.4rem 0.4rem 0.5rem;
        border-radius: var(--radius-md);
      }
      .tile-media {
        border-radius: 8px;
      }
      .tile-info {
        padding: 0.42rem 0.1rem 0;
      }
      .tile-row-2 {
        gap: 0.28rem;
        font-size: 0.7rem;
      }
      .code-chip,
      .size-chip {
        padding: 0.1rem 0.35rem;
      }
      .tile-price {
        font-size: 0.8rem;
      }
      .taker-chip,
      .taker-more-chip {
        font-size: 0.62rem;
        padding: 0.12rem 0.36rem;
      }
    }
  `],
})
export class CatalogProductCardComponent {
  readonly item = input.required<ProductSummary>();
  readonly selectionMode = input(false);
  readonly selected = input(false);
  readonly toggleSelect = output<ProductSummary>();

  onCardClick(event: MouseEvent): void {
    if (!this.selectionMode()) return;
    event.preventDefault();
    event.stopPropagation();
    if (this.item().status === 'sold') return;
    this.toggleSelect.emit(this.item());
  }
}
