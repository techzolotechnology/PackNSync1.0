import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';

function placeInput(body) {
    const placeId = typeof body?.placeId === 'string' ? body.placeId.trim().slice(0, 200) : '';
    const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 200) : '';
    if (!placeId || !name) throw new AppError('A place ID and name are required.', 400);
    const numberOrNull = (value) => value == null || value === '' ? null : Number.isFinite(Number(value)) ? Number(value) : null;
    const lat = numberOrNull(body.lat), lng = numberOrNull(body.lng), rating = numberOrNull(body.rating);
    if ((lat !== null && (lat < -90 || lat > 90)) || (lng !== null && (lng < -180 || lng > 180))) {
        throw new AppError('Place coordinates are invalid.', 400);
    }
    return {
        placeId, name,
        address: typeof body.address === 'string' ? body.address.trim().slice(0, 500) || null : null,
        lat, lng, rating: rating !== null && rating >= 0 && rating <= 5 ? rating : null,
        photoUrl: typeof body.photoUrl === 'string' && /^https:\/\//i.test(body.photoUrl) ? body.photoUrl.slice(0, 1000) : null,
        source: ['EXPLORE', 'IMPORT'].includes(body.source) ? body.source : 'EXPLORE',
    };
}

export const listSavedPlaces = async (req, res) => {
    const data = await prisma.userSavedPlace.findMany({ where: { userId: req.user.id }, orderBy: { createdAt: 'desc' }, take: 500 });
    res.set('Cache-Control', 'private, no-store').json({ success: true, data });
};

export const savePlace = async (req, res) => {
    const place = placeInput(req.body);
    const data = await prisma.userSavedPlace.upsert({
        where: { userId_placeId: { userId: req.user.id, placeId: place.placeId } },
        create: { ...place, userId: req.user.id },
        update: place,
    });
    res.status(201).set('Cache-Control', 'private, no-store').json({ success: true, data });
};

export const removeSavedPlace = async (req, res) => {
    await prisma.userSavedPlace.deleteMany({ where: { id: req.params.id, userId: req.user.id } });
    res.set('Cache-Control', 'private, no-store').json({ success: true });
};
