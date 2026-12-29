import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';

import { FulfillmentQueueStore } from './fulfillment-queue.store';
import { ShipmentQueueCardComponent } from './shipment-queue-card.component';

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

  safeUrl(url: string): SafeResourceUrl {
    return this.sanitizer.bypassSecurityTrustResourceUrl(url);
  }

  ngOnInit(): void {
    this.store.init();
  }

  ngOnDestroy(): void {
    this.store.destroy();
  }
}
