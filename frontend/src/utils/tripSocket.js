import { io as ioClient } from 'socket.io-client';
import { SOCKET_BASE_URL } from '../config/backend.js';

let sharedSocket = null;
let sharedUserId = null;

/**
 * Shared Socket.IO connection for the logged-in user.
 */
export function getTripSocket(userId) {
    if (!userId) return null;

    if (sharedSocket && sharedUserId === userId) {
        return sharedSocket;
    }

    if (sharedSocket) {
        sharedSocket.disconnect();
        sharedSocket = null;
    }

    sharedUserId = userId;
    sharedSocket = ioClient(SOCKET_BASE_URL, {
        // Read the token on every (re)connect so a refreshed access token is used.
        auth: (cb) => cb({ token: localStorage.getItem('access_token') }),
        transports: ['websocket', 'polling'],
        autoConnect: true,
    });

    // The server rejects expired access tokens and socket.io does not retry a
    // middleware rejection, so refresh the token (via the API interceptor) and
    // reconnect once.
    const socket = sharedSocket;
    let lastRefreshAt = 0;
    const renewAndReconnect = async () => {
        if (Date.now() - lastRefreshAt < 30000) return;
        lastRefreshAt = Date.now();
        try {
            const { authApi } = await import('../api/index.js');
            await authApi.me();
            if (sharedSocket === socket && !socket.connected) socket.connect();
        } catch { /* Existing auth flow handles ended sessions. */ }
    };
    socket.on('connect_error', error => { if (error?.message === 'Unauthenticated') void renewAndReconnect(); });
    socket.on('disconnect', reason => { if (reason === 'io server disconnect') void renewAndReconnect(); });

    return sharedSocket;
}

export function disconnectTripSocket() {
    if (sharedSocket) {
        sharedSocket.disconnect();
        sharedSocket = null;
        sharedUserId = null;
    }
}
