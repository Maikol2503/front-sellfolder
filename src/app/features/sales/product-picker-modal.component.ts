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
import { TeamMember } from '../../core/models/team.model';
import { AuthService } from '../../core/services/auth.service';
import { CatalogService, ListProductsQuery } from '../../core/services/catalog.service';
import { TeamService } from '../../core/services/team.service';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';

type PickerStatusFilter = 'all' | 'mine' | 'published' | 'free';

@Component({
  selector: 'app-product-picker-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, SecureImgComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="picker-backdrop" (click)="close.emit()">
      <div
        class="picker-modal"
        role="dialog"
        aria-modal="true"
        (click)="onModalClick($event)"
      >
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

        <div class="picker-filters-bar">
          @for (opt of statusOptions; track opt.value) {
            <button
              type="button"
              class="picker-filter-chip"
              [class.is-active]="statusFilter() === opt.value && !takenByMemberId()"
              (click)="selectFilter(opt.value)"
            >
              {{ opt.label }}
            </button>
          }

          @if (auth.hasPermission('can_manage_team') && teamMembers().length > 1) {
            <div class="picker-member-host" (click)="$event.stopPropagation()">
              <button
                type="button"
                class="picker-filter-chip picker-member-pill"
                [class.is-active]="!!takenByMemberId()"
                [class.is-open]="memberMenuOpen()"
                (click)="toggleMemberMenu()"
                title="Filtrar productos apartados por una persona"
              >
                <svg
                  class="picker-member-icon"
                  width="13"
                  height="13"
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
                <span class="picker-member-label">
                  {{ selectedMemberName() ? 'Apartados por: ' + selectedMemberName() : 'Apartados por' }}
                </span>
                @if (takenByMemberId()) {
                  <span
                    class="picker-member-clear"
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
                    class="picker-member-chevron"
                    width="12"
                    height="12"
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
                <div class="picker-member-popover">
                  <div class="picker-popover-head">APARTADOS POR</div>
                  <button
                    type="button"
                    class="picker-member-option"
                    [class.is-selected]="!takenByMemberId()"
                    (click)="onSelectMemberFilter('')"
                  >
                    <span class="picker-member-option-name">Cualquier persona</span>
                    @if (!takenByMemberId()) {
                      <span class="picker-member-option-check">✓</span>
                    }
                  </button>
                  @for (m of teamMembers(); track m.id) {
                    <button
                      type="button"
                      class="picker-member-option"
                      [class.is-selected]="takenByMemberId() === m.user.id"
                      (click)="onSelectMemberFilter(m.user.id)"
                    >
                      <span class="picker-member-avatar">{{ memberInitials(m.user.full_name) }}</span>
                      <span class="picker-member-option-name">{{ m.user.full_name }}</span>
                      @if (takenByMemberId() === m.user.id) {
                        <span class="picker-member-option-check">✓</span>
                      }
                    </button>
                  }
                </div>
              }
            </div>
          }
        </div>

        <div class="picker-body">
          @if (loading() && items().length === 0) {
            <div class="picker-loader">
              <span class="sf-spinner sf-spinner-dark sf-spinner-md"></span>
            </div>
          } @else if (items().length === 0) {
            <div class="picker-empty">
              <p>{{ emptyMessage() }}</p>
              @if (hasActiveFilter()) {
                <button
                  type="button"
                  class="btn btn-subtle btn-sm"
                  (click)="resetFilters()"
                >
                  Ver todos los disponibles
                </button>
              }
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

                    @if (prod.taken_by_names?.length) {
                      <div
                        class="picker-takers"
                        [title]="'Apartado por: ' + prod.taken_by_names!.join(', ')"
                      >
                        @for (taker of prod.taken_by_names!.slice(0, 2); track taker) {
                          <span class="picker-taker-chip">{{ taker }}</span>
                        }
                        @if (prod.taken_by_names!.length > 2) {
                          <span class="picker-taker-more">+{{ prod.taken_by_names!.length - 2 }}</span>
                        }
                      </div>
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
    :host {
      display: contents;
    }
    .picker-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1400;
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
      margin: 0 1.15rem 0.6rem;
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
    .picker-filters-bar {
      position: relative;
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.38rem;
      margin: 0 1.15rem 0.7rem;
    }
    .picker-filter-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.34rem;
      padding: 0.34rem 0.74rem;
      border-radius: var(--radius-pill);
      border: 1px solid var(--border-color);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease, color 0.12s ease;
    }
    .picker-filter-chip:hover,
    .picker-filter-chip.is-open {
      background: var(--bg-card);
      color: var(--text-primary);
    }
    .picker-filter-chip.is-active {
      background: var(--selected-bg);
      border-color: transparent;
      color: var(--selected-text);
    }
    .picker-member-host {
      display: inline-flex;
    }
    .picker-member-icon {
      flex-shrink: 0;
      opacity: 0.8;
    }
    .picker-member-label {
      max-width: 170px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .picker-member-chevron {
      opacity: 0.7;
      flex-shrink: 0;
    }
    .picker-member-clear {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 15px;
      height: 15px;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      color: var(--text-primary);
      font-size: 0.64rem;
      line-height: 1;
      margin-left: 0.08rem;
    }
    .picker-member-popover {
      position: absolute;
      top: calc(100% + 6px);
      right: 0;
      min-width: 220px;
      max-width: 100%;
      max-height: 240px;
      overflow-y: auto;
      background: var(--bg-surface);
      border: 1px solid var(--border-color);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-md);
      padding: 0.35rem;
      z-index: 30;
      display: flex;
      flex-direction: column;
      gap: 0.1rem;
    }
    .picker-popover-head {
      padding: 0.3rem 0.5rem 0.2rem;
      font-size: 0.64rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }
    .picker-member-option {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.45rem;
      padding: 0.4rem 0.5rem;
      border: none;
      border-radius: var(--radius-sm);
      background: transparent;
      color: var(--text-primary);
      font-size: 0.8rem;
      font-weight: 500;
      text-align: left;
      cursor: pointer;
    }
    .picker-member-option:hover {
      background: var(--bg-card);
    }
    .picker-member-option.is-selected {
      background: var(--bg-card);
      font-weight: 700;
    }
    .picker-member-avatar {
      width: 20px;
      height: 20px;
      border-radius: var(--radius-pill);
      background: var(--bg-subtle);
      color: var(--text-primary);
      font-size: 0.62rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .picker-member-option-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .picker-member-option-check {
      color: var(--brand);
      font-weight: 800;
      font-size: 0.78rem;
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
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 0.75rem;
      text-align: center;
      padding: 2.5rem 1rem;
      font-size: 0.88rem;
      color: var(--text-muted);
    }
    .picker-empty p {
      margin: 0;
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
    .picker-takers {
      position: absolute;
      top: 6px;
      left: 6px;
      right: 34px;
      display: flex;
      flex-wrap: wrap;
      gap: 0.2rem;
      pointer-events: none;
    }
    .picker-taker-chip {
      max-width: 82px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      background: rgba(15, 23, 42, 0.78);
      color: var(--bg-surface);
      font-size: 0.62rem;
      font-weight: 600;
      padding: 0.12rem 0.38rem;
      border-radius: var(--radius-pill);
      line-height: 1.25;
    }
    .picker-taker-more {
      background: var(--warning-soft);
      color: var(--warning);
      font-size: 0.62rem;
      font-weight: 800;
      padding: 0.12rem 0.36rem;
      border-radius: var(--radius-pill);
      line-height: 1.25;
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
      color: var(--bg-surface);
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
      color: var(--bg-surface);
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
      .picker-filters-bar {
        gap: 0.32rem;
      }
      .picker-filter-chip {
        padding: 0.3rem 0.62rem;
        font-size: 0.74rem;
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
  readonly auth = inject(AuthService);
  private readonly catalog = inject(CatalogService);
  private readonly teamService = inject(TeamService);

  readonly excludeProductIds = input<string[]>([]);
  readonly confirm = output<ProductSummary[]>();
  readonly close = output<void>();

  readonly statusOptions: { value: PickerStatusFilter; label: string }[] = [
    { value: 'all', label: 'Todos' },
    { value: 'mine', label: 'Mis apartados' },
    { value: 'published', label: 'Mis publicados' },
    { value: 'free', label: 'Disponibles para apartar' },
  ];

  readonly statusFilter = signal<PickerStatusFilter>('all');
  readonly takenByMemberId = signal('');
  readonly memberMenuOpen = signal(false);
  readonly teamMembers = signal<TeamMember[]>([]);
  readonly selectedMemberName = computed(() => {
    const id = this.takenByMemberId();
    if (!id) return null;
    return this.teamMembers().find((m) => m.user.id === id)?.user.full_name || null;
  });
  readonly hasActiveFilter = computed(
    () =>
      this.statusFilter() !== 'all' ||
      !!this.takenByMemberId() ||
      !!this.searchQuery().trim()
  );
  readonly emptyMessage = computed(() => {
    const q = this.searchQuery().trim();
    if (q) {
      return `No se encontraron productos disponibles para "${q}".`;
    }
    if (this.takenByMemberId()) {
      return 'Esta persona no tiene productos apartados disponibles.';
    }
    const filter = this.statusFilter();
    if (filter === 'mine') {
      return 'No tienes apartados pendientes por publicar.';
    }
    if (filter === 'published') {
      return 'No tienes productos publicados disponibles.';
    }
    if (filter === 'free') {
      return 'No hay productos disponibles para apartar.';
    }
    return 'No se encontraron productos disponibles.';
  });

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
  private fetchSeq = 0;

  ngOnInit(): void {
    this.fetchPage(null, false);
    if (this.auth.hasPermission('can_manage_team')) {
      this.teamService.listMembers(100, 0).subscribe({
        next: (res) => this.teamMembers.set(res.items.filter((m) => m.is_active)),
        error: () => this.teamMembers.set([]),
      });
    }
  }

  ngOnDestroy(): void {
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.memberMenuOpen()) {
      this.memberMenuOpen.set(false);
      return;
    }
    this.close.emit();
  }

  onModalClick(event: MouseEvent): void {
    event.stopPropagation();
    if (this.memberMenuOpen()) {
      this.memberMenuOpen.set(false);
    }
  }

  onSearchChanged(value: string): void {
    this.searchQuery.set(value);
    if (this.searchTimer) {
      clearTimeout(this.searchTimer);
    }
    this.searchTimer = setTimeout(() => {
      this.fetchPage(null, false);
    }, 240);
  }

  selectFilter(filter: PickerStatusFilter): void {
    this.memberMenuOpen.set(false);
    if (this.statusFilter() === filter && !this.takenByMemberId()) return;
    this.takenByMemberId.set('');
    this.statusFilter.set(filter);
    this.fetchPage(null, false);
  }

  toggleMemberMenu(): void {
    this.memberMenuOpen.update((open) => !open);
  }

  onSelectMemberFilter(userId: string): void {
    this.memberMenuOpen.set(false);
    if (this.takenByMemberId() === userId) return;
    this.takenByMemberId.set(userId);
    this.fetchPage(null, false);
  }

  clearMemberFilter(event: Event): void {
    event.stopPropagation();
    this.memberMenuOpen.set(false);
    if (!this.takenByMemberId()) return;
    this.takenByMemberId.set('');
    this.fetchPage(null, false);
  }

  resetFilters(): void {
    this.memberMenuOpen.set(false);
    this.searchQuery.set('');
    this.takenByMemberId.set('');
    this.statusFilter.set('all');
    this.fetchPage(null, false);
  }

  memberInitials(fullName: string): string {
    return (fullName || 'U')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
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
    this.fetchPage(this.nextCursor(), true);
  }

  onConfirm(): void {
    const picked = this.selectedList();
    if (picked.length === 0) return;
    this.confirm.emit(picked);
  }

  private fetchPage(cursor: string | null, append: boolean): void {
    const reqId = ++this.fetchSeq;
    if (append) {
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
      this.nextCursor.set(null);
    }

    const query: ListProductsQuery = {
      status: 'available',
      q: this.searchQuery().trim(),
      limit: 30,
      cursor,
    };

    const memberUserId = this.takenByMemberId();
    const filter = this.statusFilter();
    if (memberUserId) {
      query.taken_by_user_id = memberUserId;
    } else if (filter === 'free') {
      query.has_available_folders = true;
    } else if (filter === 'mine') {
      query.taken_by_user_id = 'me';
      query.is_published = false;
    } else if (filter === 'published') {
      query.taken_by_user_id = 'me';
      query.is_published = true;
    }

    this.catalog.listProducts(query).subscribe({
      next: (res) => {
        if (reqId !== this.fetchSeq) return;
        this.items.set(append ? [...this.items(), ...res.items] : res.items);
        this.hasMore.set(res.has_more);
        this.nextCursor.set(res.next_cursor ?? null);
        this.loading.set(false);
        this.loadingMore.set(false);
      },
      error: () => {
        if (reqId !== this.fetchSeq) return;
        this.loading.set(false);
        this.loadingMore.set(false);
      },
    });
  }
}
