import { Component, effect, inject, input, signal } from '@angular/core';
import { Subscription } from 'rxjs';

import { PhotoService, PhotoVariant } from '../../../core/services/photo.service';

@Component({
  selector: 'app-secure-img',
  standalone: true,
  template: `
    @if (loading()) {
      <div class="img-skeleton" aria-hidden="true"></div>
    } @else if (objectUrl()) {
      <img
        [src]="objectUrl()!"
        [alt]="alt()"
        class="secure-image"
        loading="lazy"
        (error)="onImageError()"
      />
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
      background: linear-gradient(90deg, var(--bg-media) 25%, var(--bg-card) 50%, var(--bg-media) 75%);
      background-size: 200% 100%;
      animation: pulse 1.3s infinite;
    }
    .img-empty {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--bg-card);
      color: var(--text-muted);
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
  readonly variant = input<PhotoVariant>('thumb');

  readonly loading = signal(false);
  readonly objectUrl = signal<string | null>(null);

  private activeSub: Subscription | null = null;
  private retriedExpired = false;
  private proxyTried = false;
  private startedAtMs = 0;

  constructor() {
    effect((onCleanup) => {
      const id = this.photoId();
      const variant = this.variant();
      this.retriedExpired = false;
      this.proxyTried = false;

      if (!id) {
        this.loading.set(false);
        this.objectUrl.set(null);
        return;
      }

      this.fetchUrl(id, variant, false);

      onCleanup(() => {
        this.activeSub?.unsubscribe();
        this.activeSub = null;
      });
    });
  }

  onImageError(): void {
    const id = this.photoId();
    if (!id || this.proxyTried) {
      this.objectUrl.set(null);
      return;
    }
    const elapsedMs = Date.now() - this.startedAtMs;
    // Un fallo lento (>5 s) indica bloqueo sobrevenido hacia R2 a mitad de sesión
    // (no una URL caducada, que falla en <1 s): activar modo proxy global y descargar por backend.
    const networkBlocked = elapsedMs > 5000;
    if (networkBlocked) {
      this.photoService.notifyDirectDeliveryBlocked();
    } else if (!this.retriedExpired) {
      // Renovación transparente si la Presigned URL expiró en una pestaña inactiva
      this.retriedExpired = true;
      this.fetchUrl(id, this.variant(), true);
      return;
    }
    // Último recurso: descargar por el proxy autenticado de la API (pasa por el backend).
    this.proxyTried = true;
    this.loading.set(true);
    this.activeSub?.unsubscribe();
    this.activeSub = this.photoService.getPhotoProxyUrl(id, this.variant()).subscribe({
      next: (url) => {
        this.objectUrl.set(url);
        this.loading.set(false);
      },
      error: () => {
        this.objectUrl.set(null);
        this.loading.set(false);
      },
    });
  }

  private fetchUrl(id: string, variant: PhotoVariant, forceRefresh: boolean): void {
    this.activeSub?.unsubscribe();
    this.loading.set(true);
    this.startedAtMs = Date.now();
    this.activeSub = this.photoService.getPhotoUrl(id, variant, forceRefresh).subscribe({
      next: (url) => {
        this.objectUrl.set(url);
        this.loading.set(false);
      },
      error: () => {
        this.objectUrl.set(null);
        this.loading.set(false);
      },
    });
  }
}
