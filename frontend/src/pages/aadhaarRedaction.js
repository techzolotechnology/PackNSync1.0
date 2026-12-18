export const MAX_FILE_BYTES = 6 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;

export function hasAdequateMasks(masks) {
    return masks.filter(({ width, height }) => width >= 0.025 && height >= 0.015).length >= 2;
}

export function isSafeAadhaarUpload(file) {
    return typeof File !== 'undefined'
        && file instanceof File
        && file.type === 'image/jpeg'
        && file.pickAndSyncRedacted === true
        && hasAdequateMasks(file.pickAndSyncRedactionMasks);
}

function loadImage(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const image = new Image();
        image.onload = () => resolve({ image, url });
        image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This image could not be opened. Choose another photo.')); };
        image.src = url;
    });
}

export async function createRedactedFile(file, masks, type) {
    if (!file || file.size > MAX_FILE_BYTES) throw new Error('Choose an image up to 6 MB.');
    if (!hasAdequateMasks(masks)) throw new Error('Cover the Aadhaar number and QR code with separate solid masks.');

    const { image, url } = await loadImage(file);
    try {
        if (image.naturalWidth * image.naturalHeight > MAX_IMAGE_PIXELS) throw new Error('Choose an image with 40 megapixels or fewer.');
        const canvas = document.createElement('canvas');
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context || !canvas.width || !canvas.height) throw new Error('Could not prepare a safe redacted image.');
        context.drawImage(image, 0, 0);
        const pixels = masks.map(({ x, y, width, height }) => ({
            x: Math.round(x * canvas.width), y: Math.round(y * canvas.height),
            width: Math.round(width * canvas.width), height: Math.round(height * canvas.height),
        }));
        context.fillStyle = '#000000';
        pixels.forEach((rect) => context.fillRect(rect.x, rect.y, rect.width, rect.height));
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
        if (!blob) throw new Error('Could not export the redacted photo. Please try another image.');
        if (blob.size > MAX_FILE_BYTES) throw new Error('The redacted photo is over 6 MB. Choose a smaller image.');

        // Re-open the exported bytes and sample each mask. This rejects exports
        // where the opaque redaction did not make it into the actual upload file.
        const outputUrl = URL.createObjectURL(blob);
        try {
            const exported = await new Promise((resolve, reject) => {
                const check = new Image();
                check.onload = () => resolve(check);
                check.onerror = () => reject(new Error('Could not verify the redacted image.'));
                check.src = outputUrl;
            });
            const verifyCanvas = document.createElement('canvas');
            verifyCanvas.width = exported.naturalWidth;
            verifyCanvas.height = exported.naturalHeight;
            const verifyContext = verifyCanvas.getContext('2d', { willReadFrequently: true });
            verifyContext.drawImage(exported, 0, 0);
            for (const rect of pixels) {
                for (const [xRatio, yRatio] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.75]]) {
                    const x = Math.min(verifyCanvas.width - 1, rect.x + Math.floor(rect.width * xRatio));
                    const y = Math.min(verifyCanvas.height - 1, rect.y + Math.floor(rect.height * yRatio));
                    const [red, green, blue] = verifyContext.getImageData(x, y, 1, 1).data;
                    if (red > 32 || green > 32 || blue > 32) throw new Error('Redaction verification failed. No photo was uploaded.');
                }
            }
        } finally { URL.revokeObjectURL(outputUrl); }

        const safeFile = new File([blob], `redacted-${type.toLowerCase().replaceAll('_', '-')}.jpg`, { type: 'image/jpeg' });
        Object.defineProperty(safeFile, 'pickAndSyncRedacted', { value: true });
        Object.defineProperty(safeFile, 'pickAndSyncRedactionMasks', { value: Object.freeze(masks.map((mask) => Object.freeze({ ...mask }))) });
        return safeFile;
    } finally { URL.revokeObjectURL(url); }
}
