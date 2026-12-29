import { Routes } from '@angular/router';

import { authGuard, guestGuard, ownerGuard, permissionGuard } from './core/guards/auth.guard';
import { MainLayoutComponent } from './layout/main-layout/main-layout.component';

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/auth/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'register',
    redirectTo: 'login',
    pathMatch: 'full',
  },
  {
    path: 'invite/:token',
    loadComponent: () =>
      import('./features/auth/accept-invite/accept-invite.component').then(
        (m) => m.AcceptInviteComponent
      ),
  },
  {
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    children: [
      {
        path: '',
        loadComponent: () =>
          import('./features/catalog/catalog-home/catalog-home.component').then(
            (m) => m.CatalogHomeComponent
          ),
      },
      {
        path: 'products/:id',
        canDeactivate: [
          (component: { canLeaveRoute?: () => boolean }) =>
            component?.canLeaveRoute ? component.canLeaveRoute() : true,
        ],
        loadComponent: () =>
          import('./features/catalog/product-detail/product-detail.component').then(
            (m) => m.ProductDetailComponent
          ),
      },
      {
        path: 'garments/:id',
        redirectTo: 'products/:id',
        pathMatch: 'full',
      },
      {
        path: 'notifications',
        loadComponent: () =>
          import('./features/notifications/notifications.component').then(
            (m) => m.NotificationsComponent
          ),
      },
      {
        path: 'sales/new',
        canActivate: [permissionGuard('sales:create')],
        loadComponent: () =>
          import('./features/sales/sale-create-page.component').then(
            (m) => m.SaleCreatePageComponent
          ),
      },
      {
        path: 'sales',
        canActivate: [permissionGuard('sales:view')],
        loadComponent: () =>
          import('./features/sales/sales.component').then((m) => m.SalesComponent),
      },
      {
        path: 'fulfillment',
        canActivate: [permissionGuard('fulfillment:view')],
        loadComponent: () =>
          import('./features/fulfillment/fulfillment.component').then(
            (m) => m.FulfillmentComponent
          ),
      },
      {
        path: 'team',
        canActivate: [permissionGuard('team:manage')],
        loadComponent: () =>
          import('./features/team/team.component').then((m) => m.TeamComponent),
      },
      {
        path: 'trash',
        canActivate: [permissionGuard('catalog:delete')],
        loadComponent: () =>
          import('./features/trash/trash.component').then((m) => m.TrashComponent),
      },
      {
        path: 'audit',
        canActivate: [ownerGuard],
        loadComponent: () =>
          import('./features/audit/audit.component').then((m) => m.AuditComponent),
      },
      {
        path: 'settings',
        canActivate: [ownerGuard],
        loadComponent: () =>
          import('./features/settings/settings.component').then((m) => m.SettingsComponent),
      },
    ],
  },
  {
    path: '**',
    redirectTo: '',
  },
];
