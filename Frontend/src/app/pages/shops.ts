import { CurrencyPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Shop } from '../core/models';
import { poll } from '../core/poll';

interface Occupancy { live: boolean; people?: number; capacity: number }
interface Suggestion {
  answer: string;
  items: { id: number; shopId: number; shopName: string; name: string; pricePaise: number }[];
}

@Component({
  imports: [RouterLink, FormsModule, CurrencyPipe],
  template: `
    @if (occupancy(); as o) {
      <p>{{ o.live ? 'Cafeteria now: ' + o.people + ' of ' + o.capacity + ' seats' : 'Occupancy not available' }}</p>
    }
    <form class="card" (ngSubmit)="ask()">
      <label>What do you feel like eating?
        <input name="q" [(ngModel)]="question" placeholder="something light and veg under 80" maxlength="200" />
      </label>
      <button type="submit" [disabled]="busy() || question.length < 3">{{ busy() ? 'Thinking…' : 'Suggest' }}</button>
    </form>
    @if (suggestion(); as s) {
      <p>{{ s.answer }}</p>
      @for (item of s.items; track item.id) {
        <a class="card" [routerLink]="['/shops', item.shopId]">
          <strong>{{ item.name }} · {{ item.pricePaise / 100 | currency: 'INR' }}</strong><span>{{ item.shopName }}</span>
        </a>
      }
    }
    <p class="error">{{ error() }}</p>

    <h1>Counters</h1>
    @for (shop of shops(); track shop.id) {
      <a class="card" [routerLink]="['/shops', shop.id]">
        <strong>{{ shop.name }}</strong><span>{{ shop.description }}</span>
      </a>
    }
  `,
})
export class ShopsPage {
  private http = inject(HttpClient);
  shops = toSignal(this.http.get<Shop[]>('/api/shops'), { initialValue: [] });
  occupancy = signal<Occupancy | null>(null);
  suggestion = signal<Suggestion | null>(null);
  busy = signal(false);
  error = signal('');
  question = '';

  constructor() {
    poll<Occupancy>('/api/occupancy', (o) => this.occupancy.set(o));
  }

  ask() {
    this.busy.set(true);
    this.error.set('');
    this.suggestion.set(null);
    this.http.post<Suggestion>('/api/assistant', { question: this.question }).subscribe({
      next: (s) => { this.suggestion.set(s); this.busy.set(false); },
      error: (e) => { this.error.set(e.error?.error ?? 'Could not get a suggestion'); this.busy.set(false); },
    });
  }
}
