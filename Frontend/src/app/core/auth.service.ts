import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { tap } from 'rxjs';
import { Session } from './models';

const KEY = 'smartbite.session';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);
  readonly session = signal<Session | null>(JSON.parse(sessionStorage.getItem(KEY) ?? 'null'));

  login(email: string, password: string) {
    return this.http.post<Session>('/api/auth/login', { email, password }).pipe(tap((s) => this.start(s)));
  }

  register(name: string, email: string, password: string) {
    return this.http.post<Session>('/api/auth/register', { name, email, password }).pipe(tap((s) => this.start(s)));
  }

  private start(session: Session) {
    sessionStorage.setItem(KEY, JSON.stringify(session));
    this.session.set(session);
    this.router.navigateByUrl(
      session.user.role === 'ADMIN' ? '/admin'
        : session.user.role === 'VENDOR' ? '/vendor'
        : '/',
    );
  }

  logout() {
    sessionStorage.removeItem(KEY);
    // The next person on this browser must not see the previous cart or notifications.
    localStorage.removeItem('cartItems');
    localStorage.removeItem('notifications');
    localStorage.removeItem('orderStatuses');
    this.session.set(null);
    location.assign('/login');
  }
}
