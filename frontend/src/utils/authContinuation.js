const LOCAL_ORIGIN = 'https://pickandsync.com';

export function safeNextPath(raw) {
    if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')
        || /[\\\x00-\x1f\x7f]/u.test(raw)) return null;
    try {
        const url = new URL(raw, LOCAL_ORIGIN);
        if (url.origin !== LOCAL_ORIGIN || url.pathname.startsWith('//')) return null;
        return url.pathname + url.search + url.hash;
    } catch { return null; }
}

function tripIntent(path) {
    const pathname = new URL(path, LOCAL_ORIGIN).pathname.replace(/\/$/, '');
    return pathname === '/trips' || pathname.startsWith('/trips/')
        || pathname === '/tools/trip-cost-splitter';
}

// null means stay on the current page, preserving a draft or pending join.
export function postAuthDestination({ isRegister, pathname, next }) {
    const safeNext = safeNextPath(next);
    if (isRegister) {
        if (tripIntent(pathname)) return null;
        if (safeNext && tripIntent(safeNext)) return safeNext;
        return '/premium';
    }
    if (safeNext) return safeNext;
    return pathname === '/' ? '/trips' : null;
}
