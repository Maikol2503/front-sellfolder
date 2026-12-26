import { Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';

import { AuthService } from '../../core/services/auth.service';
import { CatalogService } from '../../core/services/catalog.service';
import { LayoutStateService } from '../../core/services/layout-state.service';
import { NotificationService } from '../../core/services/notification.service';
import { ToastService } from '../../core/services/toast.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, FormsModule],
  template: `
    @if (layout.mobileSidebarOpen()) {
      <div class="sidebar-backdrop" (click)="layout.closeMobileSidebar()"></div>
    }

    <aside class="sidebar" [class.sidebar-open]="layout.mobileSidebarOpen()">
      <div class="sidebar-top">
        <!-- SELECTOR DE ESPACIO DE TRABAJO ESTILO NOTION / LINEAR / SLACK -->
        <div class="ws-dropdown-host" (click)="$event.stopPropagation()">
          <button
            type="button"
            class="ws-trigger"
            [class.is-open]="wsMenuOpen()"
            (click)="toggleWsMenu()"
            title="Cambiar o crear espacio de trabajo"
          >
            <div class="brand-logo">{{ activeStoreInitials() }}</div>
            <div class="brand-meta">
              <span class="brand-title">{{ auth.activeTenant()?.name || 'SellFolder' }}</span>
              <span class="brand-sub">{{ auth.isOwner() ? 'Propietario' : 'Invitado' }}</span>
            </div>
            <svg
              class="ws-chevron"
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
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>

          @if (wsMenuOpen()) {
            <div class="ws-popover">
              <div class="ws-popover-label">ESPACIOS DE TRABAJO</div>

              <div class="ws-popover-list">
                @for (item of auth.availableStores(); track item.tenant.id) {
                  <button
                    type="button"
                    class="ws-popover-item"
                    [class.is-current]="item.tenant.id === auth.activeTenant()?.id"
                    (click)="selectStore(item.tenant.id)"
                  >
                    <div class="ws-mini-avatar">{{ storeInitials(item.tenant.name) }}</div>
                    <div class="ws-item-info">
                      <span class="ws-item-name">{{ item.tenant.name }}</span>
                      <span class="ws-item-role">
                        {{ item.permissions.is_owner ? 'Propietario' : 'Invitado' }}
                      </span>
                    </div>
                    @if (item.tenant.id === auth.activeTenant()?.id) {
                      <span class="ws-check">✓</span>
                    }
                  </button>
                }
              </div>

              <div class="ws-popover-divider"></div>

              @if (!creatingStoreOpen()) {
                <button
                  type="button"
                  class="ws-create-btn"
                  (click)="creatingStoreOpen.set(true)"
                >
                  <span>＋</span>
                  <span>Crear nuevo espacio</span>
                </button>
              } @else {
                <form class="new-store-form" (submit)="submitCreateOwnStore($event)">
                  <input
                    type="text"
                    class="input new-store-input"
                    name="newStoreName"
                    [(ngModel)]="newStoreName"
                    placeholder="Nombre del nuevo espacio..."
                    maxlength="80"
                    required
                  />
                  <div class="new-store-actions">
                    <button
                      type="submit"
                      class="btn btn-primary btn-xs-store"
                      [disabled]="creatingStoreBusy() || newStoreName.trim().length < 2"
                    >
                      {{ creatingStoreBusy() ? '...' : 'Crear' }}
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-xs-store"
                      [disabled]="creatingStoreBusy()"
                      (click)="cancelCreateOwnStore()"
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              }
            </div>
          }
        </div>

        @if (auth.hasPermission('can_create')) {
          <div class="drive-new-wrap">
            <label
              class="drive-new-btn"
              title="Seleccionar fotos de la galería para crear un nuevo producto"
            >
              <span class="drive-plus">＋</span>
              <span>Nuevo producto</span>
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                (change)="onNewGarmentFilesPicked($event)"
                hidden
              />
            </label>
          </div>
        }

        <div class="nav-group-label">MENÚ</div>
        <nav class="nav-list">
          <a
            routerLink="/"
            routerLinkActive="nav-active"
            [routerLinkActiveOptions]="{ exact: true }"
            class="nav-item"
            (click)="layout.closeMobileSidebar()"
          >
            <span class="nav-icon">📦</span>
            <span>Productos</span>
          </a>

          <a
            routerLink="/notifications"
            routerLinkActive="nav-active"
            class="nav-item"
            (click)="layout.closeMobileSidebar()"
          >
            <span class="nav-icon">🔔</span>
            <span class="nav-label-grow">Notificaciones</span>
            @if (notifications.unreadCount() > 0) {
              <span class="nav-badge">{{ notifications.unreadCount() }}</span>
            }
          </a>

          @if (auth.hasPermission('can_manage_team')) {
            <a
              routerLink="/team"
              routerLinkActive="nav-active"
              class="nav-item"
              (click)="layout.closeMobileSidebar()"
            >
              <span class="nav-icon">👥</span>
              <span>Invitados</span>
            </a>
          }

          @if (auth.hasPermission('can_delete')) {
            <a
              routerLink="/trash"
              routerLinkActive="nav-active"
              class="nav-item"
              (click)="layout.closeMobileSidebar()"
            >
              <span class="nav-icon">🗑️</span>
              <span>Papelera</span>
            </a>
          }

          @if (auth.isOwner()) {
            <a
              routerLink="/audit"
              routerLinkActive="nav-active"
              class="nav-item"
              (click)="layout.closeMobileSidebar()"
            >
              <span class="nav-icon">🛡️</span>
              <span>Actividad</span>
            </a>

            <a
              routerLink="/settings"
              routerLinkActive="nav-active"
              class="nav-item"
              (click)="layout.closeMobileSidebar()"
            >
              <span class="nav-icon">⚙️</span>
              <span>Configuración</span>
            </a>
          }
        </nav>
      </div>

      <div class="sidebar-footer">
        <div class="user-row">
          <div class="user-avatar">{{ initials() }}</div>
          <div class="user-info">
            <div class="user-name">{{ auth.user()?.full_name }}</div>
            <div class="user-role">{{ auth.user()?.email }}</div>
          </div>
        </div>

        <button type="button" class="logout-btn" (click)="auth.logout()" title="Cerrar sesión">
          Salir
        </button>
      </div>
    </aside>
  `,
  styles: [`
    .sidebar {
      width: 244px;
      min-height: 100vh;
      background: var(--bg-sidebar);
      border-right: 1px solid var(--border-color);
      color: var(--text-primary);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 0.95rem 0.8rem;
      position: sticky;
      top: 0;
      height: 100vh;
      flex-shrink: 0;
      z-index: 50;
    }

    /* Selector estilo Notion / Linear */
    .ws-dropdown-host {
      position: relative;
      margin-bottom: 0.95rem;
    }
    .ws-trigger {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.45rem 0.55rem;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      text-align: left;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }
    .ws-trigger:hover,
    .ws-trigger.is-open {
      background: var(--bg-app);
      border-color: var(--border-subtle);
    }
    .brand-logo {
      width: 34px;
      height: 34px;
      border-radius: 9px;
      background: #0f172a;
      color: #ffffff;
      font-weight: 800;
      font-size: 0.8rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .brand-meta {
      flex: 1;
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .brand-title {
      font-weight: 700;
      font-size: 0.9rem;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      letter-spacing: -0.01em;
    }
    .brand-sub {
      font-size: 0.72rem;
      color: var(--text-muted);
    }
    .ws-chevron {
      color: #94a3b8;
      flex-shrink: 0;
    }

    .ws-popover {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      right: 0;
      background: #ffffff;
      border: 1px solid var(--border-color);
      border-radius: 12px;
      box-shadow: 0 12px 28px -6px rgba(15, 23, 42, 0.14);
      padding: 0.4rem;
      z-index: 65;
    }
    .ws-popover-label {
      padding: 0.35rem 0.55rem 0.3rem;
      font-size: 0.65rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: #94a3b8;
    }
    .ws-popover-list {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      max-height: 210px;
      overflow-y: auto;
    }
    .ws-popover-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.55rem;
      padding: 0.45rem 0.55rem;
      border: none;
      border-radius: 8px;
      background: transparent;
      text-align: left;
      cursor: pointer;
    }
    .ws-popover-item:hover {
      background: var(--bg-app);
    }
    .ws-popover-item.is-current {
      background: #f8fafc;
    }
    .ws-mini-avatar {
      width: 26px;
      height: 26px;
      border-radius: 6px;
      background: var(--bg-subtle);
      color: var(--text-primary);
      font-weight: 700;
      font-size: 0.7rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .ws-item-info {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .ws-item-name {
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ws-item-role {
      font-size: 0.69rem;
      color: var(--text-muted);
    }
    .ws-check {
      color: var(--brand);
      font-weight: 800;
      font-size: 0.82rem;
    }
    .ws-popover-divider {
      height: 1px;
      background: var(--border-subtle);
      margin: 0.35rem 0.25rem;
    }
    .ws-create-btn {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.46rem 0.55rem;
      border: none;
      border-radius: 8px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      text-align: left;
    }
    .ws-create-btn:hover {
      background: var(--bg-app);
      color: var(--text-primary);
    }
    .new-store-form {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      padding: 0.35rem;
    }
    .new-store-input {
      padding: 0.38rem 0.55rem;
      font-size: 0.8rem;
    }
    .new-store-actions {
      display: flex;
      gap: 0.35rem;
    }
    .btn-xs-store {
      padding: 0.28rem 0.55rem;
      font-size: 0.75rem;
      flex: 1;
    }

    .drive-new-wrap {
      padding: 0 0.25rem 1rem;
    }
    .drive-new-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.7rem 1.1rem 0.7rem 0.92rem;
      border-radius: 14px;
      border: 1px solid var(--border-color);
      background: #ffffff;
      color: var(--text-primary);
      font-size: 0.88rem;
      font-weight: 600;
      box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06), 0 4px 10px rgba(15, 23, 42, 0.04);
      cursor: pointer;
      transition: transform 0.14s ease, box-shadow 0.14s ease, background 0.14s ease;
    }
    .drive-new-btn:hover {
      background: #f8fafc;
      box-shadow: 0 4px 12px rgba(15, 23, 42, 0.1);
      transform: translateY(-1px);
    }
    .drive-plus {
      font-size: 1.22rem;
      line-height: 1;
      font-weight: 700;
      color: var(--brand);
    }
    .nav-group-label {
      padding: 0.3rem 0.65rem 0.4rem;
      font-size: 0.67rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: #94a3b8;
    }
    .nav-list {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }
    .nav-item {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.56rem 0.68rem;
      border-radius: 9px;
      color: var(--text-secondary);
      font-weight: 500;
      font-size: 0.87rem;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .nav-item:hover {
      background: var(--bg-app);
      color: var(--text-primary);
    }
    .nav-active {
      background: #0f172a !important;
      color: #ffffff !important;
      font-weight: 600;
    }
    .nav-icon {
      font-size: 0.96rem;
      width: 1.25rem;
      text-align: center;
    }
    .nav-label-grow {
      flex: 1;
    }
    .nav-badge {
      background: var(--danger);
      color: #ffffff;
      font-size: 0.7rem;
      font-weight: 700;
      padding: 0.08rem 0.44rem;
      border-radius: 999px;
      line-height: 1.3;
    }
    .sidebar-footer {
      border-top: 1px solid var(--border-subtle);
      padding: 0.85rem 0.35rem 0.15rem;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }
    .user-row {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      min-width: 0;
    }
    .user-avatar {
      width: 30px;
      height: 30px;
      border-radius: 999px;
      background: var(--bg-subtle);
      color: var(--text-primary);
      font-weight: 700;
      font-size: 0.74rem;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .user-info {
      min-width: 0;
    }
    .user-name {
      font-size: 0.82rem;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .user-role {
      font-size: 0.7rem;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .logout-btn {
      background: transparent;
      border: 1px solid var(--border-color);
      color: var(--text-secondary);
      font-size: 0.75rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0.3rem 0.58rem;
      border-radius: 7px;
      flex-shrink: 0;
    }
    .logout-btn:hover {
      background: var(--danger-soft);
      border-color: #fecaca;
      color: var(--danger);
    }
    .sidebar-backdrop {
      display: none;
    }

    @media (max-width: 960px) {
      .sidebar {
        position: fixed;
        left: 0;
        top: 0;
        bottom: 0;
        transform: translateX(-100%);
        transition: transform 0.2s ease;
        box-shadow: var(--shadow-md);
      }
      .sidebar.sidebar-open {
        transform: translateX(0);
      }
      .sidebar-backdrop {
        display: block;
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.38);
        z-index: 40;
      }
    }
  `],
})
export class SidebarComponent implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  readonly catalog = inject(CatalogService);
  readonly layout = inject(LayoutStateService);
  readonly notifications = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly wsMenuOpen = signal(false);
  readonly creatingStoreOpen = signal(false);
  readonly creatingStoreBusy = signal(false);
  newStoreName = '';

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.wsMenuOpen()) {
      this.wsMenuOpen.set(false);
      this.cancelCreateOwnStore();
    }
  }

  @HostListener('window:focus')
  onWindowFocus(): void {
    if (this.auth.isAuthenticated()) {
      this.notifications.refreshUnreadCount();
    }
  }

  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible' && this.auth.isAuthenticated()) {
      this.notifications.refreshUnreadCount();
    }
  }

  ngOnInit(): void {
    this.notifications.refreshUnreadCount();
    this.pollTimer = setInterval(() => {
      if (this.auth.isAuthenticated()) {
        this.notifications.refreshUnreadCount();
      }
    }, 300_000);
  }

  ngOnDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
    }
  }

  toggleWsMenu(): void {
    this.wsMenuOpen.update((v) => !v);
    if (!this.wsMenuOpen()) {
      this.cancelCreateOwnStore();
    }
  }

  onNewGarmentFilesPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      const files = Array.from(input.files);
      input.value = '';
      this.layout.closeMobileSidebar();
      this.catalog.startVirtualGarmentFromFiles(files);
    }
  }

  readonly initials = computed(() => {
    const name = this.auth.user()?.full_name?.trim() || 'U';
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
  });

  readonly activeStoreInitials = computed(() => {
    return this.storeInitials(this.auth.activeTenant()?.name || 'SF');
  });

  storeInitials(name: string): string {
    return (name || 'SF')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
  }

  selectStore(targetId: string): void {
    this.wsMenuOpen.set(false);
    this.cancelCreateOwnStore();
    if (!targetId || targetId === this.auth.activeTenant()?.id) return;

    this.auth.switchTenant(targetId).subscribe({
      next: (res) => {
        this.layout.closeMobileSidebar();
        this.notifications.refreshUnreadCount();
        this.toast.success(`Espacio activo: ${res.active_tenant.name}`);
        void this.router.navigate(['/']);
      },
      error: () => this.toast.error('No se pudo cambiar de espacio.'),
    });
  }

  cancelCreateOwnStore(): void {
    this.creatingStoreOpen.set(false);
    this.newStoreName = '';
  }

  submitCreateOwnStore(event: Event): void {
    event.preventDefault();
    const cleaned = this.newStoreName.trim();
    if (cleaned.length < 2 || this.creatingStoreBusy()) return;

    this.creatingStoreBusy.set(true);
    this.auth.createOwnStore(cleaned).subscribe({
      next: (res) => {
        this.creatingStoreBusy.set(false);
        this.wsMenuOpen.set(false);
        this.cancelCreateOwnStore();
        this.layout.closeMobileSidebar();
        this.notifications.refreshUnreadCount();
        this.toast.success(`Espacio "${res.active_tenant.name}" creado.`);
        void this.router.navigate(['/']);
      },
      error: () => {
        this.creatingStoreBusy.set(false);
        this.toast.error('No se pudo crear el espacio.');
      },
    });
  }
}
