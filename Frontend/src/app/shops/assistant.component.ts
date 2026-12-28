import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

interface Suggestion {
  answer: string;
  items: { id: number; shopId: number; shopName: string; name: string; pricePaise: number }[];
}

@Component({
  selector: 'app-assistant',
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <form (ngSubmit)="ask()" class="flex flex-col sm:flex-row gap-3 bg-white rounded-2xl shadow-lg border border-gray-200 p-4">
      <input name="q" [(ngModel)]="question" maxlength="200" placeholder="Ask: something light and veg under 80"
             class="flex-1 px-4 py-3 bg-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-green-500" />
      <button type="submit" [disabled]="busy || question.length < 3"
              class="px-6 py-3 rounded-xl font-semibold text-white bg-green-700 disabled:opacity-50">
        {{ busy ? 'Thinking…' : 'Suggest' }}
      </button>
    </form>
    <p *ngIf="error" class="text-red-600 mt-2">{{ error }}</p>
    <div *ngIf="suggestion" class="mt-3">
      <p class="text-gray-700 mb-2">{{ suggestion.answer }}</p>
      <div class="flex flex-wrap gap-3">
        <a *ngFor="let item of suggestion.items" [routerLink]="['/menu', item.shopId]"
           class="bg-white border border-gray-200 rounded-xl shadow px-4 py-3 hover:shadow-lg">
          <span class="font-semibold text-gray-800">{{ item.name }} · ₹{{ item.pricePaise / 100 }}</span>
          <span class="block text-sm text-gray-500">{{ item.shopName }}</span>
        </a>
      </div>
    </div>
  `,
})
export class AssistantComponent {
  private http = inject(HttpClient);
  question = '';
  suggestion: Suggestion | null = null;
  busy = false;
  error = '';

  ask() {
    this.busy = true;
    this.error = '';
    this.suggestion = null;
    this.http.post<Suggestion>('/api/assistant', { question: this.question }).subscribe({
      next: (s) => { this.suggestion = s; this.busy = false; },
      error: (e) => { this.error = e.error?.error ?? 'Could not get a suggestion'; this.busy = false; },
    });
  }
}
