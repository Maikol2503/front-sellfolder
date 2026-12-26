import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { SidebarComponent } from '../sidebar/sidebar.component';
import { TopbarComponent } from '../topbar/topbar.component';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, SidebarComponent, TopbarComponent],
  template: `
    <div class="dashboard-shell">
      <app-sidebar />

      <div class="dashboard-main">
        <app-topbar />
        <main class="dashboard-content">
          <router-outlet />
        </main>
      </div>
    </div>
  `,
  styles: [`
    .dashboard-shell {
      display: flex;
      min-height: 100vh;
      width: 100%;
      background: var(--bg-app);
    }
    .dashboard-main {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .dashboard-content {
      flex: 1;
      padding: 1.5rem 1.75rem 3rem;
      max-width: 1440px;
      width: 100%;
      margin: 0 auto;
    }
    @media (max-width: 640px) {
      .dashboard-content {
        padding: 1rem 1rem 2.5rem;
      }
    }
  `],
})
export class MainLayoutComponent {}
