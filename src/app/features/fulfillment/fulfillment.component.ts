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
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { ShipmentStatus } from '../../core/models/commerce.model';
import { FulfillmentQueueStore } from './fulfillment-queue.store';
import { ShipmentQueueCardComponent } from './shipment-queue-card.component';

interface StatusOption {
  value: ShipmentStatus | null;
  label: string;
  countKey?: ShipmentStatus;
}

@Component({
  selector: 'app-fulfillment',
  standalone: true,
  imports: [CommonModule, FormsModule, ShipmentQueueCardComponent],
  providers: [FulfillmentQueueStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './fulfillment.component.html',
  styleUrl: './fulfillment.component.css',
})
export class FulfillmentComponent implements OnInit, OnDestroy {
  readonly store = inject(FulfillmentQueueStore);
  private readonly sanitizer = inject(DomSanitizer);

  readonly filterMenuOpen = signal(false);
  readonly pullDistance = signal(0);
  readonly refreshing = signal(false);

  private touchStartY: number | null = null;
  private readonly pullThreshold = 64;

  private readonly loadSentinel = viewChild<ElementRef<HTMLDivElement>>('loadSentinel');
  private observer: IntersectionObserver | null = null;

  constructor() {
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

  readonly statusOptions: StatusOption[] = [
    { value: 'pending_pack', label: 'Por empaquetar', countKey: 'pending_pack' },
    { value: 'packed', label: 'Empaquetados', countKey: 'packed' },
    { value: 'shipped', label: 'Enviados', countKey: 'shipped' },
    { value: 'issue', label: 'Incidencia', countKey: 'issue' },
    { value: null, label: 'Todos' },
  ];

  readonly activeFilterLabel = computed(() => {
    const current = this.store.statusFilter();
    const opt = this.statusOptions.find((o) => o.value === current);
    const label = opt?.label ?? 'Envíos';
    if (opt?.countKey) {
      const cnt = this.store.counts()[opt.countKey] || 0;
      return `${label} (${cnt})`;
    }
    return label;
  });

  readonly hasCustomFilter = computed(
    () => this.store.statusFilter() !== 'pending_pack' || this.store.searchQuery().trim().length > 0
  );

  ngOnInit(): void {
    this.store.init();
  }

  ngOnDestroy(): void {
    this.disconnectObserver();
    this.store.destroy();
  }

  private disconnectObserver(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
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

  selectStatus(status: ShipmentStatus | null): void {
    this.store.setStatusFilter(status);
    this.filterMenuOpen.set(false);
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
    // Resistencia suave al arrastrar hacia abajo
    const damped = Math.min(96, Math.round(delta * 0.45));
    this.pullDistance.set(damped);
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
      this.store.loadQueue(true);
      setTimeout(() => this.refreshing.set(false), 750);
    }
  }

  safeUrl(url: string): SafeResourceUrl {
    return this.sanitizer.bypassSecurityTrustResourceUrl(url);
  }
}
