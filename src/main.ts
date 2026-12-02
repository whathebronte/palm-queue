import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

bootstrapApplication(App, appConfig).catch((err) => {
  console.error(err);
  // Never leave a blank page: say what happened in plain words.
  const root = document.querySelector('app-root');
  if (root) {
    root.innerHTML =
      '<p style="font-family: system-ui, sans-serif; text-align: center; padding: 48px 16px">' +
      'Sorry, the queue could not start. Please reload the page.</p>';
  }
});
