import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import {
  SaleAttachment,
  SaleAttachmentKind,
  SaleSummary,
  ShipmentStatus,
} from '../../core/models/commerce.model';
import { SecureImgComponent } from '../../shared/components/secure-img/secure-img.component';
import {
  CreateSaleSubmitEvent,
  SaleCreateFormComponent,
} from './sale-create-form.component';
import { SalesStore } from './sales.store';

@Component({
  selector: 'app-sales',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, SecureImgComponent, SaleCreateFormComponent],
  providers: [SalesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sales.component.html',
  styleUrl: './sales.component.css',
})
export class SalesComponent implements OnInit {
  readonly store = inject(SalesStore);

  ngOnInit(): void {
    this.store.init();
  }

  async onCreateSubmit(ev: CreateSaleSubmitEvent): Promise<void> {
    await this.store.createSaleWithAttachments(
      ev.payload,
      ev.labelFile,
      ev.itemPhotoFile,
      ev.packagePhotoFile
    );
  }

  firstAttachment(sale: SaleSummary, kind: SaleAttachmentKind): SaleAttachment | null {
    return sale.attachments?.find((a) => a.kind === kind) ?? null;
  }

  onUploadAttachment(saleId: string, kind: SaleAttachmentKind, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) {
      this.store.uploadAttachment(saleId, kind, file);
    }
  }

  attachmentKindLabel(kind: SaleAttachmentKind): string {
    switch (kind) {
      case 'shipping_label':
        return '🏷️ Etiqueta';
      case 'item_reference':
        return '👕 Prenda';
      case 'package_evidence':
        return '📦 Paquete';
    }
  }

  shipmentStatusLabel(status: ShipmentStatus): string {
    switch (status) {
      case 'awaiting_label':
        return 'Sin etiqueta';
      case 'pending_pack':
        return 'Pendiente empaquetar';
      case 'packed':
        return 'Empaquetado';
      case 'shipped':
        return 'Enviado';
      case 'issue':
        return 'Incidencia';
      case 'cancelled':
        return 'Cancelado';
    }
  }

  shipmentBadgeClass(status: ShipmentStatus): string {
    switch (status) {
      case 'awaiting_label':
        return 'pill-channel';
      case 'pending_pack':
        return 'pill-pending';
      case 'packed':
        return 'pill-packed';
      case 'shipped':
        return 'pill-shipped';
      case 'issue':
      case 'cancelled':
        return 'pill-danger';
    }
  }
}
