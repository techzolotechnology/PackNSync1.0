import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { sanitizeImageUpload } from '../utils/sanitizeImageUpload.js';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const VEHICLE_UPLOAD_DIR = path.join(__dirname, '../../uploads/vehicles');

if (!fs.existsSync(VEHICLE_UPLOAD_DIR)) {
    fs.mkdirSync(VEHICLE_UPLOAD_DIR, { recursive: true });
}

// Raw bytes are kept out of the publicly served upload directory.
const PRIVATE_VEHICLE_UPLOAD_DIR = fs.mkdtempSync(path.join(tmpdir(), 'pickandsync-vehicle-upload-'));

const MIME_EXT = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

const storage = multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, PRIVATE_VEHICLE_UPLOAD_DIR),
    filename: (req, file, cb) => {
        // Extension from the validated mimetype, never the client filename (no .html uploads).
        const ext = MIME_EXT[file.mimetype] || '.jpg';
        cb(null, `${req.user.id}_${randomUUID()}${ext}`);
    },
});

export const vehicleImageUpload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10, parts: 12, fieldSize: 32 * 1024 },
    fileFilter: (_req, file, cb) => {
        const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
        if (allowed.includes(file.mimetype)) return cb(null, true);
        cb(Object.assign(new Error('Upload JPG, PNG, or WEBP only.'), { statusCode: 400 }));
    },
});

export async function publishSanitizedVehicleImage(file) {
    await sanitizeImageUpload(file);
    const destination = path.join(VEHICLE_UPLOAD_DIR, path.basename(file.filename));
    try {
        await fs.promises.copyFile(file.path, destination, fs.constants.COPYFILE_EXCL);
        await fs.promises.unlink(file.path);
        file.path = destination;
        return file;
    } catch (error) {
        await fs.promises.unlink(file.path).catch(() => {});
        throw error;
    }
}
