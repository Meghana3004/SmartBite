import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HeaderComponent } from '../header/header.component';

interface AdminUser {
  id: number;
  email: string;
  name: string;
  role: 'EMPLOYEE' | 'VENDOR' | 'ADMIN';
}

interface AdminShop {
  id: number;
  name: string;
  description: string;
  address: string;
  rating: number;
  ownerId: number;
  ownerName: string;
  menuItemCount: number;
  openOrderCount: number;
}

interface AdminMenuItem {
  id: number;
  shopId: number;
  shopName: string;
  name: string;
  description: string;
  pricePaise: number;
  isVeg: boolean;
  stock: number;
  rating: number;
  reviewCount: number;
  customisable: boolean;
}

interface AdminOrder {
  id: number;
  status: 'PLACED' | 'PREPARING' | 'READY' | 'PICKED_UP' | 'CANCELLED';
  totalPaise: number;
  pickupCode: string;
  createdAt: string;
  readyAt: string | null;
  shopId: number;
  shopName: string;
  userId: number;
  userName: string;
  userEmail: string;
  items: { name: string; quantity: number; pricePaise: number }[];
}

interface Summary {
  usersByRole: { role: string; count: number }[];
  shops: number;
  menuItems: number;
  openOrders: number;
  today: { orders: number; revenue_paise: number };
  lowStockItems: number;
  latestOccupancy: { people: number; recorded_at: string } | null;
  averagePrepMinutes: number | null;
}

@Component({
  imports: [CommonModule, FormsModule, HeaderComponent],
  template: `
    <div class="min-h-screen bg-slate-50 p-4">
      <div class="max-w-6xl mx-auto">
        <app-header></app-header>
        <div class="flex flex-wrap gap-2 mb-5">
          @for (tab of tabs; track tab) {
            <button (click)="active = tab"
              [class.active-tab]="active === tab"
              class="admin-tab px-4 py-2 rounded-lg border border-slate-300 bg-white font-semibold">
              {{ tab }}
            </button>
          }
        </div>

        <p *ngIf="error" class="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-red-700">{{ error }}</p>

        @if (active === 'Overview') {
          <section>
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
              <div class="card"><span>Open orders</span><strong>{{ summary?.openOrders ?? 0 }}</strong></div>
              <div class="card"><span>Today revenue</span><strong>₹{{ ((summary?.today?.revenue_paise ?? 0) / 100).toFixed(2) }}</strong></div>
              <div class="card"><span>Low-stock items</span><strong>{{ summary?.lowStockItems ?? 0 }}</strong></div>
              <div class="card"><span>Avg. prep time</span><strong>{{ summary?.averagePrepMinutes ?? '—' }}{{ summary?.averagePrepMinutes != null ? ' min' : '' }}</strong></div>
              <div class="card"><span>Shops</span><strong>{{ summary?.shops ?? 0 }}</strong></div>
              <div class="card"><span>Menu items</span><strong>{{ summary?.menuItems ?? 0 }}</strong></div>
              <div class="card"><span>Today's orders</span><strong>{{ summary?.today?.orders ?? 0 }}</strong></div>
              <div class="card"><span>Occupancy</span><strong>{{ summary?.latestOccupancy?.people ?? '—' }}</strong></div>
            </div>
            <div class="panel">
              <h2>Accounts</h2>
              <div class="grid sm:grid-cols-3 gap-3 mt-3">
                @for (role of summary?.usersByRole ?? []; track role.role) {
                  <div class="border rounded-xl p-4 bg-slate-50"><span>{{ role.role }}</span><strong class="block text-2xl mt-1">{{ role.count }}</strong></div>
                }
              </div>
            </div>
          </section>
        }

        @if (active === 'Users') {
          <section class="grid lg:grid-cols-[360px_1fr] gap-5">
            <div class="panel h-fit">
              <h2>Create account</h2>
              <label>Name<input [(ngModel)]="newUser.name" name="newUserName" /></label>
              <label>Email<input type="email" [(ngModel)]="newUser.email" name="newUserEmail" /></label>
              <label>Password<input type="password" [(ngModel)]="newUser.password" name="newUserPassword" /></label>
              <label>Role
                <select [(ngModel)]="newUser.role" name="newUserRole">
                  <option>EMPLOYEE</option><option>VENDOR</option><option>ADMIN</option>
                </select>
              </label>
              <button class="primary" (click)="createUser()">Create account</button>
            </div>
            <div class="panel">
              <h2>Accounts</h2>
              <div class="overflow-x-auto">
                <table>
                  <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Action</th></tr></thead>
                  <tbody>
                    @for (u of users; track u.id) {
                      <tr>
                        <td><input [(ngModel)]="u.name" [name]="'userName'+u.id" /></td>
                        <td>{{ u.email }}</td>
                        <td><select [(ngModel)]="u.role" [name]="'userRole'+u.id"><option>EMPLOYEE</option><option>VENDOR</option><option>ADMIN</option></select></td>
                        <td><button class="small" (click)="saveUser(u)">Save</button></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        }

        @if (active === 'Shops') {
          <section class="grid lg:grid-cols-[360px_1fr] gap-5">
            <div class="panel h-fit">
              <h2>Create shop</h2>
              <label>Name<input [(ngModel)]="newShop.name" name="newShopName" /></label>
              <label>Description<textarea [(ngModel)]="newShop.description" name="newShopDescription"></textarea></label>
              <label>Address<input [(ngModel)]="newShop.address" name="newShopAddress" /></label>
              <label>Vendor
                <select [(ngModel)]="newShop.ownerId" name="newShopOwner">
                  <option [ngValue]="0">Select vendor</option>
                  @for (u of vendors; track u.id) { <option [ngValue]="u.id">{{ u.name }}</option> }
                </select>
              </label>
              <button class="primary" (click)="createShop()">Create shop</button>
            </div>
            <div class="panel">
              <h2>Shops</h2>
              <div class="overflow-x-auto">
                <table>
                  <thead><tr><th>Name</th><th>Address</th><th>Vendor</th><th>Items</th><th>Open</th><th></th></tr></thead>
                  <tbody>
                    @for (s of shops; track s.id) {
                      <tr>
                        <td><input [(ngModel)]="s.name" [name]="'shopName'+s.id" /></td>
                        <td><input [(ngModel)]="s.address" [name]="'shopAddress'+s.id" /></td>
                        <td>
                          <select [(ngModel)]="s.ownerId" [name]="'shopOwner'+s.id">
                            @for (u of vendors; track u.id) { <option [ngValue]="u.id">{{ u.name }}</option> }
                          </select>
                        </td>
                        <td>{{ s.menuItemCount }}</td><td>{{ s.openOrderCount }}</td>
                        <td><button class="small" (click)="saveShop(s)">Save</button></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        }

        @if (active === 'Menu') {
          <section class="grid lg:grid-cols-[360px_1fr] gap-5">
            <div class="panel h-fit">
              <h2>Add menu item</h2>
              <label>Shop
                <select [(ngModel)]="newItem.shopId" name="newItemShop">
                  @for (s of shops; track s.id) { <option [ngValue]="s.id">{{ s.name }}</option> }
                </select>
              </label>
              <label>Name<input [(ngModel)]="newItem.name" name="newItemName" /></label>
              <label>Description<textarea [(ngModel)]="newItem.description" name="newItemDescription"></textarea></label>
              <label>Price (₹)<input type="number" [(ngModel)]="newItemPrice" name="newItemPrice" /></label>
              <label>Stock<input type="number" [(ngModel)]="newItem.stock" name="newItemStock" /></label>
              <label class="check"><input type="checkbox" [(ngModel)]="newItem.isVeg" name="newItemVeg" /> Vegetarian</label>
              <button class="primary" (click)="createItem()">Add item</button>
            </div>
            <div class="panel">
              <h2>Menu inventory</h2>
              <div class="overflow-x-auto">
                <table>
                  <thead><tr><th>Shop</th><th>Item</th><th>Price</th><th>Stock</th><th>Type</th><th></th></tr></thead>
                  <tbody>
                    @for (item of menu; track item.id) {
                      <tr>
                        <td>{{ item.shopName }}</td>
                        <td><input [(ngModel)]="item.name" [name]="'itemName'+item.id" /></td>
                        <td><input type="number" [ngModel]="item.pricePaise / 100" (ngModelChange)="item.pricePaise=$event*100" [name]="'itemPrice'+item.id" /></td>
                        <td><input type="number" [(ngModel)]="item.stock" [name]="'itemStock'+item.id" /></td>
                        <td><select [(ngModel)]="item.isVeg" [name]="'itemVeg'+item.id"><option [ngValue]="true">Veg</option><option [ngValue]="false">Non-veg</option></select></td>
                        <td><button class="small" (click)="saveItem(item)">Save</button></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        }

        @if (active === 'Orders') {
          <section class="panel">
            <h2>All orders</h2>
            <div class="overflow-x-auto">
              <table>
                <thead><tr><th>ID</th><th>Employee</th><th>Shop</th><th>Items</th><th>Total</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  @for (o of orders; track o.id) {
                    <tr>
                      <td>#{{ o.id }}</td>
                      <td>{{ o.userName }}<small>{{ o.userEmail }}</small></td>
                      <td>{{ o.shopName }}</td>
                      <td>@for (item of o.items; track $index) { {{ item.quantity }}× {{ item.name }} } </td>
                      <td>₹{{ (o.totalPaise / 100).toFixed(2) }}</td>
                      <td><select [(ngModel)]="o.status" [name]="'orderStatus'+o.id"><option>PLACED</option><option>PREPARING</option><option>READY</option><option>PICKED_UP</option><option>CANCELLED</option></select></td>
                      <td><button class="small" (click)="saveOrder(o)">Update</button></td>
                    </tr>
                  } @empty { <tr><td colspan="7">No orders.</td></tr> }
                </tbody>
              </table>
            </div>
          </section>
        }
      </div>
    </div>
  `,
  styles: `
    .admin-tab.active-tab { background-color:#0f172a;color:#fff; }
    .card { background:white;border:1px solid #e2e8f0;border-radius:16px;padding:18px;box-shadow:0 4px 12px rgba(15,23,42,.05); }
    .card span { color:#64748b;display:block;font-size:.875rem; }.card strong { display:block;font-size:1.65rem;margin-top:6px;color:#0f172a; }
    .panel { background:white;border:1px solid #e2e8f0;border-radius:16px;padding:18px;box-shadow:0 4px 12px rgba(15,23,42,.05); }
    .panel h2 { font-size:1.15rem;font-weight:700;margin-bottom:12px; }
    label { display:block;margin-bottom:10px;font-size:.875rem;font-weight:600;color:#334155; }
    input,select,textarea { width:100%;border:1px solid #cbd5e1;border-radius:8px;padding:8px;margin-top:4px;background:white; }
    textarea { min-height:70px; }.check { display:flex;align-items:center;gap:8px; }.check input { width:auto;margin:0; }
    table { width:100%;border-collapse:collapse;min-width:700px; } th,td { border-bottom:1px solid #e2e8f0;padding:10px;text-align:left;vertical-align:middle; }
    th { font-size:.75rem;text-transform:uppercase;color:#64748b; } td input,td select { margin:0;min-width:100px; }
    td small { display:block;color:#64748b; }.primary,.small { border-radius:8px;background:#15803d;color:white;padding:8px 12px;font-weight:600; }.small { padding:6px 10px; }
  `,
})
export class AdminPage {
  private http = inject(HttpClient);
  tabs = ['Overview', 'Users', 'Shops', 'Menu', 'Orders'];
  active = 'Overview';
  error = '';
  summary: Summary | null = null;
  users: AdminUser[] = [];
  shops: AdminShop[] = [];
  menu: AdminMenuItem[] = [];
  orders: AdminOrder[] = [];

  newUser = { name: '', email: '', password: '', role: 'EMPLOYEE' as AdminUser['role'] };
  newShop = { name: '', description: '', address: '', ownerId: 0 };
  newItem = { shopId: 0, name: '', description: '', isVeg: true, stock: 0 };
  newItemPrice = 0;

  constructor() {
    this.loadAll();
  }

  get vendors() { return this.users.filter((u) => u.role === 'VENDOR'); }

  private loadAll() {
    this.error = '';
    this.http.get<Summary>('/api/admin/summary').subscribe({ next: (v) => this.summary = v, error: (e) => this.fail(e) });
    this.loadUsers();
    this.loadShops();
    this.loadMenu();
    this.loadOrders();
  }
  private loadUsers() { this.http.get<AdminUser[]>('/api/admin/users').subscribe({ next: (v) => this.users = v, error: (e) => this.fail(e) }); }
  private loadShops() { this.http.get<AdminShop[]>('/api/admin/shops').subscribe({ next: (v) => this.shops = v, error: (e) => this.fail(e) }); }
  private loadMenu() { this.http.get<AdminMenuItem[]>('/api/admin/menu').subscribe({ next: (v) => this.menu = v, error: (e) => this.fail(e) }); }
  private loadOrders() { this.http.get<AdminOrder[]>('/api/admin/orders').subscribe({ next: (v) => this.orders = v, error: (e) => this.fail(e) }); }

  private fail(e: any) { this.error = e.error?.error ?? 'The request failed'; }

  createUser() {
    this.http.post('/api/admin/users', this.newUser).subscribe({
      next: () => { this.newUser = { name: '', email: '', password: '', role: 'EMPLOYEE' }; this.loadUsers(); },
      error: (e) => this.fail(e),
    });
  }
  saveUser(u: AdminUser) {
    this.http.patch(`/api/admin/users/${u.id}`, { name: u.name, role: u.role }).subscribe({ next: this.loadUsers.bind(this), error: (e) => this.fail(e) });
  }
  createShop() {
    this.http.post('/api/admin/shops', { ...this.newShop, rating: 0 }).subscribe({
      next: () => { this.newShop = { name: '', description: '', address: '', ownerId: 0 }; this.loadShops(); this.loadAll(); },
      error: (e) => this.fail(e),
    });
  }
  saveShop(s: AdminShop) {
    this.http.patch(`/api/admin/shops/${s.id}`, { name: s.name, description: s.description, address: s.address, ownerId: s.ownerId }).subscribe({ next: this.loadShops.bind(this), error: (e) => this.fail(e) });
  }
  createItem() {
    this.http.post('/api/admin/menu', {
      ...this.newItem,
      pricePaise: Math.round(this.newItemPrice * 100),
      rating: 0,
      reviewCount: 0,
      customisable: false,
    }).subscribe({
      next: () => { this.newItem = { shopId: this.newItem.shopId, name: '', description: '', isVeg: true, stock: 0 }; this.newItemPrice = 0; this.loadMenu(); this.loadAll(); },
      error: (e) => this.fail(e),
    });
  }
  saveItem(item: AdminMenuItem) {
    this.http.patch(`/api/admin/menu/${item.id}`, {
      name: item.name, pricePaise: item.pricePaise, stock: item.stock,
      isVeg: item.isVeg, rating: item.rating, reviewCount: item.reviewCount,
      customisable: item.customisable,
    }).subscribe({ next: this.loadMenu.bind(this), error: (e) => this.fail(e) });
  }
  saveOrder(order: AdminOrder) {
    this.http.patch(`/api/admin/orders/${order.id}/status`, { status: order.status }).subscribe({ next: this.loadAll.bind(this), error: (e) => this.fail(e) });
  }
}
