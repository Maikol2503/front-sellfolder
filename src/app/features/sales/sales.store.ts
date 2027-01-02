import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, of } from 'rxjs';

import {
  CreateSaleRequest,
  SaleAttachment,
  SaleAttachmentKind,
  SaleDetail,
  SaleSkuLookupResponse,
  SaleStatus,
  SaleSummary,
  TenantMarketplace,
  UpdateSaleRequest,
} from '../../core/models/commerce.model';
import { AuthService } from '../../core/services/auth.service';
import { SalesService } from '../../core/services/sales.service';
import { TeamService } from '../../core/services/team.service';
import { ToastService } from '../../core/services/toast.service';

export interface SellerOption {
  id: string;
  full_name: string;
}

@Injectable()
export class SalesStore {
  private readonly auth = inject(AuthService);
  private readonly salesService = inject(SalesService);
  private readonly teamService = inject(TeamService);
  private readonly toast = inject(ToastService);

  readonly loading = signal(true);
  readonly sales = signal<SaleSummary[]>([]);
  readonly hasMore = signal(false);
  readonly nextCursor = signal<string | null>(null);
  readonly loadingMore = signal(false);
  readonly marketplaces = signal<TenantMarketplace[]>([]);
  readonly sellers = signal<SellerOption[]>([]);
  readonly showCreateForm = signal(false);
  readonly savingSale = signal(false);

  readonly searchQuery = signal('');
  readonly statusFilter = signal<SaleStatus | null>(null);
  readonly shipmentStatusFilter = signal<string | null>(null);
  readonly excelFilter = signal<boolean | null>(null);
  readonly sellerFilter = signal<'mine' | null>(null);
  readonly expandedSaleId = signal<string | null>(null);
  readonly expandedDetail = signal<SaleDetail | null>(null);
  readonly savingEdit = signal(false);

  readonly currentUserId = computed(() => this.auth.user()?.id ?? '');
  readonly canCreate = computed(
    () => this.auth.hasPermission('sales:create') || this.auth.hasPermission('sales:manage')
  );
  readonly canManage = computed(() => this.auth.hasPermission('sales:manage'));
  readonly canUploadPackagePhoto = computed(
    () =>
      this.auth.hasPermission('sales:create') ||
      this.auth.hasPermission('sales:manage') ||
      this.auth.hasPermission('fulfillment:pack')
  );
  readonly uploadingPackageSaleId = signal<string | null>(null);

  private mastersLoaded = false;

  init(): void {
    this.loadSales();
  }

  initCreateForm(): void {
    this.ensureMastersLoaded();
  }

  private ensureMastersLoaded(): void {
    if (this.mastersLoaded) return;
    this.mastersLoaded = true;
    this.loadSellers();
    this.loadMarketplaces();
  }

  private loadSellers(): void {
    const me = this.auth.user();
    const fallback: SellerOption[] = me ? [{ id: me.id, full_name: me.full_name }] : [];
    this.sellers.set(fallback);

    if (!this.auth.hasPermission('team:manage')) {
      return;
    }
    this.teamService.listMembers(100, 0).subscribe({
      next: (res) => {
        const active = res.items
          .filter((m) => m.is_active)
          .map((m) => ({ id: m.user.id, full_name: m.user.full_name }));
        if (active.length > 0) {
          this.sellers.set(active);
        }
      },
      error: () => {},
    });
  }

  loadMarketplaces(): void {
    this.salesService.listMarketplaces(true).subscribe({
      next: (res) => this.marketplaces.set(res.items),
      error: () => {},
    });
  }

  private buildListQuery(cursor?: string | null) {
    return {
      q: this.searchQuery(),
      status: this.statusFilter(),
      shipment_status: this.shipmentStatusFilter(),
      is_exported_excel: this.excelFilter(),
      seller_user_id: this.sellerFilter() === 'mine' ? 'me' : undefined,
      limit: 50,
      ...(cursor ? { cursor } : {}),
    };
  }

  loadSales(): void {
    this.loading.set(true);
    this.hasMore.set(false);
    this.nextCursor.set(null);
    this.salesService.listSales(this.buildListQuery()).subscribe({
      next: (res) => {
        this.sales.set(res.items);
        this.hasMore.set(res.has_more);
        this.nextCursor.set(res.next_cursor ?? null);
        this.loading.set(false);
      },
      error: () => {
        this.toast.error('Error cargando las ventas.');
        this.loading.set(false);
      },
    });
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (!cursor || !this.hasMore() || this.loadingMore() || this.loading()) return;
    this.loadingMore.set(true);
    this.salesService.listSales(this.buildListQuery(cursor)).subscribe({
      next: (res) => {
        this.sales.update((list) => [...list, ...res.items]);
        this.hasMore.set(res.has_more);
        this.nextCursor.set(res.next_cursor ?? null);
        this.loadingMore.set(false);
      },
      error: () => {
        this.toast.error('No se pudieron cargar más ventas.');
        this.loadingMore.set(false);
      },
    });
  }

  lookupSku(sku: string): Observable<SaleSkuLookupResponse> {
    const cleaned = sku.trim();
    if (!cleaned) {
      return of({
        found: false,
        sku: '',
        product_id: null,
        product_code: null,
        product_title: null,
        product_status: null,
        base_price: null,
        cover_photo_id: null,
        has_active_sale: false,
      });
    }
    return this.salesService.lookupSku(cleaned);
  }

  toggleCreateForm(): void {
    this.showCreateForm.update((v) => !v);
  }

  setSearch(value: string): void {
    this.searchQuery.set(value);
    this.loadSales();
  }

  setStatusFilter(status: SaleStatus | null): void {
    this.statusFilter.set(status);
    if (status === 'cancelled') {
      this.shipmentStatusFilter.set(null);
    }
    this.loadSales();
  }

  setShipmentStatusFilter(shipmentStatus: string | null): void {
    this.shipmentStatusFilter.set(shipmentStatus);
    if (shipmentStatus) {
      this.statusFilter.set(null);
    }
    this.loadSales();
  }

  setExcelFilter(value: boolean | null): void {
    this.excelFilter.set(value);
    this.loadSales();
  }

  setSellerFilter(value: 'mine' | null): void {
    this.sellerFilter.set(value);
    this.loadSales();
  }

  async createSaleWithAttachments(
    payload: CreateSaleRequest,
    labelFile: File | null,
    itemPhotoFile: File | null,
    packagePhotoFile: File | null,
    extraPhotoFiles: File[] = []
  ): Promise<boolean> {
    this.savingSale.set(true);
    try {
      const created = await firstValueFrom(this.salesService.createSale(payload));
      const uploads: Array<Promise<unknown>> = [];
      if (labelFile) {
        uploads.push(
          firstValueFrom(this.salesService.uploadAttachment(created.id, 'shipping_label', labelFile))
        );
      }
      if (itemPhotoFile) {
        uploads.push(
          firstValueFrom(
            this.salesService.uploadAttachment(created.id, 'item_reference', itemPhotoFile)
          )
        );
      }
      if (packagePhotoFile) {
        uploads.push(
          firstValueFrom(
            this.salesService.uploadAttachment(created.id, 'package_evidence', packagePhotoFile)
          )
        );
      }
      for (const extraFile of extraPhotoFiles) {
        uploads.push(
          firstValueFrom(
            this.salesService.uploadAttachment(created.id, 'package_evidence', extraFile)
          )
        );
      }
      if (uploads.length > 0) {
        await Promise.all(uploads);
      }
      this.toast.success('Venta agregada y lista en tu lista de envíos.');
      this.showCreateForm.set(false);
      this.loadSales();
      return true;
    } catch (err: unknown) {
      const detail = (err as { error?: { detail?: string } })?.error?.detail;
      this.toast.error(detail || 'No se pudo agregar la venta.');
      return false;
    } finally {
      this.savingSale.set(false);
    }
  }

  openEditor(saleId: string): void {
    this.ensureMastersLoaded();
    this.expandedSaleId.set(saleId);
    this.expandedDetail.set(null);
    this.salesService.getSale(saleId).subscribe({
      next: (detail) => this.expandedDetail.set(detail),
      error: () => {
        this.toast.error('No se pudieron cargar los datos de la venta.');
        this.expandedSaleId.set(null);
      },
    });
  }

  closeEditor(): void {
    this.expandedSaleId.set(null);
    this.expandedDetail.set(null);
  }

  async updateSale(saleId: string, payload: UpdateSaleRequest): Promise<boolean> {
    this.savingEdit.set(true);
    try {
      const updated = await firstValueFrom(this.salesService.updateSale(saleId, payload));
      this.expandedDetail.set(updated);
      this.toast.success('Venta actualizada.');
      this.loadSales();
      return true;
    } catch (err: unknown) {
      const detail = (err as { error?: { detail?: string } })?.error?.detail;
      this.toast.error(detail || 'No se pudo actualizar la venta.');
      return false;
    } finally {
      this.savingEdit.set(false);
    }
  }

  toggleDetails(saleId: string): void {
    if (this.expandedSaleId() === saleId) {
      this.expandedSaleId.set(null);
      this.expandedDetail.set(null);
      return;
    }
    this.expandedSaleId.set(saleId);
    this.expandedDetail.set(null);
    this.salesService.getSale(saleId).subscribe({
      next: (detail) => this.expandedDetail.set(detail),
      error: () => this.toast.error('No se pudieron cargar los adjuntos.'),
    });
  }

  async openAttachment(saleId: string, att: SaleAttachment): Promise<void> {
    // Abrir pestaña síncronamente dentro del gesto del usuario para evitar bloqueos de popups en iOS/móvil
    const popup = window.open('', '_blank');
    if (popup) {
      popup.opener = null;
    }
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(saleId, att.id, false);
      if (popup && !popup.closed) {
        popup.location.href = resolved.url;
      } else {
        const a = document.createElement('a');
        a.href = resolved.url;
        a.target = '_blank';
        a.rel = 'external noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      if (resolved.isObjectUrl) {
        setTimeout(() => URL.revokeObjectURL(resolved.url), 60_000);
      }
    } catch {
      if (popup && !popup.closed) {
        popup.close();
      }
      this.toast.error('No se pudo abrir el archivo privado.');
    }
  }

  uploadAttachment(saleId: string, kind: SaleAttachmentKind, file: File): void {
    if (kind === 'package_evidence') {
      this.uploadingPackageSaleId.set(saleId);
    }
    this.salesService.uploadAttachment(saleId, kind, file).subscribe({
      next: () => {
        if (this.uploadingPackageSaleId() === saleId) {
          this.uploadingPackageSaleId.set(null);
        }
        this.toast.success(
          kind === 'package_evidence' ? 'Foto del paquete guardada.' : 'Archivo guardado.'
        );
        if (this.expandedSaleId() === saleId) {
          this.salesService.getSale(saleId).subscribe((d) => this.expandedDetail.set(d));
        }
        this.loadSales();
      },
      error: (err) => {
        if (this.uploadingPackageSaleId() === saleId) {
          this.uploadingPackageSaleId.set(null);
        }
        this.toast.error(err?.error?.detail || 'No se pudo subir el archivo.');
      },
    });
  }

  deleteAttachment(saleId: string, att: SaleAttachment): void {
    this.salesService.deleteAttachment(saleId, att.id).subscribe({
      next: () => {
        this.toast.success('Archivo eliminado.');
        if (this.expandedSaleId() === saleId) {
          this.salesService.getSale(saleId).subscribe((d) => this.expandedDetail.set(d));
        }
        this.loadSales();
      },
      error: () => this.toast.error('No se pudo eliminar el archivo.'),
    });
  }

  cancelSale(sale: SaleSummary, restoreProductAvailable?: boolean): void {
    this.salesService
      .updateSale(sale.id, {
        status: 'cancelled',
        ...(restoreProductAvailable !== undefined
          ? { restore_product_available: restoreProductAvailable }
          : {}),
      })
      .subscribe({
        next: () => {
          if (restoreProductAvailable === true) {
            this.toast.success(`Venta ${sale.sale_code} cancelada. Producto devuelto a disponible.`);
          } else if (restoreProductAvailable === false) {
            this.toast.success(`Venta ${sale.sale_code} cancelada. El producto sigue como vendido.`);
          } else {
            this.toast.success(`Venta ${sale.sale_code} cancelada.`);
          }
          this.loadSales();
        },
        error: () => this.toast.error('No se pudo cancelar la venta.'),
      });
  }

  toggleExcelExported(sale: SaleSummary): void {
    const nextValue = !sale.is_exported_excel;
    this.sales.update((list) =>
      list.map((item) =>
        item.id === sale.id ? { ...item, is_exported_excel: nextValue } : item
      )
    );
    this.salesService.toggleExcelExported(sale.id).subscribe({
      next: (updated) => {
        const activeExcelFilter = this.excelFilter();
        this.sales.update((list) => {
          if (activeExcelFilter !== null && updated.is_exported_excel !== activeExcelFilter) {
            return list.filter((item) => item.id !== sale.id);
          }
          return list.map((item) =>
            item.id === sale.id
              ? { ...item, is_exported_excel: updated.is_exported_excel }
              : item
          );
        });
        if (this.expandedDetail()?.id === sale.id) {
          this.expandedDetail.set(updated);
        }
      },
      error: () => {
        this.sales.update((list) =>
          list.map((item) =>
            item.id === sale.id ? { ...item, is_exported_excel: sale.is_exported_excel } : item
          )
        );
        this.toast.error('No se pudo actualizar el estado de Excel.');
      },
    });
  }

  deleteSale(sale: SaleSummary): void {
    if (
      sale.status !== 'cancelled' &&
      !window.confirm(
        `¿Eliminar la venta ${sale.sale_code} del listado? Si aún no se ha enviado, se retirará de Envíos y el producto volverá a Disponible.`
      )
    ) {
      return;
    }
    this.salesService.deleteSale(sale.id).subscribe({
      next: () => {
        if (this.expandedSaleId() === sale.id) {
          this.expandedSaleId.set(null);
          this.expandedDetail.set(null);
        }
        this.sales.update((list) => list.filter((item) => item.id !== sale.id));
        this.toast.success(`Venta ${sale.sale_code} eliminada del listado.`);
      },
      error: (err) => {
        this.toast.error(err?.error?.detail || 'No se pudo eliminar la venta.');
      },
    });
  }
}
