export const hasValidSeededAuth = (response, userId) =>
  response.status === 200 && response.json?.user?.id === userId;

export const writePreservedField = (updateStatus, valueAfter, expectedValue) =>
  updateStatus === 200 && valueAfter === expectedValue;

export const sharePreviewEscapesPayload = (status, html, payload) =>
  status < 400 && !html.includes(payload);

export const walletBalanceUnchanged = (before, after) =>
  before.status === 200 && after.status === 200
  && Number.isFinite(before.balance) && Number.isFinite(after.balance)
  && before.balance === after.balance;
