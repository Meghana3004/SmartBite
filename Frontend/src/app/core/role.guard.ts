import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { Role } from './models';

// Improves navigation only. The API enforces roles.
export const roleGuard = (role: Role): CanActivateFn => () =>
  inject(AuthService).session()?.user.role === role || inject(Router).createUrlTree(['/login']);
