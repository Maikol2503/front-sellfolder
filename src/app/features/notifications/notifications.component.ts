import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { NotificationItem } from '../../core/models/notification.model';
import { NotificationService } from '../../core/services/notification.service';
import { PwaInstallService } from '../../core/services/pwa-install.service';
import { ToastService } from '../../core/services/toast.service';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';

const PAGE_SIZE = 30;
const AUTO_SEEN_DELAY_MS = 1800;

@Component({
  selector: 'app-notifications',
  standalone: true,
  imports: [DatePipe, RouterLink, SecureImgComponent],
  template: `
    <div
      class="notifications-page"
      (touchstart)="onTouchStart($event)"
      (touchmove)="onTouchMove($event)"
      (touchend)="onTouchEnd()"
    >
      @if (pullDistance() > 0 || refreshing()) {
        <div
          class="pull-refresh-indicator"
          [style.height.px]="refreshing() ? 42 : pullDistance()"
          [class.is-ready]="pullDistance() >= 60"
        >
          @if (refreshing()) {
            <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
            <span>Actualizando notificaciones...</span>
          } @else if (pullDistance() >= 60) {
            <span>↻ Suelta para actualizar</span>
          } @else {
            <span>↓ Desliza para actualizar</span>
          }
        </div>
      }

      <header class="page-head">
        <div class="head-left">
          <h1>Notificaciones</h1>
          @if (notifService.unreadCount() > 0) {
            <span class="unread-pill">{{ notifService.unreadCount() }} nuevas</span>
          }

          <div class="segmented-tabs">
            <button
              type="button"
              class="seg-btn"
              [class.seg-active]="!onlyUnread()"
              (click)="setFilter(false)"
            >
              Todas
            </button>
            <button
              type="button"
              class="seg-btn"
              [class.seg-active]="onlyUnread()"
              (click)="setFilter(true)"
            >
              Sin leer
            </button>
          </div>
        </div>

        <div class="head-right">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            [disabled]="loading()"
            (click)="reloadNotifications()"
            title="Buscar nuevas notificaciones"
          >
            @if (loading() && items().length > 0) {
              <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
            } @else {
              <span>↻</span>
            }
            <span>Actualizar</span>
          </button>

          @if (notifService.browserPermission() === 'default') {
            <button
              type="button"
              class="btn btn-primary btn-sm"
              (click)="notifService.requestBrowserPermission()"
            >
              <span>🔔 Activar avisos en móvil / PC</span>
            </button>
          } @else if (notifService.browserPermission() === 'granted') {
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              (click)="notifService.sendTestDeviceNotification()"
              title="Enviar una notificación push de prueba a este dispositivo"
            >
              <span>🔔 Probar aviso</span>
            </button>
          } @else if (notifService.browserPermission() === 'denied') {
            <span
              class="perm-blocked-pill"
              title="Permiso bloqueado en este navegador. Habilítalo desde el candado de la barra de direcciones."
            >
              🔕 Avisos bloqueados en navegador
            </span>
          }

          @if (notifService.unreadCount() > 0) {
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              [disabled]="markingAll()"
              (click)="markAllReadManual()"
            >
              @if (markingAll()) {
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
              }
              <span>✓ Marcar todas como vistas</span>
            </button>
          }
        </div>
      </header>

      @if (notifService.browserPermission() === 'default') {
        <div class="push-prompt-banner">
          <div class="push-prompt-text">
            <strong>¿Quieres que te salten los avisos en el móvil y en el PC?</strong>
            <span>
              Activa las notificaciones para enterarte en la barra superior aunque salgas de la web.
            </span>
          </div>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            (click)="notifService.requestBrowserPermission()"
          >
            Activar ahora
          </button>
        </div>
      } @else if (pwaInstall.isIosDevice() && !pwaInstall.isStandalone()) {
        <div class="push-prompt-banner">
          <div class="push-prompt-text">
            <strong>Para recibir avisos en iPhone/iPad fuera de Safari</strong>
            <span>
              Pulsa <strong>Compartir (⬆️)</strong> y elige <strong>«Añadir a pantalla de inicio»</strong>; después abre la app y activa los avisos.
            </span>
          </div>
        </div>
      }

      @if (loading() && items().length === 0) {
        <div class="sf-page-loader">
          <span class="sf-spinner sf-spinner-dark sf-spinner-lg"></span>
        </div>
      } @else if (items().length === 0) {
        <div class="empty-state">
          <div class="empty-icon">🔔</div>
          <h2>{{ onlyUnread() ? 'No tienes notificaciones nuevas' : 'Sin notificaciones aún' }}</h2>
          <p>
            Cuando alguien marque como vendido o elimine un producto del que tengas una carpeta apartada,
            te avisaremos aquí para que lo retires de tus anuncios.
          </p>
        </div>
      } @else {
        <div class="notif-list">
          @for (n of items(); track n.id) {
            <article class="notif-card card" [class.is-unread]="isVisuallyNew(n)">
              <!-- MINIATURA DEL PRODUCTO VENDIDO / ELIMINADO -->
              <div class="notif-thumb-wrap">
                @if (n.thumbnail_data_url) {
                  <img
                    [src]="n.thumbnail_data_url"
                    [alt]="n.title"
                    class="notif-thumb-img"
                  />
                } @else if (n.cover_photo_id) {
                  <app-secure-img
                    [photoId]="n.cover_photo_id"
                    [alt]="n.title"
                    class="notif-thumb-secure"
                  />
                } @else {
                  <div class="notif-thumb-fallback">
                    {{ n.event_type === 'PRODUCT_SOLD' ? '💰' : '🗑️' }}
                  </div>
                }
                <span
                  class="event-mini-badge"
                  [class.is-sold]="n.event_type === 'PRODUCT_SOLD'"
                  [title]="n.event_type === 'PRODUCT_SOLD' ? 'Vendido' : 'Eliminado'"
                >
                  {{ n.event_type === 'PRODUCT_SOLD' ? '💰' : '🗑️' }}
                </span>
              </div>

              <div class="notif-body">
                <div class="notif-top">
                  <strong class="notif-title">{{ n.title }}</strong>
                  @if (isVisuallyNew(n)) {
                    <span class="status-badge is-new">Nueva</span>
                  } @else {
                    <span class="status-badge is-seen">Vista</span>
                  }
                </div>

                <p class="notif-msg">{{ n.message }}</p>

                <div class="notif-meta">
                  <span>{{ n.created_at | date: 'dd/MM/yyyy HH:mm' }}</span>
                  @if (n.folder_number) {
                    <span>· Carpeta {{ n.folder_number }}</span>
                  }
                  @if (!n.product_id) {
                    <span class="deleted-tag">· Producto eliminado</span>
                  }
                </div>
              </div>

              <div class="notif-actions">
                @if (n.product_id) {
                  <a
                    [routerLink]="['/products', n.product_id]"
                    class="btn btn-secondary btn-xs"
                    (click)="!n.is_read && markOneRead(n)"
                  >
                    Ver producto
                  </a>
                }
                @if (!n.is_read) {
                  <button
                    type="button"
                    class="btn btn-primary btn-xs"
                    (click)="markOneRead(n)"
                  >
                    ✓ Vista
                  </button>
                }
              </div>
            </article>
          }
        </div>

        @if (hasMore()) {
          <div class="load-more-row">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              [disabled]="loading()"
              (click)="load(true)"
            >
              @if (loading()) {
                <span class="sf-spinner sf-spinner-dark sf-spinner-xs"></span>
              }
              <span>{{ loading() ? 'Cargando...' : 'Cargar más' }}</span>
            </button>
          </div>
        }
      }
    </div>
  `,
  styles: [`
    .notifications-page {
      max-width: 1040px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 1.15rem;
    }
    .pull-refresh-indicator {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      overflow: hidden;
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--text-muted);
      background: #f8fafc;
      border-radius: 10px;
      transition: height 0.14s ease, color 0.14s ease;
    }
    .pull-refresh-indicator.is-ready {
      color: var(--brand);
    }
    .page-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.85rem;
    }
    .head-left {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.75rem;
    }
    .head-left h1 {
      margin: 0;
      font-size: 1.35rem;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .unread-pill {
      background: var(--danger-soft);
      color: var(--danger);
      font-size: 0.76rem;
      font-weight: 700;
      padding: 0.2rem 0.6rem;
      border-radius: 999px;
    }
    .segmented-tabs {
      display: inline-flex;
      background: var(--bg-subtle);
      padding: 0.2rem;
      border-radius: var(--radius-pill);
      gap: 0.1rem;
    }
    .seg-btn {
      border: none;
      background: transparent;
      padding: 0.36rem 0.85rem;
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
    .head-right {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .perm-blocked-pill {
      font-size: 0.76rem;
      font-weight: 600;
      color: var(--text-muted);
      background: var(--bg-subtle);
      padding: 0.32rem 0.7rem;
      border-radius: 999px;
    }
    .push-prompt-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.75rem;
      padding: 0.9rem 1.05rem;
      border-radius: var(--radius-lg);
      border: none;
      background: var(--brand-soft);
    }
    .push-prompt-text {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      font-size: 0.84rem;
      color: var(--brand-on-soft);
    }
    .push-prompt-text span {
      font-size: 0.79rem;
      color: var(--brand);
    }
    .btn-sm {
      padding: 0.42rem 0.82rem;
      font-size: 0.81rem;
    }
    .btn-xs {
      padding: 0.34rem 0.65rem;
      font-size: 0.77rem;
    }

    .notif-list {
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }
    .notif-card {
      padding: 0.95rem 1.1rem;
      display: flex;
      align-items: center;
      gap: 1rem;
      border: none;
      border-radius: var(--radius-lg);
      background: var(--bg-card);
    }
    .notif-card.is-unread {
      background: var(--brand-soft);
    }

    .notif-thumb-wrap {
      position: relative;
      width: 60px;
      height: 60px;
      border-radius: var(--radius-md);
      overflow: hidden;
      background: var(--bg-media);
      border: none;
      flex-shrink: 0;
    }
    .notif-thumb-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }
    .notif-thumb-secure {
      width: 100%;
      height: 100%;
      display: block;
    }
    .notif-thumb-fallback {
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.35rem;
    }
    .event-mini-badge {
      position: absolute;
      right: 3px;
      bottom: 3px;
      width: 20px;
      height: 20px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.94);
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.18);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.68rem;
      line-height: 1;
    }

    .notif-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .notif-top {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.45rem;
    }
    .notif-title {
      font-size: 0.93rem;
      color: var(--text-primary);
    }
    .status-badge {
      font-size: 0.68rem;
      font-weight: 700;
      padding: 0.12rem 0.48rem;
      border-radius: 999px;
      letter-spacing: 0.02em;
      text-transform: uppercase;
    }
    .status-badge.is-new {
      background: var(--selected-bg);
      color: var(--selected-text);
      border: none;
    }
    .status-badge.is-seen {
      background: #f1f5f9;
      color: #64748b;
    }
    .notif-msg {
      margin: 0;
      font-size: 0.85rem;
      line-height: 1.44;
      color: var(--text-secondary);
    }
    .notif-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      font-size: 0.76rem;
      color: var(--text-muted);
    }
    .deleted-tag {
      color: var(--danger);
      font-weight: 600;
    }
    .notif-actions {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      flex-shrink: 0;
    }

    .empty-state {
      min-height: 300px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      gap: 0.45rem;
      padding: 2rem 1rem;
    }
    .empty-icon {
      font-size: 2rem;
    }
    .empty-state h2 {
      margin: 0.2rem 0 0;
      font-size: 1.06rem;
    }
    .empty-state p {
      margin: 0;
      font-size: 0.86rem;
      color: var(--text-muted);
      max-width: 440px;
      line-height: 1.45;
    }
    .load-more-row {
      display: flex;
      justify-content: center;
      padding-top: 0.4rem;
    }

    @media (max-width: 980px) {
      .notifications-page {
        background: #ffffff;
        padding: 0.75rem 0.9rem 2rem;
        min-height: calc(100vh - 54px);
        gap: 0.85rem;
      }
      .head-left h1 {
        font-size: 1.15rem;
      }
      .segmented-tabs {
        background: var(--bg-subtle);
      }
      .push-prompt-banner {
        border: none;
        border-radius: var(--radius-lg);
        background: var(--brand-soft);
      }
      .notif-card {
        border: none;
        box-shadow: none;
        border-radius: var(--radius-lg);
        background: var(--bg-card);
        padding: 0.8rem 0.85rem;
        gap: 0.75rem;
      }
      .notif-card.is-unread {
        background: var(--brand-soft);
      }
      .notif-thumb-wrap {
        border: none;
        border-radius: var(--radius-md);
        background: var(--bg-media);
      }
      .notif-actions .btn {
        border-radius: 999px;
      }
    }

    @media (max-width: 720px) {
      .notif-card {
        flex-wrap: wrap;
      }
      .notif-actions {
        width: 100%;
        justify-content: flex-end;
      }
    }
  `],
})
export class NotificationsComponent implements OnInit, OnDestroy {
  readonly notifService = inject(NotificationService);
  readonly pwaInstall = inject(PwaInstallService);
  private readonly toast = inject(ToastService);

  readonly items = signal<NotificationItem[]>([]);
  readonly hasMore = signal(false);
  readonly loading = signal(false);
  readonly refreshing = signal(false);
  readonly pullDistance = signal(0);
  readonly markingAll = signal(false);
  readonly onlyUnread = signal(false);

  // Conserva qué notificaciones llegaron sin leer en esta visita para resaltarlas como 'Nueva'
  private readonly sessionNewIds = new Set<string>();
  private autoSeenTimer: ReturnType<typeof setTimeout> | null = null;
  private touchStartY: number | null = null;

  ngOnInit(): void {
    this.load(false);
  }

  ngOnDestroy(): void {
    if (this.autoSeenTimer) {
      clearTimeout(this.autoSeenTimer);
    }
  }

  isVisuallyNew(n: NotificationItem): boolean {
    return !n.is_read || this.sessionNewIds.has(n.id);
  }

  setFilter(unreadOnly: boolean): void {
    this.onlyUnread.set(unreadOnly);
    this.load(false);
  }

  reloadNotifications(): void {
    if (this.loading()) return;
    this.refreshing.set(true);
    this.load(false);
  }

  onTouchStart(event: TouchEvent): void {
    if (this.loading() || event.touches.length !== 1) return;
    const scrollTop = typeof window !== 'undefined' ? window.scrollY || document.documentElement.scrollTop : 0;
    if (scrollTop <= 2) {
      this.touchStartY = event.touches[0].clientY;
    } else {
      this.touchStartY = null;
    }
  }

  onTouchMove(event: TouchEvent): void {
    if (this.touchStartY === null || event.touches.length !== 1) return;
    const delta = event.touches[0].clientY - this.touchStartY;
    if (delta > 10) {
      this.pullDistance.set(Math.min(78, Math.round((delta - 10) * 0.55)));
    } else {
      this.pullDistance.set(0);
    }
  }

  onTouchEnd(): void {
    const pulled = this.pullDistance();
    this.touchStartY = null;
    this.pullDistance.set(0);
    if (pulled >= 60 && !this.loading()) {
      this.reloadNotifications();
    }
  }

  load(append: boolean): void {
    const offset = append ? this.items().length : 0;
    this.loading.set(true);

    if (!append) {
      this.sessionNewIds.clear();
    }

    this.notifService.listNotifications(this.onlyUnread(), PAGE_SIZE, offset).subscribe({
      next: (res) => {
        this.loading.set(false);
        this.refreshing.set(false);
        for (const item of res.items) {
          if (!item.is_read) {
            this.sessionNewIds.add(item.id);
          }
        }
        this.items.set(append ? [...this.items(), ...res.items] : res.items);
        this.hasMore.set(res.has_more);

        if (!this.onlyUnread() && res.unread_count > 0) {
          this.scheduleAutoMarkSeen();
        }
      },
      error: () => {
        this.loading.set(false);
        this.refreshing.set(false);
        this.toast.error('No se pudieron cargar las notificaciones.');
      },
    });
  }

  private scheduleAutoMarkSeen(): void {
    if (this.autoSeenTimer) {
      clearTimeout(this.autoSeenTimer);
    }
    this.autoSeenTimer = setTimeout(() => {
      this.autoSeenTimer = null;
      if (this.notifService.unreadCount() <= 0) return;
      this.notifService.markAllRead().subscribe({
        next: () => {
          // Marca is_read=true en memoria manteniendo el badge 'Nueva' durante esta visita
          this.items.update((list) => list.map((item) => ({ ...item, is_read: true })));
        },
      });
    }, AUTO_SEEN_DELAY_MS);
  }

  markOneRead(n: NotificationItem): void {
    if (n.is_read) {
      this.sessionNewIds.delete(n.id);
      return;
    }
    this.notifService.markRead(n.id).subscribe({
      next: (updated) => {
        this.sessionNewIds.delete(n.id);
        if (this.onlyUnread()) {
          this.items.update((list) => list.filter((item) => item.id !== n.id));
        } else {
          this.items.update((list) =>
            list.map((item) => (item.id === n.id ? updated : item))
          );
        }
      },
    });
  }

  markAllReadManual(): void {
    if (this.markingAll()) return;
    if (this.autoSeenTimer) {
      clearTimeout(this.autoSeenTimer);
      this.autoSeenTimer = null;
    }
    this.markingAll.set(true);
    this.notifService.markAllRead().subscribe({
      next: () => {
        this.markingAll.set(false);
        this.sessionNewIds.clear();
        if (this.onlyUnread()) {
          this.items.set([]);
        } else {
          this.items.update((list) => list.map((item) => ({ ...item, is_read: true })));
        }
        this.toast.success('Todas las notificaciones marcadas como vistas.');
      },
      error: () => {
        this.markingAll.set(false);
        this.toast.error('No se pudieron marcar como vistas.');
      },
    });
  }
}
