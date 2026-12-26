import { Component, effect, inject, input, signal } from '@angular/core';

import { PhotoService } from '../../../core/services/photo.service';

@Component({
  selector: 'app-secure-img',
  standalone: true,
  template: `
    @if (loading()) {
      <div class="img-skeleton" aria-hidden="true"></div>
    } @else if (objectUrl()) {
      <img [src]="objectUrl()!" [alt]="alt()" class="secure-image" loading="lazy" />
    } @else {
      <div class="img-empty">
        <span>📷</span>
      </div>
    }
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
      height: 100%;
    }
    .secure-image {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .img-skeleton {
      width: 100%;
      height: 100%;
      background: linear-gradient(90deg, #e2e8f0 25%, #f1f5f9 50%, #e2e8f0 75%);
      background-size: 200% 100%;
      animation: pulse 1.3s infinite;
    }
    .img-empty {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f1f5f9;
      color: #94a3b8;
      font-size: 1.5rem;
    }
    @keyframes pulse {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }
  `],
})
export class SecureImgComponent {
  private readonly photoService = inject(PhotoService);

  readonly photoId = input<string | null | undefined>(null);
  readonly alt = input<string>('Foto de producto');

  readonly loading = signal(false);
  readonly objectUrl = signal<string | null>(null);

  constructor() {
    effect((onCleanup) => {
      const id = this.photoId();
      if (!id) {
        this.loading.set(false);
        this.objectUrl.set(null);
        return;
      }

      this.loading.set(true);
      const sub = this.photoService.getPhotoObjectUrl(id).subscribe({
        next: (url) => {
          this.objectUrl.set(url);
          this.loading.set(false);
        },
        error: () => {
          this.objectUrl.set(null);
          this.loading.set(false);
        },
      });

      onCleanup(() => sub.unsubscribe());
    });
  }
}
