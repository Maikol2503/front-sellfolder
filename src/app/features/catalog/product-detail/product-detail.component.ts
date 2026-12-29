import { DatePipe, NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { PhotoLightboxComponent } from '../../../shared/components/photo-lightbox/photo-lightbox.component';
import { SecureImgComponent } from '../../../shared/components/secure-img/secure-img.component';
import { ProductDetailStore } from './product-detail.store';
import { ProductLeaveModalComponent } from './product-leave-modal.component';
import { ProductMarkSoldModalComponent } from './product-mark-sold-modal.component';

@Component({
  selector: 'app-product-detail',
  standalone: true,
  imports: [
    RouterLink,
    FormsModule,
    DatePipe,
    NgTemplateOutlet,
    SecureImgComponent,
    PhotoLightboxComponent,
    ProductLeaveModalComponent,
    ProductMarkSoldModalComponent,
  ],
  providers: [ProductDetailStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './product-detail.component.html',
  styleUrl: './product-detail.component.css',
})
export class ProductDetailComponent implements OnInit, OnDestroy {
  readonly store = inject(ProductDetailStore);
  protected readonly String = String;

  ngOnInit(): void {
    this.store.init();
  }

  ngOnDestroy(): void {
    this.store.destroy();
  }

  canLeaveRoute(): boolean {
    return this.store.canLeaveRoute();
  }

  @HostListener('document:click')
  onDocumentClickCloseMenus(): void {
    this.store.onDocumentClickCloseMenus();
  }

  @HostListener('window:beforeunload', ['$event'])
  onWindowBeforeUnload(event: BeforeUnloadEvent): void {
    this.store.onWindowBeforeUnload(event);
  }

  @HostListener('window:mousemove', ['$event'])
  onWindowMouseMove(event: MouseEvent): void {
    this.store.onWindowMouseMove(event);
  }

  @HostListener('window:mouseup')
  onWindowMouseUp(): void {
    this.store.onWindowMouseUp();
  }
}
