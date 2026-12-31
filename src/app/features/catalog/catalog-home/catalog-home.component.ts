import { ChangeDetectionStrategy, Component, HostListener, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { ProductSummary } from '../../../core/models/catalog.model';
import { TeamMember } from '../../../core/models/team.model';
import { AuthService } from '../../../core/services/auth.service';
import { CatalogService, ListProductsQuery } from '../../../core/services/catalog.service';
import { LayoutStateService } from '../../../core/services/layout-state.service';
import { SaleDraftSelectionService } from '../../../core/services/sale-draft-selection.service';
import { TeamService } from '../../../core/services/team.service';
import { CatalogProductCardComponent } from './catalog-product-card.component';

type StatusFilter = 'free' | 'mine' | 'published' | 'sold' | 'all';
const PAGE_SIZE = 24;

@Component({
  selector: 'app-catalog-home',
  standalone: true,
  imports: [FormsModule, CatalogProductCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './catalog-home.component.html',
  styleUrl: './catalog-home.component.css',
})
export class CatalogHomeComponent {
  readonly auth = inject(AuthService);
  readonly catalog = inject(CatalogService);
  readonly layout = inject(LayoutStateService);
  private readonly teamService = inject(TeamService);
  private readonly router = inject(Router);
  private readonly saleDraftSelection = inject(SaleDraftSelectionService);

  readonly canCreateSale = computed(
    () => this.auth.hasPermission('sales:create') || this.auth.hasPermission('sales:manage')
  );
  readonly selectionMode = signal(false);
  readonly selectedForSale = signal<ProductSummary[]>([]);
  readonly selectedSaleIdsSet = computed(
    () => new Set(this.selectedForSale().map((p) => p.id))
  );

  readonly statusOptions: { value: StatusFilter; label: string }[] = [
    { value: 'free', label: 'Disponibles para apartar' },
    { value: 'mine', label: 'Mis apartados' },
    { value: 'published', label: 'Mis publicados' },
    { value: 'sold', label: 'Vendidos' },
    { value: 'all', label: 'Todos' },
  ];

  readonly statusFilter = signal<StatusFilter>('free');
  readonly takenByMemberId = signal('');
  readonly memberMenuOpen = signal(false);
  readonly mobileFilterOpen = signal(false);
  readonly hasCustomFilter = computed(
    () => this.statusFilter() !== 'free' || !!this.takenByMemberId()
  );
  readonly activeFilterLabel = computed(() => {
    const memberName = this.selectedMemberName();
    if (memberName) {
      return `Apartados por: ${memberName}`;
    }
    const current = this.statusFilter();
    return (
      this.statusOptions.find((o) => o.value === current)?.label ||
      'Disponibles para apartar'
    );
  });
  readonly teamMembers = signal<TeamMember[]>([]);
  readonly selectedMemberName = computed(() => {
    const id = this.takenByMemberId();
    if (!id) return null;
    return this.teamMembers().find((m) => m.user.id === id)?.user.full_name || null;
  });
  readonly items = signal<ProductSummary[]>([]);
  readonly total = signal(0);
  readonly hasMore = signal(false);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly loadingMore = signal(false);

  readonly droppingFiles = signal(false);

  constructor() {
    effect((onCleanup) => {
      const q = this.layout.skuSearchQuery();
      const filter = this.statusFilter();
      const memberUserId = this.takenByMemberId();
      const tenantId = this.auth.activeTenant()?.id;
      if (!tenantId) return;

      if (q) {
        const timer = setTimeout(() => {
          untracked(() => this.fetchPage(null, q, filter, memberUserId, false));
        }, 240);
        onCleanup(() => clearTimeout(timer));
      } else {
        untracked(() => this.fetchPage(null, q, filter, memberUserId, false));
      }
    });

    effect(() => {
      const tenantId = this.auth.activeTenant()?.id;
      if (!tenantId || !this.auth.hasPermission('can_manage_team')) {
        this.teamMembers.set([]);
        return;
      }
      untracked(() => {
        this.teamService.listMembers(100, 0).subscribe({
          next: (res) => this.teamMembers.set(res.items.filter((m) => m.is_active)),
          error: () => this.teamMembers.set([]),
        });
      });
    });
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.memberMenuOpen()) {
      this.memberMenuOpen.set(false);
    }
    if (this.mobileFilterOpen()) {
      this.mobileFilterOpen.set(false);
    }
  }

  toggleSelectionMode(): void {
    const next = !this.selectionMode();
    this.selectionMode.set(next);
    if (!next) {
      this.selectedForSale.set([]);
    }
  }

  toggleProductForSale(prod: ProductSummary): void {
    if (prod.status === 'sold') return;
    this.selectedForSale.update((list) =>
      list.some((p) => p.id === prod.id)
        ? list.filter((p) => p.id !== prod.id)
        : [...list, prod]
    );
  }

  clearSelectedForSale(): void {
    this.selectedForSale.set([]);
  }

  goToSellSelected(): void {
    const picked = this.selectedForSale();
    if (picked.length === 0) return;
    this.saleDraftSelection.setDraftProducts(picked);
    this.selectionMode.set(false);
    this.selectedForSale.set([]);
    void this.router.navigate(['/sales/new']);
  }

  toggleMemberMenu(): void {
    this.memberMenuOpen.update((open) => !open);
  }

  toggleMobileFilterMenu(): void {
    this.mobileFilterOpen.update((open) => !open);
  }

  selectFilter(filter: StatusFilter): void {
    this.memberMenuOpen.set(false);
    this.mobileFilterOpen.set(false);
    this.takenByMemberId.set('');
    this.statusFilter.set(filter);
  }

  onSelectMemberFilter(userId: string): void {
    this.memberMenuOpen.set(false);
    this.mobileFilterOpen.set(false);
    this.takenByMemberId.set(userId);
  }

  clearMemberFilter(event: Event): void {
    event.stopPropagation();
    this.memberMenuOpen.set(false);
    this.mobileFilterOpen.set(false);
    this.takenByMemberId.set('');
  }

  memberInitials(fullName: string): string {
    return (fullName || 'U')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('');
  }

  resetFilters(): void {
    this.layout.setSkuSearch('');
    this.takenByMemberId.set('');
    this.statusFilter.set('free');
  }

  onSkuSearchInput(event: Event): void {
    this.layout.setSkuSearch((event.target as HTMLInputElement).value);
  }

  onCanvasDragOver(event: DragEvent): void {
    if (!this.auth.hasPermission('can_create')) return;
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      this.droppingFiles.set(true);
    }
  }

  onCanvasDragLeave(event: DragEvent): void {
    event.preventDefault();
    this.droppingFiles.set(false);
  }

  onQuickProductFiles(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      const files = Array.from(input.files);
      input.value = '';
      this.catalog.startVirtualProductFromFiles(files);
    }
  }

  onCanvasDropNewProduct(event: DragEvent): void {
    if (!this.auth.hasPermission('can_create')) return;
    const fileList = event.dataTransfer?.files;
    if (!fileList?.length) return;
    event.preventDefault();
    this.droppingFiles.set(false);
    this.catalog.startVirtualProductFromFiles(Array.from(fileList));
  }

  loadMore(): void {
    if (!this.hasMore() || this.loadingMore()) return;
    this.fetchPage(
      this.nextCursor(),
      this.layout.skuSearchQuery(),
      this.statusFilter(),
      this.takenByMemberId(),
      true
    );
  }

  private fetchPage(
    cursor: string | null,
    q: string,
    filter: StatusFilter,
    memberUserId: string,
    append: boolean
  ): void {
    if (append) {
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
      this.nextCursor.set(null);
    }

    const query: ListProductsQuery = { q, limit: PAGE_SIZE, cursor };
    if (memberUserId) {
      query.status = 'available';
      query.taken_by_user_id = memberUserId;
    } else if (filter === 'free') {
      query.status = 'available';
      query.has_available_folders = true;
    } else if (filter === 'mine') {
      query.status = 'available';
      query.taken_by_user_id = 'me';
      query.is_published = false;
    } else if (filter === 'published') {
      query.status = 'available';
      query.taken_by_user_id = 'me';
      query.is_published = true;
    } else if (filter === 'sold') {
      query.status = 'sold';
    }

    this.catalog.listProducts(query).subscribe({
      next: (res) => {
        this.items.set(append ? [...this.items(), ...res.items] : res.items);
        this.total.set(res.total);
        this.hasMore.set(res.has_more);
        this.nextCursor.set(res.next_cursor ?? null);
        this.loading.set(false);
        this.loadingMore.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.loadingMore.set(false);
      },
    });
  }
}
