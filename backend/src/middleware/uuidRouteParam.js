import { AppError } from '../utils/AppError.js';

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/** Reject malformed object IDs before a route handler can query Prisma. */
export function uuidRouteParam(notFoundMessage = 'Resource not found.') {
    return (_req, _res, next, value) => {
        if (typeof value !== 'string' || !UUID.test(value)) return next(new AppError(notFoundMessage, 404));
        next();
    };
}
