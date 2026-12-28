import { Routes } from '@angular/router';
import { roleGuard } from './core/role.guard';

const employee = [roleGuard('EMPLOYEE')];

export const routes: Routes = [
  { path: '', canActivate: employee, loadComponent: () => import('./home/home-page.component').then((m) => m.HomepageComponent) },
  { path: 'login', loadComponent: () => import('./pages/login').then((m) => m.LoginPage) },
  { path: 'shops', canActivate: employee, loadComponent: () => import('./shops/shops.component').then((m) => m.ShopsComponent) },
  { path: 'menu/:shopId', canActivate: employee, loadComponent: () => import('./menu/menu.component').then((m) => m.MenuComponent) },
  { path: 'notifications', canActivate: employee, loadComponent: () => import('./notification/notification.component').then((m) => m.NotificationComponent) },
  { path: 'vendor', canActivate: [roleGuard('VENDOR')], loadComponent: () => import('./pages/vendor').then((m) => m.VendorPage) },
  { path: 'admin', canActivate: [roleGuard('ADMIN')], loadComponent: () => import('./pages/admin').then((m) => m.AdminPage) },
  { path: '**', redirectTo: 'login' },
];
