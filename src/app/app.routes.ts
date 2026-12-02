import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./features/queue/queue-page').then((m) => m.QueuePage) },
  {
    path: 'reader/:linkKey',
    loadComponent: () => import('./features/reader/reader-page').then((m) => m.ReaderPage),
  },
  {
    path: 'reader/:linkKey/qr',
    loadComponent: () =>
      import('./features/reader/table-display').then((m) => m.TableDisplay),
  },
  { path: '**', redirectTo: '' },
];
