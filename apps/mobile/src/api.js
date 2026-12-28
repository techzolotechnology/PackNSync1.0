import { API_BASE_URL } from './backendConfig';

let token = null;
let refreshToken = null;
let sessionEpoch = 0;
const baseUrl = API_BASE_URL;

// The server rotates the refresh token on every refresh; whoever stores it is told here.
let onRefreshTokenChange = () => {};
// Called when the session can no longer be renewed (signed out elsewhere, banned, expired).
let onSessionEnd = () => {};

const setRefreshToken = (next) => {
  refreshToken = next || null;
  onRefreshTokenChange(refreshToken);
};

const request = async (path, options = {}, sentToken = token) => {
  const url = `${baseUrl}${path}`;
  const res = await fetch(url, {
    method: options.method || 'GET',
    credentials: 'omit',
    headers: {
      'Content-Type': 'application/json',
      ...(sentToken ? { Authorization: `Bearer ${sentToken}` } : {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) {
    const error = new Error(json.message || `Request failed: ${res.status}`);
    error.status = res.status;
    throw error;
  }
  return json;
};

// A late response from a signed-out or replaced session must never revive or overwrite it.
let refreshing = null;
const sessionChanged = () => Object.assign(new Error('Your session changed. Please sign in again.'), { status: 401 });
const refreshSession = () => {
  if (refreshing) return refreshing;
  const epoch = sessionEpoch;
  const saved = refreshToken;
  const task = renewTokens(epoch, saved);
  refreshing = task;
  void task.finally(() => { if (refreshing === task) refreshing = null; }).catch(() => {});
  return task;
};

const renewTokens = async (epoch, savedRefresh) => {
  try {
    if (!savedRefresh) throw sessionChanged();
    const refreshed = await request('/auth/refresh', { method:'POST', body:{refreshToken:savedRefresh} }, null);
    if (epoch !== sessionEpoch) throw sessionChanged();
    if (!refreshed.accessToken || !refreshed.refreshToken) throw sessionChanged();
    token = refreshed.accessToken;
    setRefreshToken(refreshed.refreshToken);
  } catch (error) {
    if (epoch === sessionEpoch && (error.status === 401 || error.status === 403)) {
      sessionEpoch += 1;
      token = null;
      setRefreshToken(null);
      onSessionEnd();
    }
    throw error;
  }
};

const requestWithRefresh = async (path, options = {}) => {
  const epoch=sessionEpoch;
  const sentWith=token;
  try {
    const result=await request(path,options,sentWith);
    if(epoch!==sessionEpoch)throw sessionChanged();
    return result;
  } catch(error) {
    if(epoch!==sessionEpoch || error.status!==401 || (path.startsWith('/auth/') && path!=='/auth/me') || !refreshToken)throw error;
    if(token===sentWith)await refreshSession();
    if(epoch!==sessionEpoch)throw sessionChanged();
    const result=await request(path,options);
    if(epoch!==sessionEpoch)throw sessionChanged();
    return result;
  }
};

const withQuery = (path, params) => {
  if (!params) return path;
  // Built by hand: React Native's URLSearchParams only half-implements the spec.
  const query = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return query ? `${path}?${query}` : path;
};

export const api = {
  authorizationHeaders: () => (token ? { Authorization: `Bearer ${token}` } : {}),
  setToken: (nextToken, nextRefreshToken = null) => {
    sessionEpoch += 1; refreshing = null;
    token = nextToken;
    setRefreshToken(nextToken ? nextRefreshToken : null);
  },
  onRefreshTokenChange: (fn) => { onRefreshTokenChange = fn || (() => {}); },
  onSessionEnd: (fn) => { onSessionEnd = fn || (() => {}); },
  /** Sign back in from a saved refresh token; resolves with the user. */
  restore: async (savedRefreshToken) => {
    const epoch=++sessionEpoch; refreshing=null; token=null;
    refreshToken = savedRefreshToken;
    await refreshSession();
    if(epoch!==sessionEpoch)throw sessionChanged();
    const me = await request('/auth/me');
    if(epoch!==sessionEpoch)throw sessionChanged();
    return me.user;
  },
  get: (path, params) => requestWithRefresh(withQuery(path, params)),
  post: (path, body) => requestWithRefresh(path, { method: 'POST', body }),
  put: (path, body) => requestWithRefresh(path, { method: 'PUT', body }),
  patch: (path, body) => requestWithRefresh(path, { method: 'PATCH', body }),
  delete: (path) => requestWithRefresh(path, { method: 'DELETE' })
};

/** ₹ with Indian digit grouping (1,23,456.5), done by hand so it never depends on the phone's locale data. */
export const rupees = (value) => {
  const n = Math.round(Number(value || 0) * 100) / 100;
  const [whole, fraction] = Math.abs(n).toFixed(2).split('.');
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  const grouped = rest ? `${rest},${last3}` : last3;
  const cents = fraction === '00' ? '' : `.${fraction.replace(/0$/, '')}`;
  return `${n < 0 ? '−' : ''}₹${grouped}${cents}`;
};
