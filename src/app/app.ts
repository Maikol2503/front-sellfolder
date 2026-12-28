import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { PwaInstallService } from './core/services/pwa-install.service';
import { ToastContainerComponent } from './shared/components/toast-container/toast-container.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, ToastContainerComponent],
  template: `
    <router-outlet />
    <app-toast-container />
  `,
})
export class App {
  // Inicializa la escucha de beforeinstallprompt desde el arranque (antes del login)
  private readonly _pwaInstall = inject(PwaInstallService);
}
