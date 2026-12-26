import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';

@Component({
  imports: [FormsModule],
  template: `
    <h1>Sign in</h1>
    <form (ngSubmit)="submit()">
      <label>Email <input type="email" name="email" [(ngModel)]="email" required /></label>
      <label>Password <input type="password" name="password" [(ngModel)]="password" required /></label>
      <button type="submit">Sign in</button>
    </form>
    <p class="error">{{ error() }}</p>
  `,
})
export class LoginPage {
  private auth = inject(AuthService);
  email = '';
  password = '';
  error = signal('');

  submit() {
    this.auth.login(this.email, this.password).subscribe({
      error: (e) => this.error.set(e.error?.error ?? 'Could not sign in'),
    });
  }
}
