import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { CartService, Order } from '../cart/cart.service';
import { DashboardComponent } from '../dashboard/dashboard.component';
import { HeaderComponent } from '../header/header.component';
import { SeatMapComponent } from './seat-map.component';

@Component({
  selector: 'app-homepage',
  imports: [CommonModule, HeaderComponent, DashboardComponent, SeatMapComponent],
  templateUrl: './home-page.component.html',
  styleUrls: ['./home-page.component.scss'],
})
export class HomepageComponent implements OnInit, OnDestroy {
  private router = inject(Router);
  private cartService = inject(CartService);
  private subscription?: Subscription;
  currentOrders: Order[] = [];

  ngOnInit() {
    this.subscription = this.cartService.currentOrders$.subscribe((orders) => (this.currentOrders = orders));
  }
  ngOnDestroy() { this.subscription?.unsubscribe(); }
  navigateToOrders() { this.router.navigate(['/shops']); }
  cancelOrder(id: string) { this.cartService.cancelOrder(id); }
  getOrderedItemsSummary(items: Order['items']) { return items.map((i) => `${i.name} x${i.quantity}`).join(' + '); }
}
