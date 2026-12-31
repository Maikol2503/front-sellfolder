import { Component, HostListener, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';

import { AuthService } from '../../core/services/auth.service';
import { CatalogService } from '../../core/services/catalog.service';
import { LayoutStateService } from '../../core/services/layout-state.service';
import { NotificationService } from '../../core/services/notification.service';
import { PwaInstallService } from '../../core/services/pwa-install.service';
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
          <div class="sf-new-wrap">
            <label
              class="sf-new-btn"
              title="Seleccionar fotos de la galería para crear un nuevo producto"
            >
              <span class="sf-plus">＋</span>
              <span>Nuevo producto</span>
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp"
                (change)="onNewProductFilesPicked($event)"
                hidden
              />
            </label>
          </div>
        }

        <div class="nav-group-label">MENÚ</div>
        <nav class="nav-list">
          @if (auth.hasPermission('catalog:view')) {
            <a
              routerLink="/"
              routerLinkActive="nav-active"
              [routerLinkActiveOptions]="{ exact: true }"
              class="nav-item"
              (click)="layout.closeMobileSidebar()"
            >
              <span class="nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
              </span>
              <span>Productos</span>
            </a>
          }

          @if (auth.hasPermission('sales:view')) {
            <a
              routerLink="/sales"
              routerLinkActive="nav-active"
              class="nav-item"
              (click)="layout.closeMobileSidebar()"
            >
              <span class="nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                  <path d="M3 6h18" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
              </span>
              <span>Ventas</span>
            </a>
          }

          @if (auth.hasPermission('fulfillment:view')) {
            <a
              routerLink="/fulfillment"
              routerLinkActive="nav-active"
              class="nav-item"
              (click)="layout.closeMobileSidebar()"
            >
              <span class="nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                  <path d="m3.3 7 8.7 5 8.7-5" />
                  <path d="M12 22V12" />
                </svg>
              </span>
              <span>Envíos</span>
            </a>
          }

          <a
            routerLink="/notifications"
            routerLinkActive="nav-active"
            class="nav-item"
            (click)="layout.closeMobileSidebar()"
          >
            <span class="nav-icon" aria-hidden="true">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
            </span>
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
              <span class="nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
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
              <span class="nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                  <line x1="10" y1="11" x2="10" y2="17" />
                  <line x1="14" y1="11" x2="14" y2="17" />
                </svg>
              </span>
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
              <span class="nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
                </svg>
              </span>
              <span>Actividad</span>
            </a>

            <a
              routerLink="/settings"
              routerLinkActive="nav-active"
              class="nav-item"
              (click)="layout.closeMobileSidebar()"
            >
              <span class="nav-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                </svg>
              </span>
              <span>Configuración</span>
            </a>
          }
        </nav>
      </div>

      <div class="sidebar-bottom">
        @if (!pwaInstall.isStandalone()) {
          <button
            type="button"
            class="mobile-install-btn"
            (click)="onInstallAppClick()"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
            <span>Instalar app</span>
          </button>
        }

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
      </div>
    </aside>

    @if (iosInstallGuideOpen()) {
      <div class="ios-install-backdrop" (click)="iosInstallGuideOpen.set(false)">
        <div class="ios-install-modal" (click)="$event.stopPropagation()">
          <h3>Instalar SellFolder</h3>
          @if (pwaInstall.isIosDevice()) {
            <p>Para instalar la app en tu iPhone o iPad:</p>
            <ol>
              <li>Pulsa el icono <strong>Compartir (⬆️)</strong> en la barra inferior de Safari.</li>
              <li>Selecciona <strong>«Añadir a pantalla de inicio»</strong>.</li>
            </ol>
          } @else {
            <p>Para instalar la app en tu dispositivo:</p>
            <ol>
              <li>Abre el menú <strong>⋮</strong> de tu navegador.</li>
              <li>Pulsa <strong>«Instalar aplicación»</strong> o <strong>«Añadir a pantalla de inicio»</strong>.</li>
            </ol>
          }
          <button
            type="button"
            class="btn btn-primary"
            (click)="iosInstallGuideOpen.set(false)"
          >
            Entendido
          </button>
        </div>
      </div>
    }
  `,
  styles: [`
    .sidebar {
      width: 248px;
      min-height: 100vh;
      background: var(--bg-sidebar);
      border-right: none;
      color: var(--text-primary);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 0.95rem 0.85rem;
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
      background: var(--bg-hover);
      border-color: transparent;
    }
    .brand-logo {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      background: var(--brand);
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

    .sf-new-wrap {
      padding: 0 0.25rem 1rem;
    }
    .sf-new-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.78rem 1.25rem 0.78rem 1rem;
      border-radius: var(--radius-lg);
      border: none;
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.88rem;
      font-weight: 600;
      box-shadow: var(--shadow-sm);
      cursor: pointer;
      transition: background 0.14s ease, box-shadow 0.14s ease;
    }
    .sf-new-btn:hover {
      background: var(--bg-card);
      box-shadow: var(--shadow-md);
    }
    .sf-plus {
      font-size: 1.22rem;
      line-height: 1;
      font-weight: 700;
      color: var(--text-primary);
    }
    .nav-group-label {
      padding: 0.3rem 0.75rem 0.4rem;
      font-size: 0.67rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--text-muted);
    }
    .nav-list {
      display: flex;
      flex-direction: column;
      gap: 0.18rem;
    }
    .nav-item {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.56rem 0.85rem;
      border-radius: var(--radius-pill);
      color: var(--text-secondary);
      font-weight: 500;
      font-size: 0.87rem;
      transition: background 0.12s ease, color 0.12s ease;
    }
    .nav-item:hover {
      background: var(--bg-hover);
      color: var(--text-primary);
    }
    .nav-active {
      background: var(--selected-bg) !important;
      color: var(--selected-text) !important;
      font-weight: 600;
    }
    .nav-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 20px;
      height: 20px;
      flex-shrink: 0;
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

    .sidebar-bottom {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
    }
    .mobile-install-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 0.45rem;
      width: 100%;
      padding: 0.58rem 0.9rem;
      border: none;
      border-radius: var(--radius-pill);
      background: var(--brand-soft);
      color: var(--brand-on-soft);
      font-size: 0.84rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.14s ease;
    }
    .mobile-install-btn:hover {
      background: var(--selected-bg);
      color: var(--selected-text);
    }
    .ios-install-backdrop {
      position: fixed;
      inset: 0;
      z-index: 95;
      background: rgba(31, 31, 31, 0.4);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }
    .ios-install-modal {
      width: 100%;
      max-width: 360px;
      background: var(--bg-surface);
      border-radius: var(--radius-xl);
      padding: 1.35rem;
      box-shadow: var(--shadow-md);
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
    }
    .ios-install-modal h3 {
      margin: 0;
      font-size: 1.05rem;
      color: var(--text-primary);
    }
    .ios-install-modal p {
      margin: 0;
      font-size: 0.86rem;
      color: var(--text-secondary);
    }
    .ios-install-modal ol {
      margin: 0;
      padding-left: 1.2rem;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      font-size: 0.85rem;
      color: var(--text-primary);
      line-height: 1.45;
    }

    @media (max-width: 960px) {
      .sidebar {
        position: fixed;
        left: 0;
        top: 0;
        bottom: 0;
        z-index: 80;
        width: 280px;
        max-width: 84vw;
        background: var(--bg-surface);
        border-right: none;
        border-radius: 0 var(--radius-xl) var(--radius-xl) 0;
        padding: 1.1rem 0.95rem calc(1.1rem + env(safe-area-inset-bottom, 0px));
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
        background: rgba(31, 31, 31, 0.36);
        z-index: 75;
      }
      .ws-trigger {
        background: var(--bg-card);
        border: none;
        border-radius: 14px;
        padding: 0.58rem 0.68rem;
      }
      .sf-new-wrap {
        padding: 0 0 0.9rem;
      }
      .sf-new-btn {
        width: 100%;
        border: none;
        border-radius: var(--radius-lg);
        background: var(--brand-soft);
        color: var(--brand);
        box-shadow: none;
        padding: 0.76rem 1rem;
      }
      .sf-plus {
        color: var(--brand);
      }
      .nav-item {
        border-radius: var(--radius-pill);
        padding: 0.66rem 0.9rem;
      }
      .nav-active {
        background: var(--selected-bg) !important;
        color: var(--selected-text) !important;
        font-weight: 600;
      }
      .sidebar-footer {
        border-top: none;
        background: var(--bg-card);
        border-radius: var(--radius-lg);
        padding: 0.68rem 0.78rem;
      }
      .logout-btn {
        border: none;
        background: var(--bg-surface);
        border-radius: var(--radius-pill);
        padding: 0.34rem 0.75rem;
      }
    }
  `],
})
export class SidebarComponent implements OnInit, OnDestroy {
  readonly auth = inject(AuthService);
  readonly catalog = inject(CatalogService);
  readonly layout = inject(LayoutStateService);
  readonly notifications = inject(NotificationService);
  readonly pwaInstall = inject(PwaInstallService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly wsMenuOpen = signal(false);
  readonly creatingStoreOpen = signal(false);
  readonly creatingStoreBusy = signal(false);
  readonly iosInstallGuideOpen = signal(false);
  newStoreName = '';

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  async onInstallAppClick(): Promise<void> {
    const outcome = await this.pwaInstall.promptInstall();
    if (outcome !== 'unavailable') {
      if (outcome === 'accepted') {
        this.layout.closeMobileSidebar();
      }
      return;
    }
    this.layout.closeMobileSidebar();
    this.iosInstallGuideOpen.set(true);
  }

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

  onNewProductFilesPicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      const files = Array.from(input.files);
      input.value = '';
      this.layout.closeMobileSidebar();
      this.catalog.startVirtualProductFromFiles(files);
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
