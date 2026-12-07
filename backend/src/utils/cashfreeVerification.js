import { ProxyAgent } from 'undici';

const API_VERSION = process.env.CASHFREE_VERIFICATION_API_VERSION || '2023-12-18';

const clean = (value) => String(value || '').trim().replace(/^['"]|['"]$/g, '');
let verificationProxy;

export function cashfreeVerificationConfigured() {
    return Boolean(clean(process.env.CASHFREE_VERIFICATION_CLIENT_ID)
        && clean(process.env.CASHFREE_VERIFICATION_CLIENT_SECRET));
}

function baseUrl() {
    const env = clean(process.env.CASHFREE_VERIFICATION_ENV
        || (process.env.NODE_ENV === 'production' ? 'production' : 'sandbox')).toLowerCase();
    return env === 'production' || env === 'prod'
        ? 'https://api.cashfree.com/verification'
        : 'https://sandbox.cashfree.com/verification';
}

export function isCashfreeRedirectUrl(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && (url.hostname === 'cashfree.com' || url.hostname.endsWith('.cashfree.com'));
    } catch {
        return false;
    }
}

function verificationDispatcher() {
    const value = clean(process.env.CASHFREE_VERIFICATION_PROXY_URL);
    if (!value) return undefined;
    const url = URL.parse(value);
    if (!url || url.protocol !== 'https:' || !url.username || !url.password
        || url.pathname !== '/' || url.search || url.hash) {
        throw new Error('Cashfree Secure ID requires an authenticated HTTPS proxy URL.');
    }
    verificationProxy ??= new ProxyAgent(url);
    return verificationProxy;
}

async function request(path, { method = 'GET', body } = {}) {
    if (!cashfreeVerificationConfigured()) {
        const error = new Error('Cashfree Secure ID credentials are not configured.');
        error.status = 503;
        throw error;
    }

    const url = new URL(`${baseUrl()}${path}`);
    const response = await fetch(url, {
        dispatcher: verificationDispatcher(),
        method,
        redirect: 'error',
        headers: {
            'Content-Type': 'application/json',
            'x-api-version': API_VERSION,
            'x-client-id': clean(process.env.CASHFREE_VERIFICATION_CLIENT_ID),
            'x-client-secret': clean(process.env.CASHFREE_VERIFICATION_CLIENT_SECRET),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15000),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
        const error = new Error('Cashfree Secure ID request failed.');
        error.status = response.status;
        if (payload?.code === 'ip_validation_failed') error.code = payload.code;
        throw error;
    }
    return payload;
}

export function createCashfreeDigiLockerUrl({ verificationId, redirectUrl }) {
    return request('/digilocker', {
        method: 'POST',
        body: {
            verification_id: verificationId,
            document_requested: ['AADHAAR'],
            redirect_url: redirectUrl,
        },
    });
}

export function fetchCashfreeDigiLockerStatus(verificationId) {
    const query = new URLSearchParams({ verification_id: verificationId });
    return request(`/digilocker?${query}`);
}

export async function checkCashfreeAadhaar(verificationId) {
    const provider = await fetchCashfreeDigiLockerStatus(verificationId);
    const status = String(provider.status || '').toUpperCase();
    if (status === 'AUTHENTICATED') {
        // A DigiLocker login is insufficient without Aadhaar consent and a successful document fetch.
        if (!Array.isArray(provider.document_consent) || !provider.document_consent.includes('AADHAAR')) {
            return 'REJECTED';
        }
        const query = new URLSearchParams({ verification_id: verificationId });
        const document = await request(`/digilocker/document/AADHAAR?${query}`);
        if (document.status === 'SUCCESS' && document.verification_id === verificationId) return 'VERIFIED';
        if (document.code === 'validation_pending') return 'PROCESSING';
        return 'REJECTED';
    }
    if (['CONSENT_DENIED', 'FAILED', 'FAILURE', 'EXPIRED', 'REJECTED'].includes(status)) return 'REJECTED';
    return 'PROCESSING';
}

export async function verifyCashfreeDrivingLicense({ verificationId, licenseNumber, dateOfBirth }) {
    const result = await request('/driving-license', {
        method: 'POST',
        body: {
            verification_id: verificationId,
            dl_number: licenseNumber,
            dob: dateOfBirth,
        },
    });
    const status = String(result.dl_status || result.status || '').trim().toUpperCase();
    if (status === 'INVALID' || status === 'DRIVING LICENSE NUMBER IS INVALID') return false;
    if (status === 'VALID' || status === 'DRIVING LICENSE NUMBER IS VALID') {
        const normalize = (number) => String(number).replace(/[^A-Z0-9]/gi, '').toUpperCase();
        if (result.dl_number && normalize(result.dl_number) !== normalize(licenseNumber)) return false;
        return true;
    }
    const error = new Error('Cashfree returned no driving licence verification decision.');
    error.status = 422;
    throw error;
}
