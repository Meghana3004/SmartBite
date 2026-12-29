import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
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
  paymentMethod: 'ONLINE' | 'AT_PICKUP' | 'LEGACY';
  paymentStatus: 'UNPAID' | 'PAID';
  vendor: string;
  queuePosition: number;
  estimatedTime: number;
  canCancel: boolean;
  remainingTime: number;
  pickupCode?: string;
}

export interface Checkout {
  status: 'PENDING';
  orderId: number;
  amountPaise: number;
  currency: 'INR';
  keyId: string;
  razorpayOrderId: string;
  expiresAt: string;
}

export interface CompletedCheckout {
  status: 'PAID' | 'PLACED';
  order: { id: number; shopId: number; shopName: string };
}

export type CheckoutResult = Checkout | CompletedCheckout;
export type PaymentMethod = 'ONLINE' | 'AT_PICKUP';

export interface CheckoutPaymentResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export interface CheckoutConfig {
  enabled: boolean;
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
          paymentMethod: o.paymentMethod,
          paymentStatus: o.paymentStatus,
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
  getCheckoutConfig() { return this.http.get<CheckoutConfig>('/api/payments/config'); }

  async beginCheckout(shopId: number, paymentMethod: PaymentMethod): Promise<CheckoutResult> {
    const items = this.cartItems.value.filter((item) => item.shopId === shopId);
    if (!items.length) throw new Error('This shop has no items in the cart.');
    const key = this.keys.get(shopId) ?? crypto.randomUUID();
    this.keys.set(shopId, key);
    try {
      return await firstValueFrom(this.http.post<CheckoutResult>(
        '/api/payments/checkout',
        {
          shopId,
          paymentMethod,
          items: items.map((item) => ({ menuItemId: Number(item.id), quantity: item.quantity })),
        },
        { headers: new HttpHeaders({ 'Idempotency-Key': key }) },
      ));
    } catch (error) {
      if (error instanceof HttpErrorResponse) {
        const message = typeof error.error?.error === 'string' ? error.error.error : '';
        if (error.status >= 500
          || (error.status === 409 && message.toLowerCase().includes('expired'))) {
          this.keys.delete(shopId);
        }
      }
      throw error;
    }
  }

  verifyCheckout(orderId: number, response: CheckoutPaymentResponse) {
    return firstValueFrom(this.http.post<CompletedCheckout>('/api/payments/verify', {
      orderId,
      ...response,
    }));
  }

  completeOrder(order: CompletedCheckout['order']) {
    this.notifications.addOrderConfirmedNotification(String(order.id), order.shopName);
    const remainingKeys = new Map(this.keys);
    remainingKeys.delete(order.shopId);
    this.save(this.cartItems.value.filter((item) => item.shopId !== order.shopId));
    this.keys = remainingKeys;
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
