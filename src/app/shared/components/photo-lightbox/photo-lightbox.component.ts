import { Component, HostListener, computed, inject, input, output, signal } from '@angular/core';

import { Photo } from '../../../core/models/catalog.model';
import { PhotoService } from '../../../core/services/photo.service';
import { ToastService } from '../../../core/services/toast.service';
import { SecureImgComponent } from '../secure-img/secure-img.component';

@Component({
  selector: 'app-photo-lightbox',
  standalone: true,
  imports: [SecureImgComponent],
  template: `
    @if (currentPhoto()) {
      <div class="lightbox-backdrop" (click)="closed.emit()">
        <div class="lightbox-dialog" (click)="$event.stopPropagation()">
          <div class="lightbox-top">
            <span class="lightbox-counter">
              Foto {{ activeIndex() + 1 }} de {{ photos().length }}
              @if (activeIndex() === 0) {
                <span class="cover-pill">PORTADA</span>
              }
            </span>

            <div class="lightbox-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                (click)="downloadCurrent()"
                [disabled]="downloading()"
              >
                {{ downloading() ? 'Bajando...' : '⬇ Descargar foto' }}
              </button>
              <button type="button" class="close-btn" (click)="closed.emit()" aria-label="Cerrar">
                ✕
              </button>
            </div>
          </div>

          <div class="lightbox-stage">
            @if (photos().length > 1) {
              <button type="button" class="nav-arrow nav-prev" (click)="prev()" aria-label="Anterior">
                ‹
              </button>
            }

            <div class="stage-img-wrap">
              <app-secure-img
                [photoId]="currentPhoto()!.id"
                [alt]="currentPhoto()!.original_filename"
                variant="full"
              />
            </div>

            @if (photos().length > 1) {
              <button type="button" class="nav-arrow nav-next" (click)="next()" aria-label="Siguiente">
                ›
              </button>
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .lightbox-backdrop {
      position: fixed;
      inset: 0;
      z-index: 2000;
      background: rgba(15, 23, 42, 0.88);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }
    .lightbox-dialog {
      width: 100%;
      max-width: 920px;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .lightbox-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      color: #ffffff;
    }
    .lightbox-counter {
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }
    .cover-pill {
      background: var(--brand);
      padding: 0.15rem 0.5rem;
      border-radius: 999px;
      font-size: 0.7rem;
    }
    .lightbox-actions {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }
    .btn-sm {
      padding: 0.42rem 0.85rem;
      font-size: 0.85rem;
    }
    .close-btn {
      background: rgba(255, 255, 255, 0.12);
      border: none;
      color: #ffffff;
      width: 36px;
      height: 36px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 1rem;
    }
    .lightbox-stage {
      position: relative;
      height: 75vh;
      background: #020617;
      border-radius: 12px;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .stage-img-wrap {
      width: 100%;
      height: 100%;
    }
    .stage-img-wrap ::ng-deep .secure-image {
      object-fit: contain !important;
    }
    .nav-arrow {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      z-index: 5;
      width: 44px;
      height: 44px;
      border-radius: 999px;
      border: none;
      background: rgba(255, 255, 255, 0.18);
      color: #ffffff;
      font-size: 1.8rem;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .nav-prev { left: 0.85rem; }
    .nav-next { right: 0.85rem; }
  `],
})
export class PhotoLightboxComponent {
  private readonly photoService = inject(PhotoService);
  private readonly toast = inject(ToastService);

  readonly photos = input.required<Photo[]>();
  readonly startIndex = input<number>(0);
  readonly closed = output<void>();

  readonly offsetIndex = signal<number | null>(null);
  readonly downloading = signal(false);

  readonly activeIndex = computed(() => {
    const manual = this.offsetIndex();
    const list = this.photos();
    if (!list.length) {
      return 0;
    }
    const idx = manual !== null ? manual : this.startIndex();
    return Math.min(Math.max(idx, 0), list.length - 1);
  });

  readonly currentPhoto = computed(() => {
    const list = this.photos();
    return list.length ? list[this.activeIndex()] : null;
  });

  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.closed.emit();
    } else if (event.key === 'ArrowRight') {
      this.next();
    } else if (event.key === 'ArrowLeft') {
      this.prev();
    }
  }

  prev(): void {
    const total = this.photos().length;
    if (total <= 1) return;
    this.offsetIndex.set((this.activeIndex() - 1 + total) % total);
  }

  next(): void {
    const total = this.photos().length;
    if (total <= 1) return;
    this.offsetIndex.set((this.activeIndex() + 1) % total);
  }

  downloadCurrent(): void {
    const photo = this.currentPhoto();
    if (!photo || this.downloading()) return;
    this.downloading.set(true);
    this.photoService.downloadSinglePhoto(photo.id, photo.original_filename).subscribe({
      next: () => {
        this.downloading.set(false);
        this.toast.success('Foto descargada');
      },
      error: () => {
        this.downloading.set(false);
        this.toast.error('No se pudo descargar la foto');
      },
    });
  }
}
