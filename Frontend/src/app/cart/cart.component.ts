import { CommonModule } from '@angular/common';
import { Component, EventEmitter, OnDestroy, OnInit, Output, inject } from '@angular/core';
import { Subscription } from 'rxjs';
import { CartItem, CartService } from './cart.service';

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
  error = '';

  ngOnInit() {
    this.subscription = this.cartService.cartItems$.subscribe((items) => {
      this.cartItems = items;
      this.itemCount = this.cartService.getItemCount();
      this.totalAmount = this.cartService.getCartTotal();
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

  async placeOrder() {
    this.placing = true;
    this.error = '';
    try {
      await this.cartService.createOrders();
      this.toggleCart();
    } catch (e: any) {
      this.error = e.error?.error ?? 'Order failed. Please try again.';
    } finally {
      this.placing = false;
    }
  }
  private quantity(id: string) { return this.cartItems.find((i) => i.id === id)?.quantity ?? 0; }
}
