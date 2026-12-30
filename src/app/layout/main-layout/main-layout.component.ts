import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { NotificationService } from '../../core/services/notification.service';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { TopbarComponent } from '../topbar/topbar.component';

const PUSH_BANNER_DISMISSED_KEY = 'sf_push_banner_dismissed';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, SidebarComponent, TopbarComponent],
  template: `
    <div
      class="dashboard-shell"
      [class.has-mobile-bottom-nav]="showMobileBottomNav()"
      [class.is-product-route]="isProductRoute()"
      [class.is-trash-route]="isTrashRoute()"
      [class.is-catalog-route]="isCatalogRoute()"
      [class.is-notifications-route]="isNotificationsRoute()"
      [class.is-team-route]="isTeamRoute()"
      [class.is-sales-route]="isSalesRoute()"
      [class.is-fulfillment-route]="isFulfillmentRoute()"
      [class.is-audit-route]="isAuditRoute()"
      [class.is-settings-route]="isSettingsRoute()"
    >
      <app-sidebar />

      <div class="dashboard-main">
        <app-topbar />
        @if (showPushOptInBanner()) {
          <div class="push-optin-strip">
            <span class="push-optin-text">
              🔔 Activa los avisos para que te salten en el móvil aunque salgas de SellFolder
            </span>
            <div class="push-optin-actions">
              <button
                type="button"
                class="btn btn-primary btn-xs-push"
                (click)="activatePushFromBanner()"
              >
                Activar
              </button>
              <button
                type="button"
                class="push-optin-close"
                (click)="dismissPushBanner()"
                aria-label="Cerrar aviso"
                title="Más tarde"
              >
                ✕
              </button>
            </div>
          </div>
        }
        <main class="dashboard-content">
          <router-outlet />
        </main>
      </div>

      <!-- Barra de navegación inferior fija solo en móvil (si tiene acceso a Ventas o Envíos) -->
      @if (showMobileBottomNav()) {
        <nav class="mobile-bottom-nav" aria-label="Navegación principal móvil">
          <a
            routerLink="/"
            class="mbn-item"
            [class.is-active]="isCatalogRoute() || isProductRoute()"
          >
            <span class="mbn-icon-pill">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
            </span>
            <span class="mbn-label">Productos</span>
          </a>

          @if (canViewSales()) {
            <a
              routerLink="/sales"
              routerLinkActive="is-active"
              class="mbn-item"
            >
              <span class="mbn-icon-pill">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                  <path d="M3 6h18" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
              </span>
              <span class="mbn-label">Ventas</span>
            </a>
          }

          @if (canViewFulfillment()) {
            <a
              routerLink="/fulfillment"
              routerLinkActive="is-active"
              class="mbn-item"
            >
              <span class="mbn-icon-pill">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                  <path d="m3.3 7 8.7 5 8.7-5" />
                  <path d="M12 22V12" />
                </svg>
              </span>
              <span class="mbn-label">Envíos</span>
            </a>
          }
        </nav>
      }
    </div>
  `,
  styles: [`
    .dashboard-shell {
      display: flex;
      min-height: 100vh;
      width: 100%;
      background: var(--bg-app);
    }
    app-topbar {
      view-transition-name: sf-topbar;
    }
    @media (min-width: 981px) {
      app-sidebar {
        view-transition-name: sf-sidebar;
      }
    }
    .dashboard-main {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .push-optin-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      margin: 0 0.95rem 0.65rem 0;
      padding: 0.6rem 0.9rem;
      border-radius: var(--radius-lg);
      background: var(--brand-soft);
      color: var(--brand-on-soft);
      font-size: 0.83rem;
      font-weight: 500;
    }
    .push-optin-text {
      flex: 1;
      min-width: 0;
      line-height: 1.35;
    }
    .push-optin-actions {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      flex-shrink: 0;
    }
    .btn-xs-push {
      padding: 0.34rem 0.78rem;
      font-size: 0.78rem;
    }
    .push-optin-close {
      background: transparent;
      border: none;
      color: var(--brand-on-soft);
      width: 26px;
      height: 26px;
      border-radius: var(--radius-pill);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.82rem;
    }
    .push-optin-close:hover {
      background: var(--selected-bg);
    }
    .dashboard-content {
      flex: 1;
      background: var(--bg-surface);
      border-radius: var(--radius-lg);
      margin: 0 0.95rem 0.95rem 0;
      padding: 1.25rem 1.65rem 2.5rem;
      max-width: 1440px;
      width: auto;
    }
    .mobile-bottom-nav {
      display: none;
    }
    @media (max-width: 980px) {
      .dashboard-shell.has-mobile-bottom-nav .dashboard-main {
        padding-bottom: calc(70px + env(safe-area-inset-bottom, 0px));
      }
      .mobile-bottom-nav {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 60;
        view-transition-name: sf-bottom-nav;
        display: flex;
        align-items: center;
        justify-content: space-around;
        gap: 0.25rem;
        background: var(--bg-surface);
        border-top: 1px solid var(--border-subtle);
        padding: 0.38rem 0.5rem calc(0.42rem + env(safe-area-inset-bottom, 0px));
      }
      .mbn-item {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 0.16rem;
        text-decoration: none;
        color: var(--text-secondary);
        -webkit-tap-highlight-color: transparent;
      }
      .mbn-icon-pill {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 48px;
        height: 28px;
        border-radius: var(--radius-pill);
        transition: background 0.15s ease, color 0.15s ease;
      }
      .mbn-label {
        font-size: 0.72rem;
        font-weight: 600;
        line-height: 1.1;
      }
      .mbn-item.is-active {
        color: var(--selected-text);
      }
      .mbn-item.is-active .mbn-icon-pill {
        background: var(--selected-bg);
        color: var(--selected-text);
      }
      .push-optin-strip {
        margin: 0.35rem 0.85rem 0.35rem;
      }
      .dashboard-content {
        margin: 0;
        border-radius: 0;
        width: 100%;
      }
      .dashboard-shell.is-product-route {
        background: var(--bg-card);
      }
      .dashboard-shell.is-product-route app-topbar {
        display: none;
        view-transition-name: none;
      }
      .dashboard-shell.is-product-route .dashboard-content {
        padding: 0;
        max-width: none;
        background: transparent;
      }
      .dashboard-shell.is-trash-route,
      .dashboard-shell.is-catalog-route,
      .dashboard-shell.is-notifications-route,
      .dashboard-shell.is-team-route,
      .dashboard-shell.is-sales-route,
      .dashboard-shell.is-fulfillment-route,
      .dashboard-shell.is-audit-route,
      .dashboard-shell.is-settings-route {
        background: var(--bg-surface);
      }
      .dashboard-shell.is-trash-route .dashboard-content,
      .dashboard-shell.is-catalog-route .dashboard-content,
      .dashboard-shell.is-notifications-route .dashboard-content,
      .dashboard-shell.is-team-route .dashboard-content,
      .dashboard-shell.is-sales-route .dashboard-content,
      .dashboard-shell.is-fulfillment-route .dashboard-content,
      .dashboard-shell.is-audit-route .dashboard-content,
      .dashboard-shell.is-settings-route .dashboard-content {
        padding: 0;
        max-width: none;
      }
    }
    @media (max-width: 640px) {
      .dashboard-content {
        padding: 1rem 1rem 2.5rem;
      }
    }
  `],
})
export class MainLayoutComponent implements OnInit {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly auth = inject(AuthService);
  readonly notifications = inject(NotificationService);

  readonly canViewSales = computed(
    () =>
      this.auth.hasPermission('sales:view') ||
      this.auth.hasPermission('sales:create') ||
      this.auth.hasPermission('sales:manage')
  );
  readonly canViewFulfillment = computed(
    () =>
      this.auth.hasPermission('fulfillment:view') ||
      this.auth.hasPermission('fulfillment:pack') ||
      this.auth.hasPermission('sales:view') ||
      this.auth.hasPermission('sales:manage')
  );
  readonly showMobileBottomNav = computed(
    () => this.canViewSales() || this.canViewFulfillment()
  );

  readonly pushBannerDismissed = signal(this.readDismissed());

  readonly isProductRoute = signal(this.checkProductUrl(this.router.url));
  readonly isTrashRoute = signal(this.checkTrashUrl(this.router.url));
  readonly isCatalogRoute = signal(this.checkCatalogUrl(this.router.url));
  readonly isNotificationsRoute = signal(this.checkNotificationsUrl(this.router.url));
  readonly isTeamRoute = signal(this.checkTeamUrl(this.router.url));
  readonly isSalesRoute = signal(this.checkSalesUrl(this.router.url));
  readonly isFulfillmentRoute = signal(this.checkFulfillmentUrl(this.router.url));
  readonly isAuditRoute = signal(this.checkAuditUrl(this.router.url));
  readonly isSettingsRoute = signal(this.checkSettingsUrl(this.router.url));

  constructor() {
    this.router.events
      .pipe(
        filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((ev) => {
        const url = ev.urlAfterRedirects || ev.url;
        this.isProductRoute.set(this.checkProductUrl(url));
        this.isTrashRoute.set(this.checkTrashUrl(url));
        this.isCatalogRoute.set(this.checkCatalogUrl(url));
        this.isNotificationsRoute.set(this.checkNotificationsUrl(url));
        this.isTeamRoute.set(this.checkTeamUrl(url));
        this.isSalesRoute.set(this.checkSalesUrl(url));
        this.isFulfillmentRoute.set(this.checkFulfillmentUrl(url));
        this.isAuditRoute.set(this.checkAuditUrl(url));
        this.isSettingsRoute.set(this.checkSettingsUrl(url));
      });
  }

  ngOnInit(): void {
    if (this.notifications.browserPermission() === 'granted') {
      void this.notifications.subscribeToWebPush();
    }
  }

  showPushOptInBanner(): boolean {
    return (
      !this.pushBannerDismissed() &&
      this.notifications.browserPermission() === 'default' &&
      this.notifications.supportsWebPush()
    );
  }

  async activatePushFromBanner(): Promise<void> {
    await this.notifications.requestBrowserPermission();
    this.dismissPushBanner();
  }

  dismissPushBanner(): void {
    this.pushBannerDismissed.set(true);
    try {
      localStorage.setItem(PUSH_BANNER_DISMISSED_KEY, '1');
    } catch {
      // Ignorar
    }
  }

  private readDismissed(): boolean {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem(PUSH_BANNER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  }

  private checkProductUrl(url: string): boolean {
    return url.startsWith('/products/');
  }

  private checkTrashUrl(url: string): boolean {
    return url.startsWith('/trash');
  }

  private checkCatalogUrl(url: string): boolean {
    return url === '/' || url === '' || url.startsWith('/?');
  }

  private checkNotificationsUrl(url: string): boolean {
    return url.startsWith('/notifications');
  }

  private checkTeamUrl(url: string): boolean {
    return url.startsWith('/team');
  }

  private checkSalesUrl(url: string): boolean {
    return url.startsWith('/sales');
  }

  private checkFulfillmentUrl(url: string): boolean {
    return url.startsWith('/fulfillment');
  }

  private checkAuditUrl(url: string): boolean {
    return url.startsWith('/audit');
  }

  private checkSettingsUrl(url: string): boolean {
    return url.startsWith('/settings');
  }
}
