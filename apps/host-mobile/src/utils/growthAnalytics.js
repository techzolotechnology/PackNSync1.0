import { api } from '../api';

// Only approved aggregate dimensions are sent; never include booking or party details.
export function trackHostAppEvent(event) {
  void api.post('/website-growth', { event, source: 'App', landing: 'Host app' }).catch(() => {});
}
