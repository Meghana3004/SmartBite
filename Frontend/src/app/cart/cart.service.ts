import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, EMPTY, catchError, firstValueFrom, switchMap, timer } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { ApiOrder } from '../core/models';
import { NotificationService } from '../notification/notification.service';

export interface CartItem {
  id: string;
  name: string;
  price: number; // rupees, for display only; the server sets the charged price
  quantity: number;
  image: string;
  isVeg: boolean;
  vendor: string;
  shopId: number;
}

export interface Order {
  id: string;
  items: { name: string; quantity: number }[];
  status: string;
  vendor: string;
  queuePosition: number;
  estimatedTime: number;
  canCancel: boolean;
  remainingTime: number;
  pickupCode?: string;
}

@Injectable({ providedIn: 'root' })
export class CartService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private notifications = inject(NotificationService);

  private cartItems = new BehaviorSubject<CartItem[]>(JSON.parse(localStorage.getItem('cartItems') ?? '[]'));
  private orders = new BehaviorSubject<Order[]>([]);
  cartItems$ = this.cartItems.asObservable();
  currentOrders$ = this.orders.asObservable();

  // One idempotency key per shop, kept until the cart changes, so a retry cannot order twice.
  private keys = new Map<number, string>();

  constructor() {
    timer(0, 5000)
      .pipe(switchMap(() => this.fetch()))
      .subscribe((orders) => this.apply(orders));
  }

  private fetch() {
    if (this.auth.session()?.user.role !== 'EMPLOYEE') return EMPTY;
    return this.http.get<ApiOrder[]>('/api/orders').pipe(catchError(() => EMPTY));
  }

  refresh() { this.fetch().subscribe((orders) => this.apply(orders)); }

  private apply(all: ApiOrder[]) {
    const seen: Record<number, string> = JSON.parse(localStorage.getItem('orderStatuses') ?? '{}');
    for (const o of all) {
      if (seen[o.id] && seen[o.id] !== 'READY' && o.status === 'READY') {
        this.notifications.addOrderReadyNotification(String(o.id), o.shopName);
      }
      seen[o.id] = o.status;
    }
    localStorage.setItem('orderStatuses', JSON.stringify(seen));
    this.orders.next(
      all
        .filter((o) => ['PLACED', 'PREPARING', 'READY'].includes(o.status))
        .map((o) => ({
          id: String(o.id),
          items: o.items,
          status: o.status.toLowerCase(),
          vendor: o.shopName,
          queuePosition: o.queuePosition,
          estimatedTime: o.status === 'READY' ? 0 : Math.max(1, o.queuePosition) * 4,
          canCancel: o.canCancel,
          remainingTime: o.cancelSeconds,
          pickupCode: o.pickupCode,
        })),
    );
  }

  private save(items: CartItem[]) {
    this.keys.clear();
    this.cartItems.next(items);
    localStorage.setItem('cartItems', JSON.stringify(items));
  }

  addToCart(item: Omit<CartItem, 'quantity'>) {
    const items = this.cartItems.value;
    const found = items.find((i) => i.id === item.id);
    this.save(found ? items.map((i) => (i === found ? { ...i, quantity: i.quantity + 1 } : i)) : [...items, { ...item, quantity: 1 }]);
  }

  updateQuantity(id: string, quantity: number) {
    if (quantity <= 0) return this.removeFromCart(id);
    this.save(this.cartItems.value.map((i) => (i.id === id ? { ...i, quantity: Math.min(quantity, 20) } : i)));
  }

  removeFromCart(id: string) { this.save(this.cartItems.value.filter((i) => i.id !== id)); }
  clearCart() { this.save([]); }
  getCartTotal() { return this.cartItems.value.reduce((t, i) => t + i.price * i.quantity, 0); }
  getItemCount() { return this.cartItems.value.reduce((t, i) => t + i.quantity, 0); }

  /** One order per shop. Items leave the cart only when their order succeeds. */
  async createOrders() {
    const shopIds = [...new Set(this.cartItems.value.map((i) => i.shopId))];
    for (const shopId of shopIds) {
      const items = this.cartItems.value.filter((i) => i.shopId === shopId);
      const key = this.keys.get(shopId) ?? crypto.randomUUID();
      this.keys.set(shopId, key);
      const order = await firstValueFrom(
        this.http.post<ApiOrder>(
          '/api/orders',
          { shopId, items: items.map((i) => ({ menuItemId: Number(i.id), quantity: i.quantity })) },
          { headers: new HttpHeaders({ 'Idempotency-Key': key }) },
        ),
      );
      this.notifications.addOrderConfirmedNotification(String(order.id), order.shopName);
      const rest = this.cartItems.value.filter((i) => i.shopId !== shopId);
      const pending = new Map(this.keys);
      this.save(rest);
      this.keys = pending;
    }
    this.refresh();
  }

  cancelOrder(id: string) {
    const order = this.orders.value.find((o) => o.id === id);
    this.http.post(`/api/orders/${id}/cancel`, {}).subscribe({
      next: () => {
        if (order) this.notifications.addOrderCancelledNotification(id, order.vendor);
        this.refresh();
      },
      error: () => this.refresh(),
    });
  }
}
