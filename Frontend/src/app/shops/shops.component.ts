import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Shop } from '../core/models';
import { HeaderComponent } from '../header/header.component';
import { AssistantComponent } from './assistant.component';

@Component({
  selector: 'app-shops',
  imports: [CommonModule, HeaderComponent, AssistantComponent],
  templateUrl: './shops.component.html',
  styleUrls: ['./shops.component.scss'],
})
export class ShopsComponent {
  private router = inject(Router);
  shops: Shop[] = [];

  constructor() {
    inject(HttpClient).get<Shop[]>('/api/shops').subscribe((shops) => (this.shops = shops));
  }
  navigateToMenu(shop: Shop) { this.router.navigate(['/menu', shop.id]); }
}
