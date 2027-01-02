import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';

import {
  SaleAttachment,
  SaleAttachmentKind,
  SaleItem,
  SaleStatus,
  SaleSummary,
  ShipmentStatus,
} from '../../core/models/commerce.model';
import { SalesService } from '../../core/services/sales.service';
import {
  shipmentBadgeClass,
  shipmentStatusLabel,
} from '../../core/utils/shipment-status';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import { SalesStore } from './sales.store';

interface SaleStatusOption {
  value: SaleStatus | null;
  label: string;
}

@Component({
  selector: 'app-sales',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, SecureImgComponent],
  providers: [SalesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sales.component.html',
  styleUrl: './sales.component.css',
})
export class SalesComponent implements OnInit, OnDestroy {
  readonly store = inject(SalesStore);
  private readonly salesService = inject(SalesService);
  private readonly router = inject(Router);

  readonly filterMenuOpen = signal(false);
  readonly pullDistance = signal(0);
  readonly refreshing = signal(false);
  readonly fallbackThumbUrls = signal<Record<string, string>>({});

  private touchStartY: number | null = null;
  private readonly pullThreshold = 64;
  private readonly loadedThumbKeys = new Map<string, string>();
  private readonly objectUrlsToRevoke: string[] = [];

  private readonly loadSentinel = viewChild<ElementRef<HTMLDivElement>>('loadSentinel');
  private observer: IntersectionObserver | null = null;

  readonly statusOptions: SaleStatusOption[] = [
    { value: null, label: 'Todas' },
    { value: 'confirmed', label: 'Confirmadas' },
    { value: 'cancelled', label: 'Canceladas' },
  ];

  readonly shipmentFilterOptions: { value: string | null; label: string }[] = [
    { value: null, label: 'Todos los pedidos' },
    { value: 'awaiting_label,pending_pack,packed', label: 'En preparación' },
    { value: 'shipped,delivered', label: 'Enviados / Entregados' },
    { value: 'completed', label: 'Completados' },
    { value: 'returning,returned,not_collected,lost,issue', label: 'Devoluciones / Incidencias' },
  ];

  readonly excelOptions: { value: boolean | null; label: string }[] = [
    { value: null, label: 'Todas' },
    { value: false, label: 'Sin registrar en Excel' },
    { value: true, label: 'Registradas en Excel' },
  ];

  readonly sellerOptions: { value: 'mine' | null; label: string }[] = [
    { value: null, label: 'Todos los vendedores' },
    { value: 'mine', label: 'Mis ventas' },
  ];

  readonly activeFilterLabel = computed(() => {
    if (this.store.sellerFilter() === 'mine') {
      return 'Mis ventas';
    }
    const excel = this.store.excelFilter();
    if (excel === false) {
      return 'Sin registrar en Excel';
    }
    if (excel === true) {
      return 'Registradas en Excel';
    }
    const shipFilter = this.store.shipmentStatusFilter();
    if (shipFilter) {
      const matched = this.shipmentFilterOptions.find((o) => o.value === shipFilter);
      if (matched) {
        return matched.label;
      }
    }
    const current = this.store.statusFilter();
    if (current === 'confirmed') {
      return 'Ventas confirmadas';
    }
    if (current === 'cancelled') {
      return 'Ventas canceladas';
    }
    return 'Ventas';
  });

  readonly hasCustomFilter = computed(
    () =>
      this.store.statusFilter() !== null ||
      this.store.shipmentStatusFilter() !== null ||
      this.store.excelFilter() !== null ||
      this.store.sellerFilter() !== null ||
      this.store.searchQuery().trim().length > 0
  );

  constructor() {
    effect(() => {
      const list = this.store.sales();
      for (const sale of list) {
        if (sale.product_cover_photo_id) {
          continue;
        }
        const att =
          this.firstAttachment(sale, 'package_evidence') ??
          this.firstAttachment(sale, 'item_reference');
        if (!att) {
          continue;
        }
        if (this.loadedThumbKeys.get(sale.id) === att.id) {
          continue;
        }
        this.loadedThumbKeys.set(sale.id, att.id);
        void this.resolveFallbackThumb(sale.id, att.id);
      }
    });

    // Scroll infinito: al asomar el centinela (o al terminar una carga y seguir
    // visible) se pide la siguiente página automáticamente.
    effect(() => {
      const el = this.loadSentinel();
      const busy = this.store.loadingMore();
      const hasMore = this.store.hasMore();
      this.disconnectObserver();
      if (!el || !hasMore || busy || typeof IntersectionObserver === 'undefined') {
        return;
      }
      this.observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            this.store.loadMore();
          }
        },
        { rootMargin: '250px 0px' }
      );
      this.observer.observe(el.nativeElement);
    });
  }

  ngOnInit(): void {
    this.store.init();
  }

  ngOnDestroy(): void {
    this.disconnectObserver();
    for (const url of this.objectUrlsToRevoke) {
      URL.revokeObjectURL(url);
    }
    this.objectUrlsToRevoke.length = 0;
  }

  private disconnectObserver(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
  }

  private async resolveFallbackThumb(saleId: string, attachmentId: string): Promise<void> {
    try {
      const resolved = await this.salesService.resolveAttachmentViewUrl(saleId, attachmentId, false);
      if (resolved.isObjectUrl) {
        this.objectUrlsToRevoke.push(resolved.url);
      }
      this.fallbackThumbUrls.update((prev) => ({ ...prev, [saleId]: resolved.url }));
    } catch {
      // Silencioso: se mantiene el icono de respaldo
    }
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.filterMenuOpen()) {
      this.filterMenuOpen.set(false);
    }
  }

  toggleFilterMenu(ev: Event): void {
    ev.stopPropagation();
    this.filterMenuOpen.update((v) => !v);
  }

  selectStatus(status: SaleStatus | null): void {
    this.store.setStatusFilter(status);
    this.filterMenuOpen.set(false);
  }

  selectShipmentFilter(value: string | null): void {
    this.store.setShipmentStatusFilter(value);
    this.filterMenuOpen.set(false);
  }

  selectExcelFilter(value: boolean | null): void {
    this.store.setExcelFilter(value);
    this.filterMenuOpen.set(false);
  }

  selectSellerFilter(value: 'mine' | null): void {
    this.store.setSellerFilter(value);
    this.filterMenuOpen.set(false);
  }

  openSaleEditor(sale: SaleSummary): void {
    void this.router.navigate(['/sales', sale.id]);
  }

  onTouchStart(ev: TouchEvent): void {
    if (window.scrollY > 2 || ev.touches.length !== 1 || this.refreshing()) {
      this.touchStartY = null;
      return;
    }
    this.touchStartY = ev.touches[0].clientY;
  }

  onTouchMove(ev: TouchEvent): void {
    if (this.touchStartY === null || ev.touches.length !== 1) {
      return;
    }
    const delta = ev.touches[0].clientY - this.touchStartY;
    if (delta <= 0) {
      this.pullDistance.set(0);
      return;
    }
    this.pullDistance.set(Math.min(96, Math.round(delta * 0.45)));
  }

  onTouchEnd(): void {
    if (this.touchStartY === null) {
      return;
    }
    const pulled = this.pullDistance();
    this.touchStartY = null;
    this.pullDistance.set(0);
    if (pulled >= this.pullThreshold) {
      this.refreshing.set(true);
      this.store.loadSales();
      setTimeout(() => this.refreshing.set(false), 750);
    }
  }

  firstAttachment(sale: SaleSummary, kind: SaleAttachmentKind): SaleAttachment | null {
    return sale.attachments?.find((a) => a.kind === kind) ?? null;
  }

  /**
   * Productos del lote con foto de portada (sin repetir la portada principal)
   * para la tira compacta con scroll de la tarjeta. Máximo 20 para no saturar el DOM.
   */
  lotCoverItems(sale: SaleSummary): SaleItem[] {
    const items = sale.items ?? [];
    return items
      .filter(
        (i) => i.cover_photo_id && i.cover_photo_id !== sale.product_cover_photo_id
      )
      .slice(0, 20);
  }

  hasPrice(sale: SaleSummary): boolean {
    return Number(sale.sale_price || 0) > 0;
  }

  shipmentStatusLabel(status: ShipmentStatus): string {
    return shipmentStatusLabel(status);
  }

  shipmentBadgeClass(status: ShipmentStatus): string {
    return shipmentBadgeClass(status);
  }
}
