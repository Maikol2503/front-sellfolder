import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { NotificationService } from '../../core/services/notification.service';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { TopbarComponent } from '../topbar/topbar.component';

const PUSH_BANNER_DISMISSED_KEY = 'sf_push_banner_dismissed';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, SidebarComponent, TopbarComponent],
  template: `
    <div
      class="dashboard-shell"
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
    </div>
  `,
  styles: [`
    .dashboard-shell {
      display: flex;
      min-height: 100vh;
      width: 100%;
      background: var(--bg-app);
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
    @media (max-width: 980px) {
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
  readonly notifications = inject(NotificationService);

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
