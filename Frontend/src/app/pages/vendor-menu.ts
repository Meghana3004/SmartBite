import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

interface VendorMenuItem {
  id: number;
  shopId: number;
  shopName: string;
  name: string;
  description: string;
  pricePaise: number;
  isVeg: boolean;
  stock: number;
  isAvailable: boolean;
  customisable: boolean;
}

interface VendorMenuResponse {
  shops: { id: number; name: string }[];
  items: VendorMenuItem[];
}

@Component({
  selector: 'app-vendor-menu',
  imports: [CommonModule, FormsModule],
  template: `
    <section class="panel">
      <h2>Manage your menu</h2>
      <p class="hint">Changes apply only to shops assigned to your vendor account.</p>
      <p *ngIf="error" class="error">{{ error }}</p>
      <form class="create-form" (ngSubmit)="createItem()">
        <label>Shop
          <select [(ngModel)]="newItem.shopId" name="shopId" required>
            <option [ngValue]="0" disabled>Select your shop</option>
            @for (shop of shops; track shop.id) { <option [ngValue]="shop.id">{{ shop.name }}</option> }
          </select>
        </label>
        <label>Item name<input [(ngModel)]="newItem.name" name="name" maxlength="100" required /></label>
        <label>Description<input [(ngModel)]="newItem.description" name="description" maxlength="500" /></label>
        <label>Price (₹)<input type="number" min="0.01" step="0.01" [(ngModel)]="newItem.priceRupees" name="price" required /></label>
        <label>Opening stock<input type="number" min="0" step="1" [(ngModel)]="newItem.stock" name="stock" required /></label>
        <label class="check"><input type="checkbox" [(ngModel)]="newItem.isVeg" name="isVeg" /> Vegetarian</label>
        <label class="check"><input type="checkbox" [(ngModel)]="newItem.customisable" name="customisable" /> Customisable</label>
        <button type="submit" [disabled]="!shops.length">Add item</button>
      </form>

      <div class="table-wrap">
        <table>
          <thead><tr><th>Shop</th><th>Item</th><th>Description</th><th>Price ₹</th><th>Stock</th><th>Type</th><th>Custom</th><th>Availability</th><th></th></tr></thead>
          <tbody>
            @for (item of items; track item.id) {
              <tr>
                <td>{{ item.shopName }}</td>
                <td><input [(ngModel)]="item.name" [name]="'name'+item.id" maxlength="100" /></td>
                <td><input [(ngModel)]="item.description" [name]="'description'+item.id" maxlength="500" /></td>
                <td><input type="number" min="0.01" step="0.01" [ngModel]="item.pricePaise / 100" (ngModelChange)="item.pricePaise=toPaise($event)" [name]="'price'+item.id" /></td>
                <td><input type="number" min="0" step="1" [(ngModel)]="item.stock" [name]="'stock'+item.id" /></td>
                <td><select [(ngModel)]="item.isVeg" [name]="'veg'+item.id"><option [ngValue]="true">Veg</option><option [ngValue]="false">Non-veg</option></select></td>
                <td><input type="checkbox" [(ngModel)]="item.customisable" [name]="'customisable'+item.id" /></td>
                <td><select [(ngModel)]="item.isAvailable" [name]="'available'+item.id"><option [ngValue]="true">Available</option><option [ngValue]="false">Paused</option></select></td>
                <td><button type="button" class="save" (click)="saveItem(item)">Save</button></td>
              </tr>
            } @empty {
              <tr><td colspan="9">No menu items yet.</td></tr>
            }
          </tbody>
        </table>
      </div>
    </section>
  `,
  styles: `
    .panel { background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:16px;margin:18px 0;box-shadow:0 4px 12px rgba(0,0,0,.05); }
    h2 { font-size:1.35rem;font-weight:700;margin-bottom:4px; }.hint { color:#64748b;font-size:.875rem;margin-bottom:12px; }
    .create-form { display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;align-items:end;margin:14px 0 20px; }
    label { display:block;font-size:.8rem;font-weight:600;color:#334155; } input,select { width:100%;margin-top:4px;border:1px solid #cbd5e1;border-radius:8px;padding:8px;background:#fff; }
    .check { display:flex;gap:8px;align-items:center;padding:8px 0; }.check input { width:auto;margin:0; }
    .create-form button,.save { background:#15803d;color:#fff;border-radius:8px;padding:9px 12px;font-weight:600; }
    button:disabled { opacity:.5; }    .table-wrap { overflow-x:auto; } table { width:100%;border-collapse:collapse;min-width:1050px; }
    th,td { text-align:left;padding:9px;border-bottom:1px solid #e5e7eb;vertical-align:middle; } th { font-size:.72rem;color:#64748b;text-transform:uppercase; }
    td input,td select { margin:0;min-width:90px; }.error { color:#b91c1c;margin:8px 0; }
  `,
})
export class VendorMenu {
  private http = inject(HttpClient);
  items: VendorMenuItem[] = [];
  shops: { id: number; name: string }[] = [];
  error = '';
  newItem = { shopId: 0, name: '', description: '', priceRupees: 0, stock: 0, isVeg: true, customisable: false };

  constructor() {
    this.loadItems();
  }

  toPaise(rupees: number) {
    return Math.round(Number(rupees) * 100);
  }

  createItem() {
    this.error = '';
    this.http.post<VendorMenuItem>('/api/vendor/menu', {
      shopId: this.newItem.shopId,
      name: this.newItem.name,
      description: this.newItem.description,
      pricePaise: this.toPaise(this.newItem.priceRupees),
      stock: Number(this.newItem.stock),
      isVeg: this.newItem.isVeg,
      customisable: this.newItem.customisable,
    }).subscribe({
      next: (created) => {
        this.newItem = { shopId: created.shopId, name: '', description: '', priceRupees: 0, stock: 0, isVeg: true, customisable: false };
        this.loadItems();
      },
      error: (e) => this.error = e.error?.error ?? 'Could not add menu item',
    });
  }

  saveItem(item: VendorMenuItem) {
    this.error = '';
    this.http.patch(`/api/vendor/menu/${item.id}`, {
      name: item.name,
      description: item.description,
      pricePaise: item.pricePaise,
      stock: Number(item.stock),
      isVeg: item.isVeg,
      isAvailable: item.isAvailable,
      customisable: item.customisable,
    }).subscribe({
      next: () => this.loadItems(),
      error: (e) => this.error = e.error?.error ?? 'Could not update menu item',
    });
  }

  private loadItems() {
    this.http.get<VendorMenuResponse>('/api/vendor/menu').subscribe({
      next: (result) => {
        this.items = result.items;
        this.shops = result.shops;
        if (!this.newItem.shopId && this.shops.length) this.newItem.shopId = this.shops[0].id;
      },
      error: (e) => this.error = e.error?.error ?? 'Could not load menu',
    });
  }
}
