import { Component, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink],
  template: `
    <header class="row">
      <strong>SmartBite</strong>
      @if (auth.session(); as s) {
        <nav class="row">
          @if (s.user.role === 'EMPLOYEE') { <a routerLink="/shops">Counters</a> <a routerLink="/orders">My orders</a> }
          <span>{{ s.user.name }}</span>
          <button (click)="auth.logout()">Sign out</button>
        </nav>
      }
    </header>
    <main><router-outlet /></main>
  `,
})
export class App {
  auth = inject(AuthService);
}
