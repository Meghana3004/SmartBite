import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { Subscription } from 'rxjs';
import { Notification, NotificationService } from './notification/notification.service';
import { PopupNotificationComponent } from './notification/popup-notification.component';

@Component({
  selector: 'app-root',
  imports: [CommonModule, RouterOutlet, PopupNotificationComponent],
  template: `
    <router-outlet />
    <app-popup-notification *ngIf="popup" [show]="true" [type]="popup.type" [icon]="popup.icon" [title]="title"
      [message]="popup.message" (closed)="popup = null"></app-popup-notification>
  `,
})
export class App implements OnInit, OnDestroy {
  private notifications = inject(NotificationService);
  private subscription?: Subscription;
  private lastId: string | null = null;
  private first = true;
  popup: Notification | null = null;
  title = '';

  ngOnInit() {
    this.subscription = this.notifications.notifications$.subscribe((list) => {
      const latest = list[0];
      // Pop up only for notifications that arrive after the page has loaded.
      if (!this.first && latest?.orderId && latest.id !== this.lastId) {
        this.popup = latest;
        this.title = latest.message.includes('ready') ? 'Order Ready!'
          : latest.message.includes('confirmed') ? 'Order Confirmed!' : 'Notification';
      }
      this.first = false;
      this.lastId = latest?.id ?? null;
    });
  }
  ngOnDestroy() { this.subscription?.unsubscribe(); }
}
