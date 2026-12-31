import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ProductSummary } from '../../core/models/catalog.model';
import { CatalogService } from '../../core/services/catalog.service';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';

@Component({
  selector: 'app-product-picker-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, SecureImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="picker-backdrop" (click)="close.emit()">
      <div class="picker-modal" role="dialog" aria-modal="true" (click)="$event.stopPropagation()">
        <header class="picker-head">
          <div>
            <h3>Elegir productos del catálogo</h3>
            <p class="picker-sub">Toca uno o varios productos disponibles para añadirlos sin escribir códigos.</p>
          </div>
          <button type="button" class="picker-close-btn" (click)="close.emit()" aria-label="Cerrar">
            ✕
          </button>
        </header>

        <div class="picker-search-wrap">
          <span class="picker-search-icon" aria-hidden="true">🔍</span>
          <input
            type="search"
            class="picker-search-input"
            [ngModel]="searchQuery()"
            (ngModelChange)="onSearchChanged($event)"
            placeholder="Buscar por código (ej. 1234) o nombre..."
            autocomplete="off"
          />
          @if (searchQuery().trim()) {
            <button
              type="button"
              class="picker-search-clear"
              (click)="onSearchChanged('')"
              aria-label="Limpiar búsqueda"
            >
              ✕
            </button>
          }
        </div>

        <div class="picker-body">
          @if (loading() && items().length === 0) {
            <div class="picker-loader">
              <span class="sf-spinner sf-spinner-dark sf-spinner-md"></span>
            </div>
          } @else if (items().length === 0) {
            <div class="picker-empty">
              No se encontraron productos disponibles.
            </div>
          } @else {
            <div class="picker-grid">
              @for (prod of items(); track prod.id) {
                @let alreadyAdded = excludedSet().has(prod.id);
                @let isSelected = selectedIdsSet().has(prod.id);
                <button
                  type="button"
                  class="picker-card"
                  [class.is-selected]="isSelected"
                  [class.is-excluded]="alreadyAdded"
                  [disabled]="alreadyAdded"
                  (click)="toggleProduct(prod)"
                >
                  <div class="picker-thumb">
                    @if (prod.cover_photo_id; as cid) {
                      <app-secure-img
                        [photoId]="cid"
                        variant="thumb"
                        [alt]="prod.name || prod.code || 'Producto'"
                      />
                    } @else {
                      <span class="picker-thumb-empty">Sin foto</span>
                    }

                    @if (alreadyAdded) {
                      <span class="picker-tag-added">Ya añadido</span>
                    } @else {
                      <span class="picker-check" [class.is-checked]="isSelected" aria-hidden="true">
                        @if (isSelected) {
                          ✓
                        }
                      </span>
                    }
                  </div>

                  <div class="picker-meta">
                    <div class="picker-meta-top">
                      @if (prod.code) {
                        <span class="picker-code">#{{ prod.code }}</span>
                      }
                      @if (prod.base_price) {
                        <span class="picker-price">{{ prod.base_price }} €</span>
                      }
                    </div>
                    @if (prod.name) {
                      <span class="picker-title">{{ prod.name }}</span>
                    }
                  </div>
                </button>
              }
            </div>

            @if (hasMore()) {
              <div class="picker-more-row">
                <button
                  type="button"
                  class="btn btn-subtle btn-sm"
                  [disabled]="loadingMore()"
                  (click)="loadMore()"
                >
                  {{ loadingMore() ? 'Cargando...' : 'Cargar más' }}
                </button>
              </div>
            }
          }
        </div>

        <footer class="picker-footer">
          <button type="button" class="btn btn-subtle" (click)="close.emit()">
            Cancelar
          </button>
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="selectedList().length === 0"
            (click)="onConfirm()"
          >
            @if (selectedList().length === 0) {
              Añadir
            } @else if (selectedList().length === 1) {
              Añadir 1 producto
            } @else {
              Añadir {{ selectedList().length }} productos
            }
          </button>
        </footer>
      </div>
    </div>
  `,
  styles: [`
    .picker-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1050;
      background: rgba(15, 23, 42, 0.5);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }
    .picker-modal {
      width: 100%;
      max-width: 680px;
      max-height: 88vh;
      background: var(--bg-surface);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-md);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .picker-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 1rem 1.15rem 0.75rem;
    }
    .picker-head h3 {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 800;
      color: var(--text-primary);
    }
    .picker-sub {
      margin: 0.18rem 0 0;
      font-size: 0.8rem;
      color: var(--text-muted);
    }
    .picker-close-btn {
      width: 32px;
      height: 32px;
      border: none;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      color: var(--text-secondary);
      cursor: pointer;
      flex-shrink: 0;
    }
    .picker-search-wrap {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      margin: 0 1.15rem 0.75rem;
      padding: 0.48rem 0.75rem;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      border: 1px solid var(--border-color);
    }
    .picker-search-wrap:focus-within {
      border-color: var(--brand);
      background: var(--bg-surface);
    }
    .picker-search-icon {
      font-size: 0.85rem;
      opacity: 0.7;
    }
    .picker-search-input {
      flex: 1;
      min-width: 0;
      border: none;
      background: transparent;
      color: var(--text-primary);
      font-size: 0.88rem;
      outline: none;
    }
    .picker-search-clear {
      border: none;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      font-size: 0.8rem;
      padding: 0 0.2rem;
    }
    .picker-body {
      flex: 1;
      overflow-y: auto;
      padding: 0.25rem 1.15rem 1rem;
    }
    .picker-loader {
      display: flex;
      justify-content: center;
      padding: 2.5rem 0;
    }
    .picker-empty {
      text-align: center;
      padding: 2.5rem 1rem;
      font-size: 0.88rem;
      color: var(--text-muted);
    }
    .picker-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.65rem;
    }
    .picker-card {
      display: flex;
      flex-direction: column;
      padding: 0.42rem;
      border-radius: var(--radius-md);
      border: 2px solid transparent;
      background: var(--bg-card);
      text-align: left;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    .picker-card:hover:not(:disabled) {
      background: var(--bg-card-hover);
    }
    .picker-card.is-selected {
      background: var(--selected-bg);
      border-color: var(--brand);
    }
    .picker-card.is-excluded {
      opacity: 0.52;
      cursor: not-allowed;
    }
    .picker-thumb {
      position: relative;
      aspect-ratio: 4 / 5;
      border-radius: var(--radius-sm);
      overflow: hidden;
      background: var(--bg-media);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .picker-thumb-empty {
      font-size: 0.74rem;
      color: var(--text-muted);
    }
    .picker-check {
      position: absolute;
      top: 6px;
      right: 6px;
      width: 24px;
      height: 24px;
      border-radius: var(--radius-pill);
      border: 2px solid rgba(255, 255, 255, 0.92);
      background: rgba(15, 23, 42, 0.35);
      color: #ffffff;
      font-size: 0.78rem;
      font-weight: 800;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .picker-check.is-checked {
      background: var(--brand);
      border-color: var(--brand);
    }
    .picker-tag-added {
      position: absolute;
      top: 6px;
      right: 6px;
      padding: 0.16rem 0.45rem;
      border-radius: var(--radius-pill);
      background: rgba(15, 23, 42, 0.78);
      color: #ffffff;
      font-size: 0.66rem;
      font-weight: 700;
    }
    .picker-meta {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      padding: 0.42rem 0.15rem 0.08rem;
      min-width: 0;
    }
    .picker-meta-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.3rem;
    }
    .picker-code {
      font-size: 0.8rem;
      font-weight: 800;
      color: var(--text-primary);
    }
    .picker-price {
      font-size: 0.76rem;
      font-weight: 700;
      color: var(--text-secondary);
      font-variant-numeric: tabular-nums;
    }
    .picker-title {
      font-size: 0.74rem;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .picker-more-row {
      display: flex;
      justify-content: center;
      margin-top: 0.85rem;
    }
    .picker-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.55rem;
      padding: 0.85rem 1.15rem;
      border-top: 1px solid var(--border-subtle);
      background: var(--bg-surface);
    }
    .btn-subtle {
      background: var(--bg-card);
      color: var(--text-primary);
    }
    .btn-sm {
      padding: 0.36rem 0.75rem;
      font-size: 0.8rem;
    }
    @media (max-width: 640px) {
      .picker-backdrop {
        align-items: flex-end;
        padding: 0;
      }
      .picker-modal {
        max-width: 100%;
        max-height: 90vh;
        border-radius: var(--radius-lg) var(--radius-lg) 0 0;
      }
      .picker-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.5rem;
      }
      .picker-footer {
        padding-bottom: calc(0.95rem + env(safe-area-inset-bottom));
      }
    }
  `],
})
export class ProductPickerModalComponent implements OnInit, OnDestroy {
  private readonly catalog = inject(CatalogService);

  readonly excludeProductIds = input<string[]>([]);
  readonly confirm = output<ProductSummary[]>();
  readonly close = output<void>();

  readonly searchQuery = signal('');
  readonly items = signal<ProductSummary[]>([]);
  readonly loading = signal(false);
  readonly loadingMore = signal(false);
  readonly hasMore = signal(false);
  readonly nextCursor = signal<string | null>(null);
  readonly selectedList = signal<ProductSummary[]>([]);

  readonly excludedSet = computed(() => new Set(this.excludeProductIds()));
  readonly selectedIdsSet = computed(() => new Set(this.selectedList().map((p) => p.id)));

  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    this.fetchPage(null, '', false);
  }

  ngOnDestroy(): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close.emit();
  }

  onSearchChanged(value: string): void {
    this.searchQuery.set(value);
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
    this.searchTimer = setTimeout(() => {
      this.fetchPage(null, value.trim(), false);
    }, 240);
  }

  toggleProduct(prod: ProductSummary): void {
    if (this.excludedSet().has(prod.id)) return;
    this.selectedList.update((list) =>
      list.some((p) => p.id === prod.id)
        ? list.filter((p) => p.id !== prod.id)
        : [...list, prod]
    );
  }

  loadMore(): void {
    if (!this.hasMore() || this.loadingMore()) return;
    this.fetchPage(this.nextCursor(), this.searchQuery().trim(), true);
  }

  onConfirm(): void {
    const picked = this.selectedList();
    if (picked.length === 0) return;
    this.confirm.emit(picked);
  }

  private fetchPage(cursor: string | null, q: string, append: boolean): void {
    if (append) {
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
      this.nextCursor.set(null);
    }
    this.catalog
      .listProducts({
        status: 'available',
        q,
        limit: 30,
        cursor,
      })
      .subscribe({
        next: (res) => {
          this.items.set(append ? [...this.items(), ...res.items] : res.items);
          this.hasMore.set(res.has_more);
          this.nextCursor.set(res.next_cursor ?? null);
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
