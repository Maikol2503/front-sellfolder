import { Injectable } from '@angular/core';

import { ProductSummary } from '../models/catalog.model';

/**
 * Puente en memoria para pasar productos seleccionados desde el Catálogo
 * directamente al formulario de Nueva Venta (/sales/new) sin teclear SKUs.
 */
@Injectable({ providedIn: 'root' })
export class SaleDraftSelectionService {
  private pendingProducts: ProductSummary[] = [];

  setDraftProducts(products: ProductSummary[]): void {
    this.pendingProducts = [...products];
  }

  consumeDraftProducts(): ProductSummary[] {
    const items = [...this.pendingProducts];
    this.pendingProducts = [];
    return items;
  }
}
