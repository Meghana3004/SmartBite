import { CurrencyPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { Order } from '../core/models';
import { poll } from '../core/poll';

@Component({
  imports: [CurrencyPipe],
  template: `
    <h1>My orders</h1>
    @for (order of orders(); track order.id) {
      <div class="card">
        <strong>#{{ order.id }} · {{ order.shopName }} · {{ order.status }}</strong>
        @for (item of order.items; track $index) { <span>{{ item.quantity }} × {{ item.name }}</span> }
        <span>{{ order.totalPaise / 100 | currency: 'INR' }}</span>
        @if (order.status === 'READY') { <span>Show this code at the counter: <b>{{ order.pickupCode }}</b></span> }
        @if (order.status === 'PLACED') { <button (click)="cancel(order.id)">Cancel</button> }
      </div>
    } @empty { <p>No orders yet.</p> }
  `,
})
export class MyOrdersPage {
  private http = inject(HttpClient);
  orders = signal<Order[]>([]);
  private refresh = poll<Order[]>('/api/orders', (o) => this.orders.set(o));

  cancel(id: number) {
    this.http.post(`/api/orders/${id}/cancel`, {}).subscribe({ next: this.refresh, error: this.refresh });
  }
}
