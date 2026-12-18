import { useEffect, useMemo, useRef, useState } from 'react';
import { createRedactedFile, hasAdequateMasks, MAX_FILE_BYTES } from './aadhaarRedaction.js';

export default function AadhaarRedactionEditor({ type, onRedacted, onError }) {
    const [file, setFile] = useState(null);
    const [image, setImage] = useState(null);
    const [masks, setMasks] = useState([]);
    const [drawing, setDrawing] = useState(null);
    const [busy, setBusy] = useState(false);
    const [preparedUrl, setPreparedUrl] = useState('');
    const previewRef = useRef(null);
    const drawStartRef = useRef(null);
    const onErrorRef = useRef(onError);
    const fileUrl = useMemo(() => file ? URL.createObjectURL(file) : '', [file]);
    onErrorRef.current = onError;

    useEffect(() => () => { if (fileUrl) URL.revokeObjectURL(fileUrl); }, [fileUrl]);
    useEffect(() => () => { if (preparedUrl) URL.revokeObjectURL(preparedUrl); }, [preparedUrl]);
    useEffect(() => {
        if (!fileUrl) { setImage(null); return; }
        const preview = new Image();
        preview.onload = () => setImage({ width: preview.naturalWidth, height: preview.naturalHeight });
        preview.onerror = () => { setImage(null); onErrorRef.current('This image could not be opened. Choose another photo.'); };
        preview.src = fileUrl;
    }, [fileUrl]);

    const point = (event) => {
        const bounds = previewRef.current.getBoundingClientRect();
        return {
            x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
            y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
        };
    };
    const startMask = (event) => {
        if (!image) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const start = point(event);
        drawStartRef.current = start;
        setDrawing({ x: start.x, y: start.y, width: 0, height: 0 });
    };
    const moveMask = (event) => {
        if (!drawing) return;
        const current = point(event);
        const start = drawStartRef.current;
        if (!start) return;
        setDrawing({ x: Math.min(start.x, current.x), y: Math.min(start.y, current.y), width: Math.abs(current.x - start.x), height: Math.abs(current.y - start.y) });
    };
    const finishMask = () => {
        if (drawing?.width >= 0.01 && drawing?.height >= 0.01) setMasks((current) => [...current, drawing]);
        drawStartRef.current = null;
        setDrawing(null);
    };
    const choose = (event) => {
        const selected = event.target.files?.[0] || null;
        event.target.value = '';
        const next = selected && selected.size <= MAX_FILE_BYTES ? selected : null;
        setFile(next);
        setPreparedUrl('');
        setMasks([]);
        onRedacted(null);
        onError('');
        if (selected && selected.size > MAX_FILE_BYTES) onError('Choose an image up to 6 MB.');
    };
    const exportRedacted = async () => {
        setBusy(true);
        try {
            const safeFile = await createRedactedFile(file, masks, type);
            onRedacted(safeFile);
            setPreparedUrl(URL.createObjectURL(safeFile));
            onError('');
        } catch (error) { onError(error.message || 'Could not prepare the redacted photo.'); }
        finally { setBusy(false); }
    };

    const sufficient = hasAdequateMasks(masks);
    const updateMask = (index, key, value) => setMasks((current) => current.map((mask, maskIndex) => {
        if (maskIndex !== index) return mask;
        const next = { ...mask, [key]: Number(value) };
        if (key === 'x') next.width = Math.min(next.width, 1 - next.x);
        if (key === 'y') next.height = Math.min(next.height, 1 - next.y);
        if (key === 'width') next.x = Math.min(next.x, 1 - next.width);
        if (key === 'height') next.y = Math.min(next.y, 1 - next.height);
        return next;
    }));
    const addMask = () => setMasks((current) => current.length >= 8 ? current : [...current, current.length === 0
        ? { x: 0.2, y: 0.35, width: 0.4, height: 0.06 }
        : { x: 0.55, y: 0.25, width: 0.3, height: 0.25 }]);
    return (
        <div className="aadhaar-redaction">
            <label className="verify-file">
                {file?.name || 'Choose or capture Aadhaar photo'}
                <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={choose} />
            </label>
            <p>Drag separate solid black boxes over the full Aadhaar number and QR code, then review the exported copy. You can also add a box and adjust its sliders with a keyboard.</p>
            {file && image && <>
                <div className={`aadhaar-redaction-preview ${preparedUrl ? 'is-prepared' : ''}`} ref={previewRef} style={{ aspectRatio: `${image.width} / ${image.height}` }} onPointerDown={preparedUrl ? undefined : startMask} onPointerMove={preparedUrl ? undefined : moveMask} onPointerUp={preparedUrl ? undefined : finishMask} onPointerCancel={preparedUrl ? undefined : finishMask} role={preparedUrl ? undefined : 'application'} aria-label={preparedUrl ? 'Verified redacted image that will be uploaded' : 'Draw black redaction boxes over Aadhaar number and QR code'}>
                    <img src={preparedUrl || fileUrl} alt={preparedUrl ? 'Redacted Aadhaar photo that will be uploaded' : 'Selected Aadhaar photo; draw black boxes over sensitive number and QR code'} draggable="false" />
                    {!preparedUrl && [...masks, ...(drawing ? [drawing] : [])].map((mask, index) => <span key={index} className="aadhaar-mask" style={{ left: `${mask.x * 100}%`, top: `${mask.y * 100}%`, width: `${mask.width * 100}%`, height: `${mask.height * 100}%` }} />)}
                </div>
                {!preparedUrl && masks.length > 0 && <div className="aadhaar-mask-controls" aria-label="Adjust redaction boxes">
                    {masks.map((mask, index) => <fieldset key={index}>
                        <legend>Redaction box {index + 1}</legend>
                        <button type="button" className="btn btn-ghost" onClick={() => setMasks((current) => current.filter((_, maskIndex) => maskIndex !== index))}>Remove this box</button>
                        {[
                            ['x', 'Horizontal position', 0, 1 - mask.width],
                            ['y', 'Vertical position', 0, 1 - mask.height],
                            ['width', 'Width', 0.025, 1 - mask.x],
                            ['height', 'Height', 0.015, 1 - mask.y],
                        ].map(([key, title, min, max]) => <label key={key}>
                            {title} ({Math.round(mask[key] * 100)}%)
                            <input type="range" min={min} max={Math.max(min, max)} step="0.005" value={mask[key]} onChange={(event) => updateMask(index, key, event.target.value)} />
                        </label>)}
                    </fieldset>)}
                </div>}
                <div className="aadhaar-redaction-actions">
                    <span>{preparedUrl ? 'Verified redacted copy · only this copy can be submitted' : `${masks.length} redaction box${masks.length === 1 ? '' : 'es'} · ${sufficient ? 'Ready to prepare' : 'Cover the number and QR code'}`}</span>
                    {preparedUrl ? <button type="button" className="btn btn-ghost" onClick={() => { setPreparedUrl(''); onRedacted(null); }}>Edit redaction</button> : <>
                        <button type="button" className="btn btn-ghost" disabled={masks.length >= 8} onClick={addMask}>Add redaction box</button>
                        <button type="button" className="btn btn-ghost" onClick={() => { setMasks([]); onRedacted(null); }}>Clear masks</button>
                        <button type="button" className="btn btn-primary" disabled={!sufficient || busy} onClick={exportRedacted}>{busy ? 'Checking redaction…' : 'Prepare redacted photo'}</button>
                    </>}
                </div>
            </>}
        </div>
    );
}
