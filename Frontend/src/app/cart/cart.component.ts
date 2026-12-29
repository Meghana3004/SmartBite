import { CommonModule } from '@angular/common';
import { Component, EventEmitter, OnDestroy, OnInit, Output, inject } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Subscription } from 'rxjs';
import { CartItem, CartService, Checkout, CheckoutPaymentResponse, PaymentMethod } from './cart.service';

interface RazorpayFailure {
  error?: { description?: string };
}

interface RazorpayCheckoutOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  handler: (response: CheckoutPaymentResponse) => void;
  modal: { ondismiss: () => void };
}

interface RazorpayCheckout {
  open(): void;
  on(event: 'payment.failed', handler: (response: RazorpayFailure) => void): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayCheckoutOptions) => RazorpayCheckout;
  }
}

@Component({
  selector: 'app-cart',
  imports: [CommonModule],
  templateUrl: './cart.component.html',
})
export class CartComponent implements OnInit, OnDestroy {
  @Output() cartClosed = new EventEmitter<void>();
  private cartService = inject(CartService);
  private subscription?: Subscription;
  isCartOpen = false;
  cartItems: CartItem[] = [];
  itemCount = 0;
  totalAmount = 0;
  placing = false;
  checkoutEnabled: boolean | null = null;
  paymentMethod: PaymentMethod = 'AT_PICKUP';
  private paymentChoiceChanged = false;
  checkoutConfigError = '';
  error = '';

  ngOnInit() {
    this.subscription = this.cartService.cartItems$.subscribe((items) => {
      this.cartItems = items;
      this.itemCount = this.cartService.getItemCount();
      this.totalAmount = this.cartService.getCartTotal();
    });
    this.cartService.getCheckoutConfig().subscribe({
      next: ({ enabled }) => {
        this.checkoutEnabled = enabled;
        if (enabled && !this.paymentChoiceChanged) this.paymentMethod = 'ONLINE';
      },
      error: () => {
        this.checkoutConfigError = 'Payment setup status could not be checked. Refresh the page or contact the app administrator.';
      },
    });
  }
  ngOnDestroy() { this.subscription?.unsubscribe(); }

  toggleCart() {
    this.isCartOpen = !this.isCartOpen;
    if (!this.isCartOpen) this.cartClosed.emit();
  }
  incrementQuantity(id: string) { this.cartService.updateQuantity(id, this.quantity(id) + 1); }
  decrementQuantity(id: string) { this.cartService.updateQuantity(id, this.quantity(id) - 1); }
  removeItem(id: string) { this.cartService.removeFromCart(id); }
  clearCart() { this.cartService.clearCart(); }
  choosePaymentMethod(method: PaymentMethod) {
    this.paymentChoiceChanged = true;
    this.paymentMethod = method;
  }

  async placeOrder() {
    if (this.paymentMethod === 'ONLINE' && this.checkoutEnabled !== true) {
      this.error = 'Pay now is unavailable until the app administrator adds Razorpay Test Mode credentials and restarts the backend. Choose Pay at pickup to place the order now.';
      return;
    }
    this.placing = true;
    this.error = '';
    try {
      const shopIds = [...new Set(this.cartItems.map((item) => item.shopId))];
      for (const shopId of shopIds) {
        const checkout = await this.cartService.beginCheckout(shopId, this.paymentMethod);
        if (checkout.status !== 'PENDING') {
          this.cartService.completeOrder(checkout.order);
          continue;
        }
        const payment = await this.openCheckout(checkout);
        const result = await this.cartService.verifyCheckout(checkout.orderId, payment);
        this.cartService.completeOrder(result.order);
      }
      this.toggleCart();
    } catch (error) {
      this.error = this.getErrorMessage(error);
    } finally {
      this.placing = false;
    }
  }

  private async openCheckout(checkout: Checkout): Promise<CheckoutPaymentResponse> {
    const Razorpay = await this.loadRazorpay();
    return new Promise((resolve, reject) => {
      let settled = false;
      const succeed = (response: CheckoutPaymentResponse) => {
        if (settled) return;
        settled = true;
        resolve(response);
      };
      const fail = (message: string) => {
        if (settled) return;
        settled = true;
        reject(new Error(message));
      };
      const instance = new Razorpay({
        key: checkout.keyId,
        amount: checkout.amountPaise,
        currency: checkout.currency,
        name: 'SmartBite',
        description: 'Cafeteria order',
        order_id: checkout.razorpayOrderId,
        handler: succeed,
        modal: { ondismiss: () => fail('Payment was cancelled. Your cart is unchanged.') },
      });
      instance.on('payment.failed', (response) =>
        fail(response.error?.description ?? 'Payment failed. Your cart is unchanged.'),
      );
      instance.open();
    });
  }

  private loadRazorpay(): Promise<NonNullable<Window['Razorpay']>> {
    if (window.Razorpay) return Promise.resolve(window.Razorpay);
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => {
        if (window.Razorpay) resolve(window.Razorpay);
        else reject(new Error('Payment checkout could not be loaded. Please try again.'));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('Payment checkout could not be loaded. Check your connection and retry.'));
      };
      document.head.appendChild(script);
    });
  }

  private getErrorMessage(error: unknown) {
    if (error instanceof HttpErrorResponse) {
      return error.error?.error ?? 'Payment could not be confirmed. Your cart is unchanged; check order status before retrying.';
    }
    return error instanceof Error ? error.message : 'Payment failed. Your cart is unchanged.';
  }

  private quantity(id: string) { return this.cartItems.find((i) => i.id === id)?.quantity ?? 0; }
}
