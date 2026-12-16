import multer from 'multer';
import sharp from 'sharp';
import Tesseract from 'tesseract.js';
import { cloudinary, isCloudinaryConfigured } from '../utils/cloudinary.js';
import { prisma } from '../utils/prisma.js';
import { AppError } from '../utils/AppError.js';
import { assertTripParticipant } from '../utils/tripAccess.js';
import { googlePlacesTextSearch } from '../utils/exploreGooglePlaces.js';

const ALLOWED_SOCIAL_HOSTS = new Set([
    'instagram.com', 'www.instagram.com', 'facebook.com', 'www.facebook.com', 'm.facebook.com',
    'tiktok.com', 'www.tiktok.com', 'youtube.com', 'www.youtube.com', 'youtu.be',
    'pinterest.com', 'www.pinterest.com', 'x.com', 'www.x.com', 'twitter.com', 'www.twitter.com',
]);
const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function broadcastSavedMedia(req, tripId) {
    req.app.get('io')?.to(`trip:${tripId}`).emit('trip_saved_media_updated', { tripId });
}

export const tripMediaUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 3, fieldSize: 12 * 1024 },
    fileFilter: (_req, file, cb) => IMAGE_MIMES.has(file.mimetype)
        ? cb(null, true)
        : cb(Object.assign(new Error('Upload a JPG, PNG, or WEBP screenshot.'), { statusCode: 400 })),
});

export function validateSocialUrl(value) {
    if (!value) return null;
    let parsed;
    try { parsed = new URL(value); } catch { throw new AppError('Enter a valid public social post link.', 400); }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !ALLOWED_SOCIAL_HOSTS.has(parsed.hostname.toLowerCase())) {
        throw new AppError('Use a public HTTPS link from Instagram, Facebook, TikTok, YouTube, Pinterest, or X.', 400);
    }
    return parsed.toString().slice(0, 1000);
}

function cleanImportText(value) {
    if (typeof value !== 'string') return '';
    const text = value.trim();
    if (text.length > 5000) throw new AppError('Paste no more than 5,000 characters.', 400);
    if (/<\/?[a-z][^>]*>/i.test(text)) throw new AppError('Paste plain text only; HTML is not accepted.', 400);
    return text;
}

export const listTripSavedMedia = async (req, res) => {
    const trip = await assertTripParticipant(req.params.id, req.user);
    const data = await prisma.tripSavedMedia.findMany({
        where: { tripId: trip.id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: { id: true, authorId: true, sourceKind: true, sourceUrl: true, imageUrl: true, extractedText: true, matches: true, createdAt: true },
    });
    res.set('Cache-Control', 'private, no-store').json({ success: true, data });
};

export const importTripSavedMedia = async (req, res) => {
    const trip = await assertTripParticipant(req.params.id, req.user);
    const sourceUrl = validateSocialUrl(req.body?.sourceUrl);
    const suppliedText = cleanImportText(req.body?.text);
    let extractedText = suppliedText;
    let imageUrl = null;

    if (req.file) {
        // Decode and re-encode before OCR so malformed or polyglot uploads are discarded.
        let safeImage;
        try {
            safeImage = await sharp(req.file.buffer, { limitInputPixels: 20_000_000 })
                .rotate().resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true })
                .jpeg({ quality: 82 }).toBuffer();
        } catch {
            throw new AppError('That image could not be read. Try a clear JPG or PNG screenshot.', 400);
        }
        const ocr = await Tesseract.recognize(safeImage, 'eng', { logger: () => {} });
        extractedText = [suppliedText, String(ocr.data?.text || '').trim()].filter(Boolean).join('\n').slice(0, 5000);
        if (isCloudinaryConfigured()) {
            const uploaded = await cloudinary.uploader.upload(`data:image/jpeg;base64,${safeImage.toString('base64')}`, {
                folder: 'packandsync/trip-inspiration',
                type: 'authenticated',
                resource_type: 'image',
                access_mode: 'authenticated',
            });
            imageUrl = cloudinary.url(uploaded.public_id, {
                secure: true, type: 'authenticated', sign_url: true, format: uploaded.format || 'jpg',
            });
        }
    }

    if (!extractedText || extractedText.trim().length < 8) {
        throw new AppError(sourceUrl
            ? 'Add a caption or paste the post text so we can identify its places.'
            : 'Paste travel notes or upload a screenshot with readable place names.', 400);
    }
    let matches = [];
    try {
        const compactQuery = extractedText.replace(/https?:\/\/\S+/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 450);
        matches = (await googlePlacesTextSearch({ query: `${compactQuery} ${trip.destination || ''}`.trim(), limit: 5 })) || [];
    } catch (error) {
        console.warn('[tripSavedMedia] place match unavailable:', error.message);
    }
    const safeMatches = matches.slice(0, 5).map(({ id, placeId, name, address, lat, lng, rating }) => ({ id, placeId, name, address, lat, lng, rating }));
    const saved = await prisma.tripSavedMedia.create({
        data: {
            tripId: trip.id,
            authorId: req.user.id,
            sourceKind: req.file ? 'SCREENSHOT' : sourceUrl ? 'SOCIAL_LINK' : 'TEXT',
            sourceUrl,
            imageUrl,
            extractedText: extractedText.slice(0, 5000),
            matches: safeMatches,
        },
        select: { id: true, authorId: true, sourceKind: true, sourceUrl: true, imageUrl: true, extractedText: true, matches: true, createdAt: true },
    });
    broadcastSavedMedia(req, trip.id);
    res.status(201).set('Cache-Control', 'private, no-store').json({ success: true, data: saved });
};
