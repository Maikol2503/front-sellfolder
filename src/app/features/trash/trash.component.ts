import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, HostListener, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { Photo } from '../../core/models/catalog.model';
import { AuthService } from '../../core/services/auth.service';
import { PhotoService } from '../../core/services/photo.service';
import { ToastService } from '../../core/services/toast.service';
import { PhotoLightboxComponent } from '../../shared/components/photo-lightbox/photo-lightbox.component';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';

const PAGE_SIZE = 36;

@Component({
  selector: 'app-trash',
  standalone: true,
  imports: [SecureImgComponent, PhotoLightboxComponent],
  template: `
    <div class="trash-page">
      <header class="page-head">
        <div class="head-left">
          <button
            type="button"
            class="back-link"
            title="Volver"
            aria-label="Volver"
            (click)="onBackClick()"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </button>
          <h1>Papelera</h1>
          @if (total() > 0) {
            <span class="count-pill">{{ total() }}</span>
          }
        </div>

        @if (auth.isOwner() && total() > 0) {
          <button
            type="button"
            class="btn btn-danger btn-sm"
            [disabled]="emptyingTrash() || bulkBusy()"
            (click)="onEmptyAllTrash()"
          >
            @if (emptyingTrash()) {
              <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
            }
            <span>{{ emptyingTrash() ? 'Vaciando...' : '🔥 Vaciar papelera' }}</span>
          </button>
        }
      </header>

      <!-- Barra superior de acciones al seleccionar una o varias fotos -->
      @if (selectedIds().length > 0) {
        <div class="selection-bar">
          <div class="selection-info">
            <strong>{{ selectedIds().length }}</strong>
            <span>{{ selectedIds().length === 1 ? 'foto seleccionada' : 'fotos seleccionadas' }}</span>
            @if (!allLoadedSelected()) {
              <button type="button" class="sel-link" (click)="selectAllLoaded()">
                Seleccionar todas ({{ photos().length }})
              </button>
            }
          </div>

          <div class="selection-actions">
            @if (auth.hasPermission('can_delete')) {
              <button
                type="button"
                class="sel-chip"
                [disabled]="bulkBusy()"
                (click)="restoreSelected()"
              >
                @if (bulkBusy() && activeAction() === 'restore') {
                  <span class="sf-spinner sf-spinner-xs"></span>
                }
                <span>↺ Restaurar</span>
              </button>
            }

            @if (auth.isOwner()) {
              <button
                type="button"
                class="sel-chip sel-danger"
                [disabled]="bulkBusy()"
                (click)="permanentDeleteSelected()"
              >
                @if (bulkBusy() && activeAction() === 'delete') {
                  <span class="sf-spinner sf-spinner-xs"></span>
                }
                <span>🗑 Eliminar definitivo</span>
              </button>
            }

            <button type="button" class="sel-clear" (click)="clearSelection()">
              Cancelar
            </button>
          </div>
        </div>
      }

      @if (loading() && photos().length === 0) {
        <div class="sf-page-loader">
          <span class="sf-spinner sf-spinner-dark sf-spinner-lg"></span>
        </div>
      } @else if (photos().length === 0) {
        <div class="empty-state">
          <svg
            class="empty-svg"
            viewBox="0 0 96 96"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <path
              d="M32 28H64M38 28V22C38 19.7909 39.7909 18 42 18H54C56.2091 18 58 19.7909 58 22V28M26 28H70L66.5 72.5C66.2 76.2 63.1 79 59.4 79H36.6C32.9 79 29.8 76.2 29.5 72.5L26 28Z"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
            <path
              d="M42 42V64M54 42V64"
              stroke="currentColor"
              stroke-width="2.5"
              stroke-linecap="round"
            />
          </svg>
          <h2>La papelera está vacía</h2>
          <p>Las fotos eliminadas aparecerán aquí de forma individual por si necesitas restaurarlas.</p>
        </div>
      } @else {
        <div class="photos-grid">
          @for (photo of photos(); track photo.id; let idx = $index) {
            <div
              class="photo-tile"
              [class.is-selected]="isSelected(photo.id)"
              [class.has-menu-open]="openMenuId() === photo.id"
              (click)="openLightbox(idx)"
            >
              <div
                class="sf-card-head"
                title="Clic aquí para seleccionar esta foto"
                (click)="toggleSelect(photo.id, $event)"
              >
                <span class="sf-file-icon" aria-hidden="true">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3.5 5.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM5 17h14l-4.5-6-3.5 4.5-2.5-3L5 17z" />
                  </svg>
                </span>
                <span class="sf-file-label">
                  @if (photo.product_code) {
                    #{{ photo.product_code }}
                  } @else if (photo.folder_number) {
                    C{{ photo.folder_number }}
                  } @else {
                    {{ formatBytes(photo.file_size_bytes) }}
                  }
                </span>
                @if (isSelected(photo.id)) {
                  <span class="sf-selected-pill" aria-hidden="true">✓</span>
                }
                <button
                  type="button"
                  class="sf-card-check"
                  title="Opciones de la foto"
                  aria-label="Opciones de la foto"
                  (click)="togglePhotoMenu(photo.id, $event)"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="12" cy="5" r="1.8" />
                    <circle cx="12" cy="12" r="1.8" />
                    <circle cx="12" cy="19" r="1.8" />
                  </svg>
                </button>

                @if (openMenuId() === photo.id) {
                  <div class="photo-card-menu" (click)="$event.stopPropagation()">
                    <button
                      type="button"
                      class="photo-menu-item"
                      (click)="onMenuSelect(photo.id, $event)"
                    >
                      <span>{{ isSelected(photo.id) ? '✓ Deseleccionar' : '☐ Seleccionar' }}</span>
                    </button>

                    @if (auth.hasPermission('can_delete')) {
                      <button
                        type="button"
                        class="photo-menu-item"
                        [disabled]="bulkBusy()"
                        (click)="restoreSingle(photo.id, $event)"
                      >
                        <span>↺ Restaurar</span>
                      </button>
                    }

                    @if (auth.isOwner()) {
                      <button
                        type="button"
                        class="photo-menu-item is-danger"
                        [disabled]="bulkBusy()"
                        (click)="permanentDeleteSingle(photo.id, $event)"
                      >
                        <span>🗑 Eliminar definitivo</span>
                      </button>
                    }
                  </div>
                }
              </div>

              <div class="photo-media-box">
                <app-secure-img [photoId]="photo.id" [alt]="photo.original_filename" />
              </div>

              <button
                type="button"
                class="tile-select"
                [class.checked]="isSelected(photo.id)"
                title="Seleccionar foto"
                (click)="toggleSelect(photo.id, $event)"
              >
                {{ isSelected(photo.id) ? '✓' : '' }}
              </button>

              <div class="tile-meta-bar">
                @if (photo.product_code) {
                  <span class="meta-code">#{{ photo.product_code }}</span>
                } @else if (photo.folder_number) {
                  <span class="meta-code">C{{ photo.folder_number }}</span>
                } @else {
                  <span></span>
                }
                <span class="meta-size">{{ formatBytes(photo.file_size_bytes) }}</span>
              </div>
            </div>
          }
        </div>

        @if (hasMore()) {
          <div class="load-more-row">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              [disabled]="loading()"
              (click)="loadPhotos(true)"
            >
              @if (loading()) {
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
              }
              <span>{{ loading() ? 'Cargando...' : 'Cargar más fotos' }}</span>
            </button>
          </div>
        }
      }
    </div>

    @if (lightboxOpen()) {
      <app-photo-lightbox
        [photos]="photos()"
        [startIndex]="lightboxIndex()"
        (closed)="lightboxOpen.set(false)"
      />
    }
  `,
  styles: [`
    .trash-page {
      max-width: 1280px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }
    .page-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .head-left {
      display: flex;
      align-items: center;
      gap: 0.55rem;
    }
    .back-link {
      width: 34px;
      height: 34px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      color: var(--text-secondary);
      border-radius: 9px;
      background: #ffffff;
      border: 1px solid var(--border-color);
      cursor: pointer;
      flex-shrink: 0;
    }
    .back-link:hover {
      color: var(--text-primary);
      background: #f8fafc;
    }
    .head-left h1 {
      margin: 0;
      font-size: 1.35rem;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .count-pill {
      background: var(--bg-subtle);
      color: var(--text-secondary);
      font-size: 0.78rem;
      font-weight: 700;
      padding: 0.18rem 0.58rem;
      border-radius: 999px;
    }
    .btn-sm {
      padding: 0.42rem 0.82rem;
      font-size: 0.81rem;
    }

    /* Barra de selección múltiple idéntica al detalle de producto */
    .selection-bar {
      position: sticky;
      top: 0.75rem;
      z-index: 25;
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.6rem;
      padding: 0.58rem 0.95rem;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      color: var(--text-primary);
      font-size: 0.82rem;
      box-shadow: var(--shadow-xs);
    }
    .selection-info {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-wrap: wrap;
    }
    .sel-link {
      border: none;
      background: transparent;
      color: var(--brand);
      font-size: 0.76rem;
      font-weight: 600;
      text-decoration: underline;
      cursor: pointer;
      padding: 0 0.2rem;
    }
    .selection-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
    }
    .sel-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      border: 1px solid var(--border-color);
      background: var(--bg-surface);
      color: var(--text-primary);
      padding: 0.3rem 0.72rem;
      border-radius: var(--radius-pill);
      font-size: 0.77rem;
      font-weight: 600;
      cursor: pointer;
    }
    .sel-chip:hover:not(:disabled) {
      background: var(--selected-bg);
      border-color: transparent;
      color: var(--selected-text);
    }
    .sel-chip.sel-danger {
      background: var(--danger-soft);
      border-color: var(--danger-border);
      color: var(--danger);
    }
    .sel-chip.sel-danger:hover:not(:disabled) {
      background: var(--danger);
      color: #ffffff;
    }
    .sel-chip:disabled {
      opacity: 0.55;
      cursor: wait;
    }
    .sel-clear {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.77rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0.2rem 0.35rem;
    }
    .sel-clear:hover {
      color: var(--text-primary);
    }

    /* Cuadrícula visual de miniaturas */
    .photos-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 0.85rem;
    }
    .photo-tile {
      position: relative;
      aspect-ratio: 4 / 5;
      border-radius: 10px;
      overflow: hidden;
      background: var(--bg-subtle);
      border: 1px solid var(--border-subtle);
      cursor: pointer;
      transition: transform 0.12s ease;
    }
    .photo-tile.is-selected {
      outline: 3px solid var(--brand);
      outline-offset: 2px;
    }
    .tile-select {
      position: absolute;
      top: 0.45rem;
      left: 0.45rem;
      width: 24px;
      height: 24px;
      border-radius: 999px;
      border: 1.5px solid #ffffff;
      background: rgba(15, 23, 42, 0.44);
      color: #ffffff;
      font-size: 0.74rem;
      font-weight: 800;
      cursor: pointer;
      opacity: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: opacity 0.12s ease;
    }
    .photo-tile:hover .tile-select,
    .tile-select.checked {
      opacity: 1;
    }
    .tile-select.checked {
      background: var(--brand);
      border-color: var(--brand);
    }
    .tile-meta-bar {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      padding: 1.1rem 0.45rem 0.38rem;
      background: linear-gradient(to top, rgba(15, 23, 42, 0.72), transparent);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.3rem;
      pointer-events: none;
    }
    .meta-code {
      background: rgba(15, 23, 42, 0.78);
      color: #ffffff;
      font-size: 0.68rem;
      font-weight: 700;
      padding: 0.1rem 0.4rem;
      border-radius: 5px;
      max-width: 90px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .meta-size {
      color: rgba(255, 255, 255, 0.9);
      font-size: 0.68rem;
      font-weight: 600;
    }

    /* Estado vacío limpio sin fondo blanco */
    .empty-state {
      min-height: calc(100vh - 220px);
      padding: 2.5rem 1.5rem;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.5rem;
    }
    .empty-svg {
      width: 68px;
      height: 68px;
      color: #94a3b8;
      margin-bottom: 0.15rem;
    }
    .empty-state h2 {
      margin: 0;
      font-size: 1.05rem;
      font-weight: 600;
      color: var(--text-primary);
    }
    .empty-state p {
      margin: 0;
      font-size: 0.86rem;
      color: var(--text-muted);
      max-width: 390px;
    }
    .load-more-row {
      display: flex;
      justify-content: center;
      padding-top: 0.5rem;
    }

    .photo-media-box {
      position: relative;
      width: 100%;
      height: 100%;
    }
    .sf-card-head {
      display: none;
    }

    @media (max-width: 980px) {
      .tile-select,
      .tile-meta-bar {
        display: none !important;
      }
      .trash-page {
        background: #ffffff;
        border-radius: 0;
        padding: 0.85rem 0.9rem 2rem;
        min-height: calc(100vh - 54px);
      }
      .head-left h1 {
        font-size: 1.15rem;
      }
      .back-link {
        border: none;
        background: transparent;
        color: #1f2937;
      }
      .photos-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.75rem;
      }
      .photo-tile {
        aspect-ratio: auto;
        overflow: visible;
        border: none;
        border-radius: var(--radius-lg);
        background: var(--bg-card);
        padding: 0.52rem 0.55rem 0.58rem;
        display: flex;
        flex-direction: column;
        gap: 0.48rem;
      }
      .photo-tile.has-menu-open {
        z-index: 30;
      }
      .photo-tile.is-selected {
        background: var(--selected-bg);
        color: var(--selected-text);
        outline: none;
      }
      .sf-card-head {
        position: relative;
        display: flex;
        align-items: center;
        gap: 0.42rem;
        min-width: 0;
        padding: 0.1rem;
        cursor: pointer;
      }
      .sf-file-icon {
        width: 19px;
        height: 19px;
        border-radius: 5px;
        background: var(--file-badge);
        color: #ffffff;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .sf-file-label {
        flex: 1;
        min-width: 0;
        font-size: 0.8rem;
        font-weight: 500;
        color: var(--text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .sf-selected-pill {
        width: 18px;
        height: 18px;
        border-radius: var(--radius-pill);
        background: var(--brand);
        color: #ffffff;
        font-size: 0.68rem;
        font-weight: 800;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .sf-card-check {
        width: 24px;
        height: 24px;
        border: none;
        border-radius: 999px;
        background: transparent;
        color: #4b5563;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        cursor: pointer;
        padding: 0;
      }
      .photo-card-menu {
        position: absolute;
        top: calc(100% + 4px);
        right: 0;
        min-width: 186px;
        background: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 12px;
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18);
        padding: 0.3rem;
        z-index: 50;
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
      }
      .photo-menu-item {
        width: 100%;
        border: none;
        background: transparent;
        padding: 0.5rem 0.62rem;
        border-radius: 8px;
        display: flex;
        align-items: center;
        gap: 0.42rem;
        text-align: left;
        font-size: 0.82rem;
        font-weight: 500;
        color: #1f2937;
        cursor: pointer;
      }
      .photo-menu-item:active {
        background: #f3f5f9;
      }
      .photo-menu-item.is-danger {
        color: #dc2626;
      }
      .photo-media-box {
        width: 100%;
        height: auto;
        aspect-ratio: 4 / 5;
        border-radius: 10px;
        overflow: hidden;
        background: #e5e9f0;
      }
    }
  `],
})
export class TrashComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly photoService = inject(PhotoService);
  private readonly toast = inject(ToastService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);

  readonly photos = signal<Photo[]>([]);
  readonly total = signal(0);
  readonly hasMore = signal(false);
  readonly loading = signal(false);

  readonly selectedIds = signal<string[]>([]);
  readonly openMenuId = signal<string | null>(null);
  readonly bulkBusy = signal(false);
  readonly emptyingTrash = signal(false);
  readonly activeAction = signal<'restore' | 'delete' | null>(null);

  readonly lightboxOpen = signal(false);
  readonly lightboxIndex = signal(0);

  readonly allLoadedSelected = computed(() => {
    const list = this.photos();
    const sel = this.selectedIds();
    return list.length > 0 && list.every((p) => sel.includes(p.id));
  });

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.openMenuId()) {
      this.openMenuId.set(null);
    }
  }

  ngOnInit(): void {
    this.loadPhotos(false);
  }

  onBackClick(): void {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      void this.router.navigate(['/']);
    }
  }

  loadPhotos(append: boolean): void {
    const offset = append ? this.photos().length : 0;
    this.loading.set(true);

    this.photoService
      .listPhotos({ only_trashed: true, limit: PAGE_SIZE, offset })
      .subscribe({
        next: (res) => {
          this.loading.set(false);
          this.photos.set(append ? [...this.photos(), ...res.items] : res.items);
          this.total.set(res.total);
          this.hasMore.set(res.has_more);
        },
        error: () => {
          this.loading.set(false);
          this.toast.error('No se pudo cargar la papelera.');
        },
      });
  }

  isSelected(photoId: string): boolean {
    return this.selectedIds().includes(photoId);
  }

  toggleSelect(photoId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.selectedIds.update((list) =>
      list.includes(photoId) ? list.filter((id) => id !== photoId) : [...list, photoId]
    );
  }

  togglePhotoMenu(photoId: string, event: Event): void {
    event.stopPropagation();
    this.openMenuId.update((curr) => (curr === photoId ? null : photoId));
  }

  onMenuSelect(photoId: string, event: MouseEvent): void {
    this.openMenuId.set(null);
    this.toggleSelect(photoId, event);
  }

  restoreSingle(photoId: string, event: Event): void {
    event.stopPropagation();
    this.openMenuId.set(null);
    this.executeRestore([photoId], false);
  }

  permanentDeleteSingle(photoId: string, event: Event): void {
    event.stopPropagation();
    this.openMenuId.set(null);
    this.executePermanentDelete([photoId], false);
  }

  selectAllLoaded(): void {
    this.selectedIds.set(this.photos().map((p) => p.id));
  }

  clearSelection(): void {
    this.selectedIds.set([]);
  }

  openLightbox(index: number): void {
    this.lightboxIndex.set(index);
    this.lightboxOpen.set(true);
  }

  restoreSelected(): void {
    const ids = [...this.selectedIds()];
    if (!ids.length) return;
    this.executeRestore(ids, true);
  }

  private executeRestore(ids: string[], clearAll: boolean): void {
    if (!ids.length || this.bulkBusy()) return;

    this.bulkBusy.set(true);
    this.activeAction.set('restore');
    this.photoService.bulkRestorePhotos(ids).subscribe({
      next: (res) => {
        this.bulkBusy.set(false);
        this.activeAction.set(null);
        const removedSet = new Set(ids);
        this.photos.update((list) => list.filter((p) => !removedSet.has(p.id)));
        this.total.update((n) => Math.max(0, n - ids.length));
        if (clearAll) {
          this.clearSelection();
        } else {
          this.selectedIds.update((list) => list.filter((id) => !removedSet.has(id)));
        }
        this.toast.success(
          res.processed_count === 1
            ? 'Foto restaurada a su producto.'
            : `${res.processed_count} fotos restauradas.`
        );
      },
      error: (err: HttpErrorResponse) => {
        this.bulkBusy.set(false);
        this.activeAction.set(null);
        this.toast.error(err.error?.detail || 'No se pudieron restaurar las fotos.');
      },
    });
  }

  permanentDeleteSelected(): void {
    const ids = [...this.selectedIds()];
    if (!ids.length) return;
    this.executePermanentDelete(ids, true);
  }

  private executePermanentDelete(ids: string[], clearAll: boolean): void {
    if (!ids.length || this.bulkBusy()) return;

    if (
      !confirm(
        ids.length === 1
          ? '¿Eliminar DEFINITIVAMENTE esta foto de Cloudflare R2? Esta acción no se puede deshacer.'
          : `¿Eliminar DEFINITIVAMENTE ${ids.length} foto(s) de Cloudflare R2? Esta acción no se puede deshacer.`
      )
    ) {
      return;
    }

    this.bulkBusy.set(true);
    this.activeAction.set('delete');
    this.photoService.bulkPermanentDeletePhotos(ids).subscribe({
      next: (res) => {
        this.bulkBusy.set(false);
        this.activeAction.set(null);
        const removedSet = new Set(ids);
        this.photos.update((list) => list.filter((p) => !removedSet.has(p.id)));
        this.total.update((n) => Math.max(0, n - ids.length));
        if (clearAll) {
          this.clearSelection();
        } else {
          this.selectedIds.update((list) => list.filter((id) => !removedSet.has(id)));
        }
        this.toast.success(`${res.processed_count} foto(s) eliminadas definitivamente de la nube.`);
      },
      error: (err: HttpErrorResponse) => {
        this.bulkBusy.set(false);
        this.activeAction.set(null);
        this.toast.error(err.error?.detail || 'No se pudieron eliminar definitivamente.');
      },
    });
  }

  onEmptyAllTrash(): void {
    if (this.emptyingTrash() || !this.total()) return;
    if (
      !confirm(
        `¿Vaciar TODA la papelera (${this.total()} fotos) de forma definitiva en MySQL y Cloudflare R2?`
      )
    ) {
      return;
    }

    this.emptyingTrash.set(true);
    this.photoService.emptyTrash().subscribe({
      next: () => {
        this.emptyingTrash.set(false);
        this.photos.set([]);
        this.total.set(0);
        this.hasMore.set(false);
        this.clearSelection();
        this.toast.success('Papelera vaciada por completo.');
      },
      error: (err: HttpErrorResponse) => {
        this.emptyingTrash.set(false);
        this.toast.error(err.error?.detail || 'No se pudo vaciar la papelera.');
      },
    });
  }

  formatBytes(bytes: number): string {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    const kb = bytes / 1024;
    if (kb < 1024) return `${kb.toFixed(0)} KB`;
    return `${(kb / 1024).toFixed(2)} MB`;
  }
}
