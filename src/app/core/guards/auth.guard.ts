import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { PermissionIdentifier } from '../models/auth.model';
import { AuthService } from '../services/auth.service';
import { ToastService } from '../services/toast.service';

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (auth.isAuthenticated()) {
    return true;
  }
  return router.createUrlTree(['/login']);
};

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return true;
  }
  return router.createUrlTree(['/']);
};

export function permissionGuard(permission: PermissionIdentifier): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const toast = inject(ToastService);

    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login']);
    }
    if (auth.hasPermission(permission)) {
      return true;
    }
    toast.error('No tienes permisos habilitados para acceder a esa sección.');
    return router.createUrlTree(['/']);
  };
}

export const ownerGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const toast = inject(ToastService);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  if (auth.isOwner()) {
    return true;
  }
  toast.error('Solo el propietario del espacio puede acceder a esta sección.');
  return router.createUrlTree(['/']);
};

export const createOrEditGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const toast = inject(ToastService);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }
  if (auth.hasPermission('catalog:create') || auth.hasPermission('catalog:edit')) {
    return true;
  }
  toast.error('No tienes permisos para crear o editar productos.');
  return router.createUrlTree(['/']);
};
