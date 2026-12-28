import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../core/auth.service';

@Component({
  imports: [CommonModule, FormsModule],
  template: `
    <div class="min-h-screen flex items-center justify-center p-4">
      <div class="w-full max-w-md bg-white rounded-3xl shadow-2xl border border-gray-200 p-8">
        <img src="assets/Logo1.png" alt="SmartBite" class="h-24 mx-auto rounded-2xl mb-6" />
        <form (ngSubmit)="submit()" class="flex flex-col gap-3">
          <input *ngIf="signUp" name="name" [(ngModel)]="name" placeholder="Your name" required class="px-4 py-3 bg-gray-100 rounded-lg" />
          <input type="email" name="email" [(ngModel)]="email" placeholder="Email" required class="px-4 py-3 bg-gray-100 rounded-lg" />
          <input type="password" name="password" [(ngModel)]="password" placeholder="Password (8+ characters)" required class="px-4 py-3 bg-gray-100 rounded-lg" />
          <button type="submit" class="py-3 rounded-xl font-semibold text-white bg-green-700">{{ signUp ? 'Create account' : 'Sign in' }}</button>
        </form>
        <p class="text-red-600 text-sm mt-2">{{ error() }}</p>
        <button (click)="signUp = !signUp" class="text-sm text-green-700 mt-2">
          {{ signUp ? 'I already have an account' : 'Create an employee account' }}
        </button>
        <div class="mt-6 border-t pt-4">
          <p class="text-sm text-gray-500 mb-2">Try the demo (shared accounts, made-up data)</p>
          <div class="grid grid-cols-3 gap-2">
            <button (click)="demo('employee')" class="flex-1 py-2 rounded-lg border border-gray-300 text-sm">Employee</button>
            <button (click)="demo('south')" class="flex-1 py-2 rounded-lg border border-gray-300 text-sm">Vendor</button>
            <button (click)="demo('admin')" class="flex-1 py-2 rounded-lg border border-gray-300 text-sm">Admin</button>
          </div>
        </div>
      </div>
    </div>
  `,
})
export class LoginPage {
  private auth = inject(AuthService);
  signUp = false;
  name = '';
  email = '';
  password = '';
  error = signal('');

  demo(who: string) {
    this.signUp = false;
    this.email = `${who}@demo.test`;
    this.password = 'demo1234';
    this.submit();
  }

  submit() {
    const request = this.signUp
      ? this.auth.register(this.name, this.email, this.password)
      : this.auth.login(this.email, this.password);
    request.subscribe({ error: (e) => this.error.set(e.error?.error ?? 'Could not sign in') });
  }
}
