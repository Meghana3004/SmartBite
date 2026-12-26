import { HttpClient } from '@angular/common/http';
import { inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, merge, Subject, switchMap, timer } from 'rxjs';

/** Loads a URL now, every 5 seconds, and on demand. Stops when the component is destroyed. */
export function poll<T>(url: string, next: (value: T) => void) {
  const http = inject(HttpClient);
  const refresh$ = new Subject<void>();
  merge(timer(0, 5000), refresh$)
    .pipe(switchMap(() => http.get<T>(url).pipe(catchError(() => EMPTY))), takeUntilDestroyed())
    .subscribe(next);
  return () => refresh$.next();
}
