import { api } from '../api';

// Aggregate-only product events. Never attach a user ID, trip ID, or budget amount.
export function trackAppEvent(event, landing) {
  void api.post('/website-growth', { event, source: 'App', landing }).catch(() => {});
}
