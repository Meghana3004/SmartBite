import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import Chart from 'chart.js/auto';

interface Insights {
  demand: { date: string; units: number }[];
  byShop: { shop: string; units: number }[];
  prepTime: { shop: string; minutes: number }[];
  occupancy: { hour: number; people: number }[];
  capacity: number;
}

@Component({
  selector: 'app-dashboard',
  imports: [CommonModule],
  templateUrl: './dashboard.component.html',
  styleUrls: ['./dashboard.component.scss'],
})
export class DashboardComponent implements AfterViewInit, OnDestroy {
  private http = inject(HttpClient);
  @ViewChild('demandCanvas') demandCanvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('shopCanvas') shopCanvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('prepCanvas') prepCanvas!: ElementRef<HTMLCanvasElement>;
  private charts: Chart[] = [];
  data: Insights | null = null;
  notes: string[] = [];

  ngAfterViewInit() {
    this.http.get<Insights>('/api/insights').subscribe((d) => this.show(d));
  }
  ngOnDestroy() { this.charts.forEach((c) => c.destroy()); }

  private show(d: Insights) {
    this.data = d;
    const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short' });
    this.chart(this.demandCanvas, 'line', d.demand.map((x) => day(x.date)), d.demand.map((x) => x.units));
    this.chart(this.shopCanvas, 'bar', d.byShop.map((x) => x.shop), d.byShop.map((x) => x.units));
    this.chart(this.prepCanvas, 'bar', d.prepTime.map((x) => x.shop), d.prepTime.map((x) => x.minutes));

    const peak = [...d.demand].sort((a, b) => b.units - a.units)[0];
    const busy = [...d.byShop].sort((a, b) => b.units - a.units)[0];
    const quiet = [...d.occupancy].sort((a, b) => a.people - b.people)[0];
    this.notes = [
      peak ? `Highest forecast demand this week: ${day(peak.date)}` : 'Forecast service is offline',
      ...(busy ? [`${busy.shop} has the most predicted orders tomorrow`] : []),
      ...(quiet ? [`Quietest hour seen today: ${quiet.hour}:00`] : []),
    ];
  }

  private chart(canvas: ElementRef<HTMLCanvasElement>, type: 'line' | 'bar', labels: string[], values: number[]) {
    this.charts.push(new Chart(canvas.nativeElement, {
      type,
      data: { labels, datasets: [{ data: values, borderColor: '#3DCD58', tension: 0.4,
        backgroundColor: type === 'bar' ? '#2E8B3E' : 'rgba(61,205,88,0.1)', fill: type === 'line' }] },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } },
        scales: { y: { beginAtZero: true } } },
    }));
  }

  heat(people: number) {
    const share = people / (this.data?.capacity || 1);
    return share <= 0.3 ? '#95a5a6' : share <= 0.5 ? '#3DCD58' : share <= 0.7 ? '#2E8B3E' : share <= 0.85 ? '#ff9f43' : '#e74c3c';
  }
}
