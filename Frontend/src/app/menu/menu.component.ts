import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { CartItem, CartService } from '../cart/cart.service';
import { MenuItem, Shop } from '../core/models';
import { HeaderComponent } from '../header/header.component';

type ShopMenu = Shop & { items: MenuItem[] };

@Component({
  selector: 'app-menu',
  imports: [CommonModule, FormsModule, HeaderComponent],
  templateUrl: './menu.component.html',
})
export class MenuComponent implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private route = inject(ActivatedRoute);
  private cartService = inject(CartService);
  private subscriptions = new Subscription();
  shopDetails: ShopMenu | null = null;
  cartItems: CartItem[] = [];
  searchTerm = '';
  activeFilter: 'all' | 'veg' | 'non-veg' | 'bestseller' = 'all';

  ngOnInit() {
    this.subscriptions.add(this.cartService.cartItems$.subscribe((items) => (this.cartItems = items)));
    this.subscriptions.add(this.route.params.subscribe((p) => {
      this.http.get<ShopMenu>(`/api/shops/${+p['shopId']}`).subscribe((s) => (this.shopDetails = s));
    }));
  }
  ngOnDestroy() { this.subscriptions.unsubscribe(); }

  addToCart(item: MenuItem) {
    if (!item.isAvailable || item.stock < 1) return;
    const shop = this.shopDetails!;
    this.cartService.addToCart({ id: String(item.id), name: item.name, price: item.pricePaise / 100,
      image: item.imageUrl ?? '', isVeg: item.isVeg, vendor: shop.name, shopId: shop.id });
  }
  getItemQuantity(id: number) { return this.cartItems.find((i) => i.id === String(id))?.quantity ?? 0; }
  isItemInCart(id: number) { return this.getItemQuantity(id) > 0; }
  incrementQuantity(id: number) {
    const stock = this.shopDetails?.items.find((i) => i.id === id)?.stock ?? 0;
    this.cartService.updateQuantity(String(id), Math.min(stock, this.getItemQuantity(id) + 1));
  }
  decrementQuantity(id: number) { this.cartService.updateQuantity(String(id), this.getItemQuantity(id) - 1); }
  setFilter(filter: MenuComponent['activeFilter']) { this.activeFilter = filter; }
  generateStars(rating: number) { return Array.from({ length: Math.floor(rating) }, (_, i) => i); }

  getFilteredItems() {
    const term = this.searchTerm.trim().toLowerCase();
    return (this.shopDetails?.items ?? []).filter((i) =>
      (!term || `${i.name} ${i.description}`.toLowerCase().includes(term)) &&
      i.isAvailable && (this.activeFilter === 'all' || (this.activeFilter === 'veg' && i.isVeg) ||
        (this.activeFilter === 'non-veg' && !i.isVeg) || (this.activeFilter === 'bestseller' && i.rating >= 4.2)));
  }
}
