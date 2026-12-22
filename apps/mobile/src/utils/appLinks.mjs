/** Parse the small set of deep links that should change customer-app screens. */
export function readAppLink(url) {
  const value = String(url || '');
  const trip = /^https:\/\/go\.pickandsync\.com\/a\/t\/([A-Za-z0-9-]{1,64})\/?(?:\?([^#]*))?/i.exec(value);
  if (trip) {
    const invite = /(?:^|&)invite=([^&#]*)/.exec(trip[2] || '');
    try {
      return { screen: 'trips', tripId: decodeURIComponent(trip[1]), inviteCode: invite ? decodeURIComponent(invite[1]) : null };
    } catch {
      return null;
    }
  }
  const match = /^packandsync:\/\/([a-z]+)\/?(?:\?(.*))?$/i.exec(value);
  if (!match) return null;
  const orderId = /(?:^|&)order_id=([^&#]+)/.exec(match[2] || '');
  try {
    return { screen: match[1].toLowerCase(), orderId: orderId ? decodeURIComponent(orderId[1]) : null };
  } catch {
    return null;
  }
}
