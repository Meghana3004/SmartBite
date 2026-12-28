import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, ViewChild, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { CartComponent } from '../cart/cart.component';
import { CartService } from '../cart/cart.service';
import { AuthService } from '../core/auth.service';
import { NotificationService } from '../notification/notification.service';

@Component({
  selector: 'app-header',
  imports: [CommonModule, CartComponent],
  templateUrl: './header.component.html',
})
export class HeaderComponent implements OnInit, OnDestroy {
  private router = inject(Router);
  private auth = inject(AuthService);
  private cartService = inject(CartService);
  private notificationService = inject(NotificationService);
  private subscription = new Subscription();
  @ViewChild(CartComponent) cartComponent?: CartComponent;
  unreadNotificationCount = 0;
  itemCount = 0;
  isCartOpen = false;
  isVendor = this.auth.session()?.user.role === 'VENDOR';
  isAdmin = this.auth.session()?.user.role === 'ADMIN';
  userName = this.auth.session()?.user.name;

  ngOnInit() {
    this.subscription.add(this.cartService.cartItems$.subscribe(() => (this.itemCount = this.cartService.getItemCount())));
    this.subscription.add(this.notificationService.unreadCount$.subscribe((n) => (this.unreadNotificationCount = n)));
  }
  ngOnDestroy() { this.subscription.unsubscribe(); }

  navigateToShops() { this.router.navigate(['/shops']); }
  goToNotifications() { this.router.navigate(['/notifications']); }
  navigateToHome() {
    this.router.navigate([this.isAdmin ? '/admin' : this.isVendor ? '/vendor' : '/']);
  }
  logout() { this.auth.logout(); }
  toggleCart() {
    this.isCartOpen = true;
    setTimeout(() => { if (this.cartComponent) this.cartComponent.isCartOpen = true; });
  }
  onCartClosed() { this.isCartOpen = false; }
}
