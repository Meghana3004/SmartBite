import { CurrencyPipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { MenuItem, Shop } from '../core/models';

@Component({
  imports: [CurrencyPipe],
  template: `
    <h1>{{ shop()?.name }}</h1>
    @for (item of shop()?.items; track item.id) {
      <div class="card row">
        <div>
          <strong>{{ item.name }}</strong> <small>{{ item.isVeg ? 'Veg' : 'Non-veg' }}</small>
          <span>{{ item.description }}</span>
          <span>{{ item.pricePaise / 100 | currency: 'INR' }} · {{ item.stock }} left</span>
        </div>
        <div class="row">
          <button (click)="change(item, -1)" [disabled]="!quantity(item.id)">−</button>
          <span>{{ quantity(item.id) }}</span>
          <button (click)="change(item, 1)" [disabled]="quantity(item.id) >= item.stock || quantity(item.id) >= 20">+</button>
        </div>
      </div>
    }
    @if (total()) {
      <button (click)="place()" [disabled]="busy()">Place order · {{ total() / 100 | currency: 'INR' }}</button>
    }
    <p class="error">{{ error() }}</p>
  `,
})
export class MenuPage implements OnInit {
  private http = inject(HttpClient);
  private router = inject(Router);
  id = input.required<string>();
  shop = signal<(Shop & { items: MenuItem[] }) | null>(null);
  cart = signal<Record<number, number>>({});
  busy = signal(false);
  error = signal('');
  // Reused on retry, so a lost response cannot create a second order.
  private orderKey = crypto.randomUUID();

  total = computed(() =>
    (this.shop()?.items ?? []).reduce((sum, i) => sum + i.pricePaise * (this.cart()[i.id] ?? 0), 0),
  );

  ngOnInit() { this.load(); }

  load() {
    this.http.get<Shop & { items: MenuItem[] }>(`/api/shops/${this.id()}`).subscribe((s) => this.shop.set(s));
  }

  quantity(id: number) { return this.cart()[id] ?? 0; }

  change(item: MenuItem, delta: number) {
    this.cart.update((c) => ({ ...c, [item.id]: Math.max(0, (c[item.id] ?? 0) + delta) }));
    this.orderKey = crypto.randomUUID(); // a changed cart is a new order
  }

  place() {
    this.busy.set(true);
    const items = Object.entries(this.cart())
      .filter(([, quantity]) => quantity > 0)
      .map(([id, quantity]) => ({ menuItemId: Number(id), quantity }));
    const headers = new HttpHeaders({ 'Idempotency-Key': this.orderKey });
    this.http.post('/api/orders', { shopId: Number(this.id()), items }, { headers }).subscribe({
      next: () => this.router.navigateByUrl('/orders'),
      error: (e) => {
        this.busy.set(false);
        this.error.set(e.error?.error ?? 'Order failed');
        this.load();
      },
    });
  }
}
