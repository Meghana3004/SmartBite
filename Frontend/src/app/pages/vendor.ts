import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiOrder as Order } from '../core/models';
import { poll } from '../core/poll';
import { VendorInsights } from './vendor-insights';
import { VendorMenu } from './vendor-menu';
import { HeaderComponent } from '../header/header.component';

@Component({
  imports: [VendorInsights, VendorMenu, HeaderComponent],
  template: `
    <div class="vendor max-w-4xl mx-auto p-4">
    <app-header></app-header>
    <app-vendor-menu />
    <h1>Incoming orders</h1>
    <p class="error">{{ error() }}</p>
    @for (order of orders(); track order.id) {
      <div class="card">
        <strong>#{{ order.id }} · {{ order.status }}</strong>
        <small>{{ order.paymentMethod === 'LEGACY'
          ? 'Payment status not tracked'
          : order.paymentMethod === 'AT_PICKUP' && order.paymentStatus === 'UNPAID'
            ? 'Payment due at pickup' : 'Paid online' }}</small>
        @if (order.status !== 'READY') { <small>Queue position: #{{ order.queuePosition }}</small> }
        @for (item of order.items; track $index) { <span>{{ item.quantity }} × {{ item.name }}</span> }
        @switch (order.status) {
          @case ('PLACED') { <button (click)="advance(order.id, 'PREPARING')">Start preparing</button> }
          @case ('PREPARING') { <button (click)="advance(order.id, 'READY')">Mark ready</button> }
          @case ('READY') {
            <div class="row">
              <input #code placeholder="Pickup code" inputmode="numeric" maxlength="6" />
              <button (click)="pickUp(order.id, code.value)">
                {{ order.paymentMethod === 'AT_PICKUP' && order.paymentStatus === 'UNPAID'
                  ? 'Confirm payment & hand over' : 'Hand over' }}
              </button>
            </div>
          }
        }
      </div>
    } @empty { <p>No open orders.</p> }
    <app-vendor-insights />
    </div>
  `,
  styles: `
    h1 { font-size: 1.5rem; font-weight: 700; margin-bottom: 12px; }
    .card { display: flex; flex-direction: column; gap: 6px; background: #fff; border: 1px solid #e5e7eb; border-radius: 16px; padding: 16px; margin-bottom: 12px; box-shadow: 0 4px 12px rgba(0,0,0,.06); }
    .card button { background: #15803d; color: #fff; border-radius: 10px; padding: 8px 14px; font-weight: 600; }
    .row { display: flex; gap: 8px; } input { border: 1px solid #d1d5db; border-radius: 8px; padding: 8px; }
    .error { color: #dc2626; }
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
