import { Routes } from '@angular/router';

import { authGuard, guestGuard, ownerGuard, permissionGuard } from './core/guards/auth.guard';
import { AuditComponent } from './features/audit/audit.component';
import { CatalogHomeComponent } from './features/catalog/catalog-home/catalog-home.component';
import { FulfillmentComponent } from './features/fulfillment/fulfillment.component';
import { NotificationsComponent } from './features/notifications/notifications.component';
import { SalesComponent } from './features/sales/sales.component';
import { SettingsComponent } from './features/settings/settings.component';
import { TeamComponent } from './features/team/team.component';
import { TrashComponent } from './features/trash/trash.component';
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
        component: CatalogHomeComponent,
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
        component: NotificationsComponent,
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
        path: 'sales/:id',
        canActivate: [permissionGuard('sales:view')],
        loadComponent: () =>
          import('./features/sales/sale-edit-page.component').then(
            (m) => m.SaleEditPageComponent
          ),
      },
      {
        path: 'sales',
        canActivate: [permissionGuard('sales:view')],
        component: SalesComponent,
      },
      {
        path: 'fulfillment',
        canActivate: [permissionGuard('fulfillment:view')],
        component: FulfillmentComponent,
      },
      {
        path: 'team',
        canActivate: [permissionGuard('team:manage')],
        component: TeamComponent,
      },
      {
        path: 'trash',
        canActivate: [permissionGuard('catalog:delete')],
        component: TrashComponent,
      },
      {
        path: 'audit',
        canActivate: [ownerGuard],
        component: AuditComponent,
      },
      {
        path: 'settings',
        canActivate: [ownerGuard],
        component: SettingsComponent,
      },
    ],
  },
  {
    path: '**',
    redirectTo: '',
  },
];
