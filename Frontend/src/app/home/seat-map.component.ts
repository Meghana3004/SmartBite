import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { poll } from '../core/poll';

interface Occupancy { live: boolean; people?: number; capacity: number }

/** A generic seating layout. It shows how many seats are taken, not which ones. */
@Component({
  selector: 'app-seat-map',
  imports: [CommonModule],
  template: `
    <section class="w-full bg-white shadow-xl rounded-2xl p-6 sm:p-8 border border-gray-200">
      <div class="flex items-center justify-between mb-4">
        <h3 class="text-2xl font-bold text-gray-800">Occupancy Map</h3>
        <span class="text-sm font-semibold" [class.text-green-600]="occupancy?.live" [class.text-gray-400]="!occupancy?.live">
          {{ occupancy?.live ? 'LIVE · ' + occupancy?.people + ' of ' + occupancy?.capacity + ' seats taken' : 'Camera offline' }}
        </span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-4">
        <div *ngFor="let table of tables; let t = index" class="grid grid-cols-2 gap-2 p-3 rounded-xl bg-gray-50 border border-gray-200">
          <span *ngFor="let seat of table" class="h-6 rounded-md"
                [ngClass]="seat < (occupancy?.people ?? 0) ? 'bg-orange-400' : 'bg-green-200'"></span>
        </div>
      </div>
      <p class="text-xs text-gray-500 mt-3">Orange seats show the count of people, not their positions.</p>
    </section>
  `,
})
export class SeatMapComponent {
  occupancy: Occupancy | null = null;
  tables: number[][] = [];

  constructor() {
    poll<Occupancy>('/api/occupancy', (o) => {
      this.occupancy = o;
      const seats = Array.from({ length: o.capacity }, (_, i) => i);
      this.tables = Array.from({ length: Math.ceil(o.capacity / 4) }, (_, i) => seats.slice(i * 4, i * 4 + 4));
    });
  }
}
