import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { ProductSummary } from '../../core/models/catalog.model';
import { SaleDraftSelectionService } from '../../core/services/sale-draft-selection.service';
import {
  CreateSaleSubmitEvent,
  SaleCreateFormComponent,
} from './sale-create-form.component';
import { SalesStore } from './sales.store';

@Component({
  selector: 'app-sale-create-page',
  standalone: true,
  imports: [CommonModule, RouterLink, SaleCreateFormComponent],
  providers: [SalesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="sale-new-page">
      <header class="new-head">
        <a routerLink="/sales" class="back-btn" aria-label="Volver a Ventas">← Volver</a>
        <h1>Nueva venta</h1>
      </header>

      <app-sale-create-form
        [marketplaces]="store.marketplaces()"
        [sellers]="store.sellers()"
        [defaultSellerId]="store.currentUserId()"
        [initialProducts]="initialProducts()"
        [saving]="store.savingSale()"
        (submitSale)="onCreateSubmit($event)"
        (cancel)="goBack()"
      />
    </section>
  `,
  styles: [`
    .sale-new-page {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
      max-width: 760px;
      margin: 0 auto;
      width: 100%;
    }
    .new-head {
      display: flex;
      align-items: center;
      gap: 0.75rem;
    }
    .new-head h1 {
      margin: 0;
      font-size: 1.25rem;
      font-weight: 700;
      color: var(--text-primary);
    }
    .back-btn {
      display: inline-flex;
      align-items: center;
      padding: 0.4rem 0.78rem;
      border-radius: var(--radius-pill);
      background: var(--bg-card);
      color: var(--text-primary);
      font-size: 0.82rem;
      font-weight: 600;
      text-decoration: none;
    }
    .back-btn:hover {
      background: var(--bg-card-hover);
    }
    @media (max-width: 980px) {
      .sale-new-page {
        padding: 0.75rem 0.9rem calc(5.5rem + env(safe-area-inset-bottom));
      }
      .new-head h1 {
        font-size: 1.12rem;
      }
    }
  `],
})
export class SaleCreatePageComponent implements OnInit {
  readonly store = inject(SalesStore);
  private readonly router = inject(Router);
  private readonly draftSelection = inject(SaleDraftSelectionService);

  readonly initialProducts = signal<ProductSummary[]>([]);

  ngOnInit(): void {
    this.initialProducts.set(this.draftSelection.consumeDraftProducts());
    this.store.initCreateForm();
  }

  async onCreateSubmit(ev: CreateSaleSubmitEvent): Promise<void> {
    const ok = await this.store.createSaleWithAttachments(
      ev.payload,
      ev.labelFile,
      ev.itemPhotoFile,
      ev.packagePhotoFile
    );
    if (ok) {
      void this.router.navigate(['/sales']);
    }
  }

  goBack(): void {
    void this.router.navigate(['/sales']);
  }
}
