import { Component, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { ProductSummary } from '../../../core/models/catalog.model';
import { TeamMember } from '../../../core/models/team.model';
import { AuthService } from '../../../core/services/auth.service';
import { CatalogService, ListProductsQuery } from '../../../core/services/catalog.service';
import { LayoutStateService } from '../../../core/services/layout-state.service';
import { TeamService } from '../../../core/services/team.service';
import { SecureImgComponent } from '../../../shared/components/secure-img/secure-img.component';

type StatusFilter = 'free' | 'mine' | 'published' | 'sold' | 'all';
const PAGE_SIZE = 24;

@Component({
  selector: 'app-catalog-home',
  standalone: true,
  imports: [RouterLink, FormsModule, SecureImgComponent],
  template: `
    <div
      class="catalog-page"
      [class.page-drop-hover]="droppingFiles()"
      (dragover)="onCanvasDragOver($event)"
      (dragleave)="onCanvasDragLeave($event)"
      (drop)="onCanvasDropNewProduct($event)"
    >
      <!-- Parte superior limpia: buscador y filtros siempre en su posición -->
      <div class="top-search-row">
        <div class="sku-search-box">
          <span class="sku-search-icon">🔍</span>
          <input
            type="search"
            class="sku-search-input"
            placeholder="Buscar por código (ej. 1234), título o talla..."
            [value]="layout.skuSearchQuery()"
            (input)="onSkuSearchInput($event)"
          />
          @if (layout.skuSearchQuery()) {
            <button
              type="button"
              class="sku-search-clear"
              (click)="layout.setSkuSearch('')"
              aria-label="Limpiar búsqueda"
            >
              ✕
            </button>
          }
        </div>

        <div class="filters-cluster">
          <div class="segmented-tabs">
            @for (opt of statusOptions; track opt.value) {
              <button
                type="button"
                class="seg-btn"
                [class.seg-active]="statusFilter() === opt.value && !takenByMemberId()"
                (click)="selectFilter(opt.value)"
              >
                {{ opt.label }}
              </button>
            }
          </div>

          @if (auth.hasPermission('can_manage_team') && teamMembers().length > 1) {
            <div class="member-filter-host" (click)="$event.stopPropagation()">
              <button
                type="button"
                class="member-filter-pill"
                [class.is-active]="!!takenByMemberId()"
                [class.is-open]="memberMenuOpen()"
                (click)="toggleMemberMenu()"
                title="Filtrar productos apartados por una persona"
              >
                <svg
                  class="member-pill-icon"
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
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
                <span class="member-pill-label">
                  {{ selectedMemberName() ? 'Apartados por: ' + selectedMemberName() : 'Apartados por' }}
                </span>
                @if (takenByMemberId()) {
                  <span
                    class="member-pill-clear"
                    role="button"
                    tabindex="0"
                    title="Quitar filtro de persona"
                    (click)="clearMemberFilter($event)"
                    (keydown.enter)="clearMemberFilter($event)"
                  >
                    ✕
                  </span>
                } @else {
                  <svg
                    class="member-pill-chevron"
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2.2"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m6 9 6 6 6-6" />
                  </svg>
                }
              </button>

              @if (memberMenuOpen()) {
                <div class="member-popover">
                  <div class="member-popover-head">APARTADOS POR</div>
                  <button
                    type="button"
                    class="member-option"
                    [class.is-selected]="!takenByMemberId()"
                    (click)="onSelectMemberFilter('')"
                  >
                    <span class="member-option-name">Cualquier persona</span>
                    @if (!takenByMemberId()) {
                      <span class="member-option-check">✓</span>
                    }
                  </button>
                  @for (m of teamMembers(); track m.id) {
                    <button
                      type="button"
                      class="member-option"
                      [class.is-selected]="takenByMemberId() === m.user.id"
                      (click)="onSelectMemberFilter(m.user.id)"
                    >
                      <span class="member-option-avatar">{{ memberInitials(m.user.full_name) }}</span>
                      <span class="member-option-name">{{ m.user.full_name }}</span>
                      @if (takenByMemberId() === m.user.id) {
                        <span class="member-option-check">✓</span>
                      }
                    </button>
                  }
                </div>
              }
            </div>
          }
        </div>

        <!-- Etiqueta de filtro activo + botón de filtro compacto (solo en móvil / responsive) -->
        <div class="mobile-active-filter-label">
          {{ activeFilterLabel() }}
        </div>
        <div class="mobile-filter-host" (click)="$event.stopPropagation()">
          <button
            type="button"
            class="mobile-filter-btn"
            [class.has-active]="hasCustomFilter()"
            [class.is-open]="mobileFilterOpen()"
            (click)="toggleMobileFilterMenu()"
            aria-label="Filtros"
            title="Filtros"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <line x1="4" y1="6" x2="20" y2="6" />
              <line x1="7" y1="12" x2="17" y2="12" />
              <line x1="10" y1="18" x2="14" y2="18" />
            </svg>
            @if (hasCustomFilter()) {
              <span class="mobile-filter-dot" aria-hidden="true"></span>
            }
          </button>

          @if (mobileFilterOpen()) {
            <div class="mobile-filter-popover">
              <div class="member-popover-head">FILTRAR POR</div>
              @for (opt of statusOptions; track opt.value) {
                <button
                  type="button"
                  class="member-option"
                  [class.is-selected]="statusFilter() === opt.value && !takenByMemberId()"
                  (click)="selectFilter(opt.value)"
                >
                  <span class="member-option-name">{{ opt.label }}</span>
                  @if (statusFilter() === opt.value && !takenByMemberId()) {
                    <span class="member-option-check">✓</span>
                  }
                </button>
              }

              @if (auth.hasPermission('can_manage_team') && teamMembers().length > 1) {
                <div class="mobile-filter-divider"></div>
                <div class="member-popover-head">APARTADOS POR</div>
                <button
                  type="button"
                  class="member-option"
                  [class.is-selected]="!takenByMemberId()"
                  (click)="onSelectMemberFilter('')"
                >
                  <span class="member-option-name">Cualquier persona</span>
                  @if (!takenByMemberId()) {
                    <span class="member-option-check">✓</span>
                  }
                </button>
                @for (m of teamMembers(); track m.id) {
                  <button
                    type="button"
                    class="member-option"
                    [class.is-selected]="takenByMemberId() === m.user.id"
                    (click)="onSelectMemberFilter(m.user.id)"
                  >
                    <span class="member-option-avatar">{{ memberInitials(m.user.full_name) }}</span>
                    <span class="member-option-name">{{ m.user.full_name }}</span>
                    @if (takenByMemberId() === m.user.id) {
                      <span class="member-option-check">✓</span>
                    }
                  </button>
                }
              }
            </div>
          }
        </div>
      </div>

      @if (catalog.creatingQuickProduct()) {
        <div class="status-banner card">
          ⏳ Creando producto y optimizando tus fotos...
        </div>
      }

      @if (loading() && items().length === 0) {
        <div class="sf-page-loader">
          <span class="sf-spinner sf-spinner-dark sf-spinner-lg"></span>
        </div>
      } @else if (items().length === 0) {
        <div class="empty-state">
          <svg
            class="empty-svg"
            viewBox="0 0 96 96"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <rect
              x="16"
              y="22"
              width="64"
              height="52"
              rx="12"
              stroke="currentColor"
              stroke-width="2.5"
            />
            <circle
              cx="36"
              cy="41"
              r="5.5"
              stroke="currentColor"
              stroke-width="2.5"
            />
            <path
              d="M22 64L39.5 47.5C41.2 45.9 43.8 46 45.4 47.7L55 58L61.5 52C63.2 50.4 65.8 50.5 67.4 52.2L74 59.5"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>

          @if (layout.skuSearchQuery() || statusFilter() !== 'free' || takenByMemberId()) {
            <h2>
              {{
                layout.skuSearchQuery()
                  ? 'Sin resultados para "' + layout.skuSearchQuery() + '"'
                  : takenByMemberId()
                    ? 'Esta persona no tiene productos apartados'
                    : statusFilter() === 'mine'
                      ? 'No tienes apartados pendientes por publicar'
                      : statusFilter() === 'published'
                        ? 'Aún no has marcado ningún producto como publicado'
                        : statusFilter() === 'sold'
                          ? 'No hay productos vendidos'
                          : 'Aún no hay productos'
              }}
            </h2>
            <p>Prueba cambiando el filtro o limpiando la búsqueda.</p>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="resetFilters()"
            >
              Ver disponibles para apartar
            </button>
          } @else {
            <h2>Aún no hay productos disponibles para apartar</h2>
            <p>Arrastra fotos aquí o selecciona un lote de la galería.</p>
            <div class="empty-actions">
              @if (auth.hasPermission('can_create')) {
                <label class="btn btn-primary btn-sm upload-trigger">
                  <span>＋ Agregar producto</span>
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp"
                    (change)="onQuickProductFiles($event)"
                    hidden
                  />
                </label>
              }
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                (click)="statusFilter.set('all')"
              >
                Ver todos
              </button>
            </div>
          }
        </div>
      } @else {
        <div class="cards-grid">
          @for (item of items(); track item.id) {
            <a
              [routerLink]="['/products', item.id]"
              class="product-tile card"
              [class.tile-is-sold]="item.status === 'sold'"
            >
              <div class="tile-media">
                @if (item.cover_photo_id) {
                  <app-secure-img
                    [photoId]="item.cover_photo_id"
                    [alt]="item.code ? 'Producto #' + item.code : 'Foto de producto'"
                  />
                } @else {
                  <div class="media-placeholder">
                    <span>Sin fotos aún</span>
                  </div>
                }

                <div class="media-top-badges">
                  @if (item.taken_by_names?.length) {
                    <div class="media-takers-overlay" [title]="'Apartado por: ' + item.taken_by_names!.join(', ')">
                      @for (taker of item.taken_by_names!.slice(0, 3); track taker) {
                        <span class="taker-chip">{{ taker }}</span>
                      }
                      @if (item.taken_by_names!.length > 3) {
                        <span class="taker-more-chip">+{{ item.taken_by_names!.length - 3 }}</span>
                      }
                    </div>
                  } @else {
                    <span></span>
                  }

                  @if (item.status === 'sold') {
                    <span class="sold-badge">VENDIDO</span>
                  }
                </div>
              </div>

              <div class="tile-info">
                <div class="tile-row-2">
                  @if (item.code) {
                    <span class="code-chip">#{{ item.code }}</span>
                  }
                  @if (item.base_price) {
                    <span class="tile-price">{{ item.base_price }} €</span>
                  }
                  @if (item.size) {
                    <span class="size-chip">Talla {{ item.size }}</span>
                  }

                  @if (item.total_folders_count > 0) {
                    <span
                      class="folders-indicator"
                      [class.has-free]="item.available_folders_count > 0 && item.status !== 'sold'"
                    >
                      <span class="dot"></span>
                      {{ item.available_folders_count }}/{{ item.total_folders_count }} carpetas libres
                    </span>
                  } @else if (item.loose_photos_count > 0) {
                    <span class="loose-indicator">
                      {{ item.loose_photos_count }}
                      {{ item.loose_photos_count === 1 ? 'foto' : 'fotos' }}
                    </span>
                  } @else {
                    <span class="loose-indicator">Vacío</span>
                  }
                </div>
              </div>
            </a>
          }
        </div>

        @if (hasMore()) {
          <div class="more-bar">
            <button
              type="button"
              class="btn btn-secondary"
              (click)="loadMore()"
              [disabled]="loadingMore()"
            >
              @if (loadingMore()) {
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
              }
              <span>{{ loadingMore() ? 'Cargando...' : 'Cargar más productos' }}</span>
            </button>
          </div>
        }
      }

      <!-- Botón flotante '+' abajo a la derecha minimalista (solo en móvil / responsive) -->
      @if (auth.hasPermission('can_create')) {
        <label
          class="mobile-sf-fab"
          aria-label="Nuevo producto"
          title="Nuevo producto"
        >
          <span>＋</span>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp"
            (change)="onQuickProductFiles($event)"
            hidden
          />
        </label>
      }
    </div>
  `,
  styles: [`
    .catalog-page {
      min-height: calc(100vh - 100px);
      max-width: 1320px;
      width: 100%;
      margin: 0 auto;
      border-radius: 16px;
      transition: outline 0.15s ease, background 0.15s ease;
    }
    .page-drop-hover {
      background: var(--brand-soft);
      outline: 2px dashed var(--brand);
      outline-offset: 8px;
    }

    .top-search-row {
      margin-bottom: 1.35rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .filters-cluster {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .segmented-tabs {
      display: inline-flex;
      flex-wrap: wrap;
      background: var(--bg-subtle);
      padding: 0.22rem;
      border-radius: var(--radius-pill);
      gap: 0.12rem;
    }
    .member-filter-host {
      position: relative;
      display: inline-flex;
    }
    .member-filter-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.42rem;
      padding: 0.44rem 0.88rem;
      border-radius: 999px;
      border: 1px solid #cbd5e1;
      background: #ffffff;
      color: var(--text-secondary);
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      box-shadow: var(--shadow-xs);
      transition: border-color 0.14s ease, color 0.14s ease, background 0.14s ease;
    }
    .member-filter-pill:hover,
    .member-filter-pill.is-open {
      border-color: #94a3b8;
      color: var(--text-primary);
    }
    .member-filter-pill.is-active {
      background: var(--selected-bg);
      border-color: transparent;
      color: var(--selected-text);
    }
    .member-pill-icon {
      flex-shrink: 0;
      opacity: 0.8;
    }
    .member-pill-label {
      max-width: 190px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .member-pill-chevron {
      opacity: 0.65;
      flex-shrink: 0;
    }
    .member-pill-clear {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 16px;
      height: 16px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.2);
      font-size: 0.68rem;
      line-height: 1;
      margin-left: 0.1rem;
    }
    .member-pill-clear:hover {
      background: rgba(255, 255, 255, 0.35);
    }
    .member-popover {
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      min-width: 220px;
      max-height: 260px;
      overflow-y: auto;
      background: #ffffff;
      border: 1px solid var(--border-color);
      border-radius: 12px;
      box-shadow: 0 12px 28px -6px rgba(15, 23, 42, 0.14);
      padding: 0.4rem;
      z-index: 40;
      display: flex;
      flex-direction: column;
      gap: 0.12rem;
    }
    .member-popover-head {
      padding: 0.35rem 0.55rem 0.25rem;
      font-size: 0.65rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: #94a3b8;
    }
    .member-option {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.44rem 0.55rem;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--text-primary);
      font-size: 0.82rem;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
    }
    .member-option:hover {
      background: var(--bg-app);
    }
    .member-option.is-selected {
      background: #f8fafc;
      font-weight: 600;
    }
    .member-option-avatar {
      width: 22px;
      height: 22px;
      border-radius: 999px;
      background: var(--bg-subtle);
      color: var(--text-primary);
      font-size: 0.66rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .member-option-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .member-option-check {
      color: var(--brand);
      font-weight: 800;
      font-size: 0.8rem;
    }
    .seg-btn {
      border: none;
      background: transparent;
      padding: 0.4rem 0.9rem;
      border-radius: 999px;
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--text-secondary);
      cursor: pointer;
    }
    .seg-active {
      background: var(--selected-bg);
      color: var(--selected-text);
      box-shadow: none;
    }
    .sku-search-box {
      position: relative;
      width: 100%;
      max-width: 480px;
      display: flex;
      align-items: center;
    }
    .sku-search-icon {
      position: absolute;
      left: 0.9rem;
      font-size: 0.88rem;
      opacity: 0.55;
      pointer-events: none;
    }
    .sku-search-input {
      width: 100%;
      padding: 0.62rem 2.2rem 0.62rem 2.45rem;
      border-radius: var(--radius-pill);
      border: 1px solid transparent;
      background: var(--bg-subtle);
      color: var(--text-primary);
      font-size: 0.9rem;
      outline: none;
      transition: background 0.15s ease, box-shadow 0.15s ease;
    }
    .sku-search-input:focus {
      background: var(--bg-surface);
      box-shadow: var(--shadow-sm);
    }
    .sku-search-clear {
      position: absolute;
      right: 0.7rem;
      background: transparent;
      border: none;
      color: var(--text-muted);
      cursor: pointer;
      font-size: 0.85rem;
    }

    .status-banner {
      padding: 0.85rem 1.1rem;
      margin-bottom: 1.2rem;
      font-weight: 600;
      color: var(--brand-on-soft);
      border-color: transparent;
      background: var(--brand-soft);
    }
    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 1rem;
    }
    .skeleton-tile {
      height: 310px;
      border-radius: var(--radius-lg);
      background: linear-gradient(90deg, var(--bg-card) 25%, var(--bg-surface) 50%, var(--bg-card) 75%);
      background-size: 200% 100%;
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
      color: #94a3b8;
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
      background: var(--bg-subtle);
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
      color: #ffffff;
      font-size: 0.68rem;
      font-weight: 600;
      padding: 0.16rem 0.46rem;
      border-radius: 999px;
      line-height: 1.25;
    }
    .taker-more-chip {
      background: rgba(245, 158, 11, 0.94);
      color: #0f172a;
      font-size: 0.68rem;
      font-weight: 800;
      padding: 0.16rem 0.44rem;
      border-radius: 999px;
      line-height: 1.25;
    }
    .sold-badge {
      background: #dc2626;
      color: #ffffff;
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
    .tile-row-1 {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .tile-title {
      margin: 0;
      font-size: 0.92rem;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tile-title.untitled {
      color: var(--text-muted);
      font-weight: 500;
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
      background: var(--bg-subtle);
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
      background: #f59e0b;
    }
    .folders-indicator.has-free {
      color: #15803d;
    }
    .folders-indicator.has-free .dot {
      background: #16a34a;
    }
    .loose-indicator {
      color: var(--text-muted);
    }
    .empty-state {
      min-height: calc(100vh - 230px);
      padding: 2.5rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.55rem;
    }
    .empty-svg {
      width: 72px;
      height: 72px;
      color: #94a3b8;
      margin-bottom: 0.2rem;
    }
    .empty-state h2 {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 600;
      color: var(--text-primary);
    }
    .empty-state p {
      margin: 0 0 0.35rem;
      color: var(--text-muted);
      max-width: 360px;
      font-size: 0.86rem;
    }
    .btn-sm {
      padding: 0.44rem 0.85rem;
      font-size: 0.82rem;
    }
    .upload-trigger {
      cursor: pointer;
    }
    .empty-actions {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .more-bar {
      margin-top: 1.8rem;
      text-align: center;
    }

    /* Botón de filtro compacto y botón '+' flotante: ocultos en escritorio, visibles en móvil */
    .mobile-active-filter-label,
    .mobile-filter-host,
    .mobile-sf-fab {
      display: none;
    }

    @media (max-width: 1200px) {
      .member-popover {
        left: 0;
        right: auto;
        max-width: calc(100vw - 2rem);
      }
    }

    @media (max-width: 960px) {
      .catalog-page {
        background: #ffffff;
        border-radius: 0;
        padding: 0.75rem 0.9rem 5.5rem;
        min-height: calc(100vh - 54px);
      }
      .top-search-row {
        flex-wrap: nowrap;
        justify-content: space-between;
        gap: 0.5rem;
        margin-bottom: 0.85rem;
      }
      .sku-search-box {
        display: none;
      }
      .filters-cluster {
        display: none;
      }
      .mobile-active-filter-label {
        display: inline-flex;
        align-items: center;
        font-size: 0.86rem;
        font-weight: 700;
        color: var(--text-primary);
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .mobile-filter-host {
        position: relative;
        display: inline-flex;
        flex-shrink: 0;
      }
      .mobile-filter-btn {
        position: relative;
        width: 40px;
        height: 40px;
        border-radius: 999px;
        border: 1px solid var(--border-color);
        background: #ffffff;
        color: var(--text-secondary);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: var(--shadow-xs);
        cursor: pointer;
        transition: border-color 0.14s ease, color 0.14s ease, background 0.14s ease;
      }
      .mobile-filter-btn.is-open {
        border-color: #94a3b8;
        color: var(--text-primary);
      }
      .mobile-filter-btn.has-active {
        background: var(--selected-bg);
        border-color: transparent;
        color: var(--selected-text);
      }
      .mobile-filter-dot {
        position: absolute;
        top: 6px;
        right: 6px;
        width: 7px;
        height: 7px;
        border-radius: 999px;
        background: var(--brand);
        border: 1.5px solid var(--bg-surface);
      }
      .mobile-filter-popover {
        position: absolute;
        top: calc(100% + 6px);
        right: 0;
        width: 240px;
        max-width: calc(100vw - 2rem);
        max-height: 70vh;
        overflow-y: auto;
        background: #ffffff;
        border: 1px solid var(--border-color);
        border-radius: 12px;
        box-shadow: 0 12px 28px -6px rgba(15, 23, 42, 0.16);
        padding: 0.45rem;
        z-index: 45;
        display: flex;
        flex-direction: column;
        gap: 0.12rem;
      }
      .mobile-filter-divider {
        height: 1px;
        background: var(--border-color);
        margin: 0.35rem 0.25rem;
      }
      .mobile-sf-fab {
        position: fixed;
        right: 1.1rem;
        bottom: 1.25rem;
        z-index: 35;
        width: 58px;
        height: 58px;
        border-radius: 18px;
        border: none;
        background: var(--brand-soft);
        color: var(--brand);
        font-size: 1.65rem;
        font-weight: 500;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        box-shadow: var(--shadow-md);
        cursor: pointer;
      }
      .mobile-sf-fab:active {
        transform: scale(0.96);
      }
      .mobile-sf-fab.is-busy {
        opacity: 0.7;
      }
    }

    @media (max-width: 640px) {
      .cards-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.75rem;
      }
      .skeleton-tile {
        height: 230px;
        border-radius: 16px;
      }
      .product-tile {
        background: var(--bg-card);
        border-radius: var(--radius-lg);
        padding: 0.52rem 0.55rem 0.6rem;
      }
      .tile-media {
        border-radius: 10px;
        background: var(--bg-media);
      }
      .tile-info {
        padding: 0.48rem 0.1rem 0;
      }
      .tile-row-2 {
        gap: 0.3rem;
        font-size: 0.71rem;
      }
      .code-chip,
      .size-chip {
        background: #ffffff;
      }
      .code-chip,
      .sold-badge {
        font-size: 0.66rem;
      }
      .taker-chip {
        max-width: 68px;
        font-size: 0.62rem;
        padding: 0.12rem 0.38rem;
      }
      .taker-more-chip {
        font-size: 0.62rem;
        padding: 0.12rem 0.36rem;
      }
    }
  `],
})
export class CatalogHomeComponent {
  readonly auth = inject(AuthService);
  readonly catalog = inject(CatalogService);
  readonly layout = inject(LayoutStateService);
  private readonly teamService = inject(TeamService);

  readonly statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'free', label: 'Disponibles para apartar' },
    { value: 'mine', label: 'Mis apartados' },
    { value: 'published', label: 'Mis publicados' },
    { value: 'sold', label: 'Vendidos' },
    { value: 'all', label: 'Todos' },
  ];

  readonly statusFilter = signal<StatusFilter>('free');
  readonly takenByMemberId = signal('');
  readonly memberMenuOpen = signal(false);
  readonly mobileFilterOpen = signal(false);
  readonly hasCustomFilter = computed(
    () => this.statusFilter() !== 'free' || !!this.takenByMemberId()
  );
  readonly activeFilterLabel = computed(() => {
    const memberName = this.selectedMemberName();
    if (memberName) {
      return `Apartados por: ${memberName}`;
    }
    const current = this.statusFilter();
    return (
      this.statusOptions.find((o) => o.value === current)?.label ||
      'Disponibles para apartar'
    );
  });
  readonly teamMembers = signal<TeamMember[]>([]);
  readonly selectedMemberName = computed(() => {
    const id = this.takenByMemberId();
    if (!id) return null;
    return this.teamMembers().find((m) => m.user.id === id)?.user.full_name || null;
  });
  readonly items = signal<ProductSummary[]>([]);
  readonly total = signal(0);
  readonly hasMore = signal(false);
  readonly loading = signal(false);
  readonly loadingMore = signal(false);

  readonly droppingFiles = signal(false);

  constructor() {
    effect((onCleanup) => {
      const q = this.layout.skuSearchQuery();
      const filter = this.statusFilter();
      const memberUserId = this.takenByMemberId();
      const tenantId = this.auth.activeTenant()?.id;
      if (!tenantId) return;

      const timer = setTimeout(() => {
        untracked(() => this.fetchPage(0, q, filter, memberUserId, false));
      }, q ? 240 : 0);

      onCleanup(() => clearTimeout(timer));
    });

    effect(() => {
      const tenantId = this.auth.activeTenant()?.id;
      if (!tenantId || !this.auth.hasPermission('can_manage_team')) {
        this.teamMembers.set([]);
        return;
      }
      untracked(() => {
        this.teamService.listMembers(100, 0).subscribe({
          next: (res) => this.teamMembers.set(res.items.filter((m) => m.is_active)),
          error: () => this.teamMembers.set([]),
        });
      });
    });
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.memberMenuOpen()) {
      this.memberMenuOpen.set(false);
    }
    if (this.mobileFilterOpen()) {
      this.mobileFilterOpen.set(false);
    }
  }

  toggleMemberMenu(): void {
    this.memberMenuOpen.update((open) => !open);
  }

  toggleMobileFilterMenu(): void {
    this.mobileFilterOpen.update((open) => !open);
  }

  selectFilter(filter: StatusFilter): void {
    this.memberMenuOpen.set(false);
    this.mobileFilterOpen.set(false);
    this.takenByMemberId.set('');
    this.statusFilter.set(filter);
  }

  onSelectMemberFilter(userId: string): void {
    this.memberMenuOpen.set(false);
    this.mobileFilterOpen.set(false);
    this.takenByMemberId.set(userId);
  }

  clearMemberFilter(event: Event): void {
    event.stopPropagation();
    this.memberMenuOpen.set(false);
    this.mobileFilterOpen.set(false);
    this.takenByMemberId.set('');
  }

  memberInitials(fullName: string): string {
    return (fullName || 'U')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
  }

  resetFilters(): void {
    this.layout.setSkuSearch('');
    this.takenByMemberId.set('');
    this.statusFilter.set('free');
  }

  onSkuSearchInput(event: Event): void {
    this.layout.setSkuSearch((event.target as HTMLInputElement).value);
  }

  onCanvasDragOver(event: DragEvent): void {
    if (!this.auth.hasPermission('can_create')) return;
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      this.droppingFiles.set(true);
    }
  }

  onCanvasDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.droppingFiles.set(false);
  }

  onQuickProductFiles(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      const files = Array.from(input.files);
      input.value = '';
      this.catalog.startVirtualProductFromFiles(files);
    }
  }

  onCanvasDropNewProduct(event: DragEvent): void {
    if (!this.auth.hasPermission('can_create')) return;
    const fileList = event.dataTransfer?.files;
    if (!fileList?.length) return;
    event.preventDefault();
    this.droppingFiles.set(false);
    this.catalog.startVirtualProductFromFiles(Array.from(fileList));
  }

  loadMore(): void {
    if (!this.hasMore() || this.loadingMore()) return;
    this.fetchPage(
      this.items().length,
      this.layout.skuSearchQuery(),
      this.statusFilter(),
      this.takenByMemberId(),
      true
    );
  }

  private fetchPage(
    offset: number,
    q: string,
    filter: StatusFilter,
    memberUserId: string,
    append: boolean
  ): void {
    if (append) {
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
    }

    const query: ListProductsQuery = { q, limit: PAGE_SIZE, offset };
    if (memberUserId) {
      query.status = 'available';
      query.taken_by_user_id = memberUserId;
    } else if (filter === 'free') {
      query.status = 'available';
      query.has_available_folders = true;
    } else if (filter === 'mine') {
      query.status = 'available';
      query.taken_by_user_id = 'me';
      query.is_published = false;
    } else if (filter === 'published') {
      query.status = 'available';
      query.taken_by_user_id = 'me';
      query.is_published = true;
    } else if (filter === 'sold') {
      query.status = 'sold';
    }

    this.catalog.listProducts(query).subscribe({
      next: (res) => {
        this.items.set(append ? [...this.items(), ...res.items] : res.items);
        this.total.set(res.total);
        this.hasMore.set(res.has_more);
        this.loading.set(false);
        this.loadingMore.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.loadingMore.set(false);
      },
    });
  }
}
