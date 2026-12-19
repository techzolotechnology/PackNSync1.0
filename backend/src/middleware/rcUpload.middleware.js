import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const RC_UPLOAD_DIR = path.join(__dirname, '../../uploads/rc');

if (!fs.existsSync(RC_UPLOAD_DIR)) {
    fs.mkdirSync(RC_UPLOAD_DIR, { recursive: true });
}


const fileFilter = (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (allowed.includes(file.mimetype)) return cb(null, true);
    cb(Object.assign(new Error('Upload a clear RC photo (JPG, PNG, or WEBP). PDF not supported yet.'), { statusCode: 400 }));
};

export const rcUpload = multer({
    storage: multer.memoryStorage(),
    fileFilter,
    limits: { fileSize: 8 * 1024 * 1024 },
});
