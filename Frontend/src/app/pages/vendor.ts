import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { Order } from '../core/models';
import { poll } from '../core/poll';
import { VendorInsights } from './vendor-insights';

@Component({
  imports: [VendorInsights],
  template: `
    <h1>Incoming orders</h1>
    <p class="error">{{ error() }}</p>
    @for (order of orders(); track order.id) {
      <div class="card">
        <strong>#{{ order.id }} · {{ order.status }}</strong>
        @for (item of order.items; track $index) { <span>{{ item.quantity }} × {{ item.name }}</span> }
        @switch (order.status) {
          @case ('PLACED') { <button (click)="advance(order.id, 'PREPARING')">Start preparing</button> }
          @case ('PREPARING') { <button (click)="advance(order.id, 'READY')">Mark ready</button> }
          @case ('READY') {
            <div class="row">
              <input #code placeholder="Pickup code" inputmode="numeric" maxlength="6" />
              <button (click)="pickUp(order.id, code.value)">Hand over</button>
            </div>
          }
        }
      </div>
    } @empty { <p>No open orders.</p> }
    <app-vendor-insights />
  `,
})
export class VendorPage {
  private http = inject(HttpClient);
  orders = signal<Order[]>([]);
  error = signal('');
  private refresh = poll<Order[]>('/api/vendor/orders', (o) => this.orders.set(o));

  advance(id: number, status: 'PREPARING' | 'READY') {
    this.run(this.http.patch(`/api/vendor/orders/${id}/status`, { status }));
  }

  pickUp(id: number, code: string) {
    this.run(this.http.post(`/api/vendor/orders/${id}/pickup`, { code }));
  }

  private run(request: Observable<unknown>) {
    this.error.set('');
    request.subscribe({
      next: this.refresh,
      error: (e) => this.error.set(e.error?.error ?? 'Action failed'),
    });
  }
}
