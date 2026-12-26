import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class LayoutStateService {
  readonly mobileSidebarOpen = signal(false);
  readonly skuSearchQuery = signal('');

  toggleMobileSidebar(): void {
    this.mobileSidebarOpen.update((open) => !open);
  }

  closeMobileSidebar(): void {
    this.mobileSidebarOpen.set(false);
  }

  setSkuSearch(query: string): void {
    this.skuSearchQuery.set(query);
  }
}
