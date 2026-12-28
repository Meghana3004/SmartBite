import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

interface Forecast { date: string; items: { name: string; stock: number; predicted: number | null; shortfall: number }[] }

@Component({
  selector: 'app-vendor-insights',
  imports: [FormsModule],
  template: `
    <h1>Tomorrow's demand</h1>
    @if (forecast(); as f) {
      <div class="card">
        <small>{{ f.date }} · model trained on synthetic data</small>
        <table>
          <tr><th>Item</th><th>Predicted</th><th>Stock</th><th>Short by</th></tr>
          @for (i of f.items; track i.name) {
            <tr><td>{{ i.name }}</td><td>{{ i.predicted ?? '–' }}</td><td>{{ i.stock }}</td><td>{{ i.shortfall }}</td></tr>
          }
        </table>
      </div>
    } @else { <p>Forecast not available.</p> }

    <form class="card" (ngSubmit)="ask()">
      <label>Ask the copilot
        <input name="q" [(ngModel)]="question" placeholder="What should I prepare for tomorrow?" maxlength="300" />
      </label>
      <button type="submit" [disabled]="busy() || question.length < 3">{{ busy() ? 'Thinking…' : 'Ask' }}</button>
    </form>
    <p class="answer">{{ answer() }}</p>
  `,
  styles: `
    h1 { font-size: 1.5rem; font-weight: 700; margin: 24px 0 12px; }
    .card { display: flex; flex-direction: column; gap: 8px; background: #fff; border: 1px solid #e5e7eb; border-radius: 16px; padding: 16px; margin-bottom: 12px; }
    input { display: block; width: 100%; border: 1px solid #d1d5db; border-radius: 8px; padding: 8px; }
    button { background: #15803d; color: #fff; border-radius: 10px; padding: 8px 14px; }
    table { width: 100%; text-align: left; } .answer { white-space: pre-wrap; }
  `,
})
export class VendorInsights {
  private http = inject(HttpClient);
  forecast = signal<Forecast | null>(null);
  answer = signal('');
  busy = signal(false);
  question = '';

  constructor() {
    this.http.get<Forecast>('/api/vendor/forecast').subscribe({ next: (f) => this.forecast.set(f), error: () => {} });
  }

  ask() {
    this.busy.set(true);
    this.answer.set('');
    this.http.post<{ answer: string }>('/api/vendor/copilot', { question: this.question }).subscribe({
      next: (r) => { this.answer.set(r.answer); this.busy.set(false); },
      error: (e) => { this.answer.set(e.error?.error ?? 'The copilot is unavailable'); this.busy.set(false); },
    });
  }
}
