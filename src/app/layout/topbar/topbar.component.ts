import { Component, HostListener, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ProductSummary } from '../../core/models/catalog.model';
import { AuthService } from '../../core/services/auth.service';
import { CatalogService } from '../../core/services/catalog.service';
import { LayoutStateService } from '../../core/services/layout-state.service';
import { NotificationService } from '../../core/services/notification.service';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [RouterLink, SecureImgComponent],
  template: `
    <header class="mobile-topbar" (click)="$event.stopPropagation()">
      <button
        type="button"
        class="menu-toggle"
        (click)="layout.toggleMobileSidebar()"
        aria-label="Abrir menú"
      >
        ☰
      </button>

      <div class="topbar-search-box">
        <svg
          class="topbar-search-icon"
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2.2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" />
        </svg>
        <input
          type="search"
          class="topbar-search-input"
          placeholder="Buscar código, título o talla..."
          [value]="query()"
          (input)="onSearchInput($event)"
          (focus)="onSearchFocus()"
        />
        @if (query()) {
          <button
            type="button"
            class="topbar-search-clear"
            (click)="clearSearch()"
            aria-label="Limpiar búsqueda"
          >
            ✕
          </button>
        }

        @if (dropdownOpen() && query().trim().length > 0) {
          <div class="topbar-search-backdrop" (click)="closeDropdown()"></div>
          <div class="topbar-search-dropdown" role="listbox" aria-label="Resultados de búsqueda">
            @if (searching()) {
              <div class="search-modal-status">
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
                <span>Buscando productos...</span>
              </div>
            } @else if (results().length === 0) {
              <div class="search-modal-status muted">
                No se encontraron productos para "{{ query().trim() }}"
              </div>
            } @else {
              <div class="search-modal-head">
                RESULTADOS ({{ totalResults() }})
              </div>
              <div class="search-results-list">
                @for (item of results(); track item.id) {
                  <a
                    class="search-result-row"
                    [routerLink]="['/products', item.id]"
                    (click)="onSelectResult()"
                  >
                    <div class="result-thumb">
                      @if (item.cover_photo_id) {
                        <app-secure-img
                          [photoId]="item.cover_photo_id"
                          variant="thumb"
                          [alt]="item.name || item.code || 'Producto'"
                        />
                      } @else {
                        <span class="result-thumb-empty">📷</span>
                      }
                    </div>
                    <div class="result-body">
                      <div class="result-top">
                        @if (item.code) {
                          <span class="result-code">#{{ item.code }}</span>
                        }
                        <span class="result-title">{{ item.name || 'Sin título' }}</span>
                      </div>
                      <div class="result-meta">
                        @if (item.size) {
                          <span class="result-chip">{{ item.size }}</span>
                        }
                        @if (item.base_price) {
                          <span class="result-price">{{ item.base_price }} €</span>
                        }
                        @if (item.status === 'sold') {
                          <span class="result-sold">Vendido</span>
                        } @else if (item.total_folders_count > 0) {
                          <span class="result-folders">
                            {{ item.available_folders_count }}/{{ item.total_folders_count }} disp.
                          </span>
                        }
                      </div>
                    </div>
                    <span class="result-arrow">›</span>
                  </a>
                }
              </div>
            }
          </div>
        }
      </div>

      <a
        routerLink="/notifications"
        class="mobile-notif-btn"
        aria-label="Notificaciones"
        title="Notificaciones"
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
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        @if (notifications.unreadCount() > 0) {
          <span class="mobile-notif-badge">
            {{ notifications.unreadCount() > 99 ? '99+' : notifications.unreadCount() }}
          </span>
        }
      </a>
    </header>
  `,
  styles: [`
    .mobile-topbar {
      position: sticky;
      top: 0;
      z-index: 40;
      height: 62px;
      background: var(--bg-app);
      padding: 0 1.25rem 0 0;
      display: flex;
      align-items: center;
      gap: 0.55rem;
    }
    .menu-toggle {
      display: none;
    }
    .mobile-notif-btn {
      display: none;
    }
    .topbar-search-box {
      position: relative;
      width: 100%;
      max-width: 640px;
      min-width: 0;
      display: flex;
      align-items: center;
    }
    .topbar-search-icon {
      position: absolute;
      left: 0.95rem;
      color: var(--text-secondary);
      pointer-events: none;
      z-index: 2;
    }
    .topbar-search-input {
      width: 100%;
      height: 44px;
      padding: 0 2.2rem 0 2.5rem;
      border-radius: var(--radius-pill);
      border: 1px solid transparent;
      background: var(--bg-subtle);
      color: var(--text-primary);
      font-size: 0.9rem;
      outline: none;
      transition: background 0.14s ease, box-shadow 0.14s ease;
    }
    .topbar-search-input:focus {
      background: var(--bg-surface);
      box-shadow: var(--shadow-sm);
    }
    .topbar-search-clear {
      position: absolute;
      right: 0.65rem;
      width: 24px;
      height: 24px;
      border: none;
      border-radius: var(--radius-pill);
      background: transparent;
      color: var(--text-muted);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.8rem;
      cursor: pointer;
    }
    .topbar-search-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(31, 31, 31, 0.16);
      z-index: 41;
    }
    .topbar-search-dropdown {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      max-height: min(460px, calc(100vh - 90px));
      overflow-y: auto;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-md);
      z-index: 42;
      padding: 0.5rem;
    }
    .search-modal-status {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
      padding: 1.25rem 0.75rem;
      font-size: 0.85rem;
      font-weight: 500;
      color: var(--text-secondary);
    }
    .search-modal-status.muted {
      color: var(--text-muted);
    }
    .search-modal-head {
      padding: 0.35rem 0.55rem 0.4rem;
      font-size: 0.68rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }
    .search-results-list {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }
    .search-result-row {
      display: flex;
      align-items: center;
      gap: 0.72rem;
      padding: 0.5rem 0.55rem;
      border-radius: var(--radius-md);
      text-decoration: none;
      color: inherit;
      transition: background 0.12s ease;
    }
    .search-result-row:active,
    .search-result-row:hover {
      background: var(--bg-card);
    }
    .result-thumb {
      width: 44px;
      height: 54px;
      border-radius: 8px;
      overflow: hidden;
      background: var(--bg-media);
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .result-thumb-empty {
      font-size: 1rem;
      opacity: 0.5;
    }
    .result-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.24rem;
    }
    .result-top {
      display: flex;
      align-items: center;
      gap: 0.38rem;
      min-width: 0;
    }
    .result-code {
      background: var(--bg-subtle);
      color: var(--text-secondary);
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.08rem 0.38rem;
      border-radius: 5px;
      flex-shrink: 0;
    }
    .result-title {
      font-size: 0.87rem;
      font-weight: 600;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .result-meta {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.38rem;
      font-size: 0.75rem;
    }
    .result-chip {
      background: var(--bg-subtle);
      color: var(--text-secondary);
      padding: 0.08rem 0.38rem;
      border-radius: 5px;
      font-weight: 600;
    }
    .result-price {
      font-weight: 700;
      color: var(--text-primary);
    }
    .result-sold {
      color: var(--danger);
      font-weight: 700;
    }
    .result-folders {
      color: var(--success);
      font-weight: 600;
    }
    .result-arrow {
      color: var(--text-muted);
      font-size: 1.2rem;
      line-height: 1;
      flex-shrink: 0;
    }

    @media (max-width: 960px) {
      .mobile-notif-btn {
        position: relative;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 38px;
        height: 38px;
        flex-shrink: 0;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: var(--bg-surface);
        color: var(--text);
        text-decoration: none;
        -webkit-tap-highlight-color: transparent;
      }
      .mobile-notif-badge {
        position: absolute;
        top: -4px;
        right: -4px;
        min-width: 18px;
        height: 18px;
        padding: 0 5px;
        border-radius: 999px;
        background: var(--danger, #dc2626);
        color: #fff;
        font-size: 0.68rem;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        line-height: 1;
        box-shadow: 0 0 0 2px var(--bg-app);
      }
      .mobile-topbar {
        height: 54px;
        padding: 0 0.85rem;
      }
      .menu-toggle {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: transparent;
        border: none;
        border-radius: var(--radius-pill);
        color: var(--text-primary);
        width: 36px;
        height: 36px;
        font-size: 1.15rem;
        cursor: pointer;
        flex-shrink: 0;
      }
      .topbar-search-box {
        flex: 1;
        max-width: none;
      }
      .topbar-search-input {
        height: 38px;
        padding: 0 2rem 0 2.25rem;
        font-size: 0.87rem;
      }
      .topbar-search-backdrop {
        top: 54px;
        background: rgba(31, 31, 31, 0.28);
      }
      .topbar-search-dropdown {
        position: fixed;
        top: 60px;
        left: 0.75rem;
        right: 0.75rem;
        max-height: calc(100vh - 82px);
      }
    }
  `],
})
export class TopbarComponent {
  readonly layout = inject(LayoutStateService);
  readonly auth = inject(AuthService);
  readonly notifications = inject(NotificationService);
  private readonly catalog = inject(CatalogService);

  readonly query = signal('');
  readonly results = signal<ProductSummary[]>([]);
  readonly totalResults = signal(0);
  readonly searching = signal(false);
  readonly dropdownOpen = signal(false);

  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.dropdownOpen()) {
      this.dropdownOpen.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.dropdownOpen.set(false);
  }

  onSearchFocus(): void {
    if (this.query().trim().length > 0) {
      this.dropdownOpen.set(true);
    }
  }

  onSearchInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.query.set(val);

    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    const trimmed = val.trim();
    if (!trimmed) {
      this.results.set([]);
      this.totalResults.set(0);
      this.searching.set(false);
      this.dropdownOpen.set(false);
      return;
    }

    this.dropdownOpen.set(true);
    this.searching.set(true);
    this.debounceTimer = setTimeout(() => {
      this.catalog.listProducts({ q: trimmed, limit: 8, offset: 0 }).subscribe({
        next: (res) => {
          this.results.set(res.items);
          this.totalResults.set(res.total);
          this.searching.set(false);
        },
        error: () => {
          this.results.set([]);
          this.searching.set(false);
        },
      });
    }, 220);
  }

  clearSearch(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.query.set('');
    this.results.set([]);
    this.totalResults.set(0);
    this.searching.set(false);
    this.dropdownOpen.set(false);
  }

  closeDropdown(): void {
    this.dropdownOpen.set(false);
  }

  onSelectResult(): void {
    this.dropdownOpen.set(false);
  }
}
