import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { SidebarComponent } from '../sidebar/sidebar.component';
import { TopbarComponent } from '../topbar/topbar.component';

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
      [class.is-audit-route]="isAuditRoute()"
      [class.is-settings-route]="isSettingsRoute()"
    >
      <app-sidebar />

      <div class="dashboard-main">
        <app-topbar />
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
    .dashboard-content {
      flex: 1;
      background: var(--bg-surface);
      border-radius: var(--radius-lg);
      margin: 0.75rem 0.95rem 0.95rem 0;
      padding: 1.35rem 1.65rem 2.5rem;
      max-width: 1440px;
      width: auto;
    }
    @media (max-width: 980px) {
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
      .dashboard-shell.is-audit-route,
      .dashboard-shell.is-settings-route {
        background: var(--bg-surface);
      }
      .dashboard-shell.is-trash-route .dashboard-content,
      .dashboard-shell.is-catalog-route .dashboard-content,
      .dashboard-shell.is-notifications-route .dashboard-content,
      .dashboard-shell.is-team-route .dashboard-content,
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
export class MainLayoutComponent {
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly isProductRoute = signal(this.checkProductUrl(this.router.url));
  readonly isTrashRoute = signal(this.checkTrashUrl(this.router.url));
  readonly isCatalogRoute = signal(this.checkCatalogUrl(this.router.url));
  readonly isNotificationsRoute = signal(this.checkNotificationsUrl(this.router.url));
  readonly isTeamRoute = signal(this.checkTeamUrl(this.router.url));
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
        this.isAuditRoute.set(this.checkAuditUrl(url));
        this.isSettingsRoute.set(this.checkSettingsUrl(url));
      });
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

  private checkAuditUrl(url: string): boolean {
    return url.startsWith('/audit');
  }

  private checkSettingsUrl(url: string): boolean {
    return url.startsWith('/settings');
  }
}
