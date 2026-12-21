function decodeQueryValue(value) {
  try { return decodeURIComponent(value); } catch { return null; }
}

export function readAppLink(url) {
  const trip = /^https:\/\/go\.pickandsync\.com\/(?:a\/)?t\/([A-Za-z0-9-]{1,64})\/?(?:\?(.*))?$/i.exec(String(url || ''));
  if (trip) {
    const invite = /(?:^|&)invite=([^&#]+)/.exec(trip[2] || '');
    return { screen: 'Trips', tripId: trip[1], inviteCode: invite ? decodeQueryValue(invite[1]) : null };
  }
  const match = /^packandsync:\/\/([a-z]+)\/?(?:\?(.*))?$/i.exec(String(url || ''));
  if (!match || match[1].toLowerCase() !== 'wallet') return null;
  const orderId = /(?:^|&)order_id=([^&#]+)/.exec(match[2] || '');
  return { screen: 'Wallet', orderId: orderId ? decodeQueryValue(orderId[1]) : null };
}

export function shouldSuppressLaunchOffers(initialUrlResolved, pendingLink) {
  return !initialUrlResolved || Boolean(pendingLink);
}
