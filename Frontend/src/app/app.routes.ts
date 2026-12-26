import { Routes } from '@angular/router';
import { roleGuard } from './core/role.guard';

const employee = [roleGuard('EMPLOYEE')];

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login').then((m) => m.LoginPage) },
  { path: 'shops', canActivate: employee, loadComponent: () => import('./pages/shops').then((m) => m.ShopsPage) },
  { path: 'shops/:id', canActivate: employee, loadComponent: () => import('./pages/menu').then((m) => m.MenuPage) },
  { path: 'orders', canActivate: employee, loadComponent: () => import('./pages/my-orders').then((m) => m.MyOrdersPage) },
  { path: 'vendor', canActivate: [roleGuard('VENDOR')], loadComponent: () => import('./pages/vendor').then((m) => m.VendorPage) },
  { path: '**', redirectTo: 'login' },
];
