import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { sanitizeImageUpload } from './sanitizeImageUpload.js';

const created=[];
async function fixture(bytes, mimetype, ext='jpg'){
    const dir=await fs.mkdtemp(path.join(os.tmpdir(),'pns-upload-fixture-'));
    created.push(dir);
    const file=path.join(dir,'photo.'+ext);
    await fs.writeFile(file,bytes);return {path:file,mimetype};
}
afterEach(async()=>{ for(const dir of created.splice(0)) await fs.rm(dir,{recursive:true,force:true}); });
describe('validated image upload',()=>{
    it('decodes and re-encodes a real JPEG, reducing dimensions and discarding metadata',async()=>{
        const bytes=await sharp({create:{width:30,height:20,channels:3,background:'#112233'}}).jpeg().withMetadata().toBuffer();
        const file=await fixture(bytes,'image/jpeg');
        await sanitizeImageUpload(file,{maxDimension:16,maxPixels:1000});
        const meta=await sharp(file.path).metadata();
        expect(meta.format).toBe('jpeg');expect(meta.width).toBe(16);expect(meta.exif).toBeUndefined();
    });
    it('rejects bytes declared as a different image format and removes rejected upload',async()=>{
        const image=await sharp({create:{width:10,height:10,channels:3,background:'#112233'}}).png().toBuffer();
        const file=await fixture(image,'image/jpeg');
        await expect(sanitizeImageUpload(file)).rejects.toMatchObject({statusCode:400});
        await expect(fs.stat(file.path)).rejects.toMatchObject({code:'ENOENT'});
    });
    it('rejects non-image content and a bounded pixel limit',async()=>{
        const bad=await fixture(Buffer.from('synthetic-not-an-image'),'image/jpeg');
        await expect(sanitizeImageUpload(bad)).rejects.toMatchObject({statusCode:400});
        const image=await sharp({create:{width:20,height:20,channels:3,background:'#112233'}}).png().toBuffer();
        const tooLarge=await fixture(image,'image/png','png');
        await expect(sanitizeImageUpload(tooLarge,{maxPixels:100})).rejects.toMatchObject({statusCode:400});
    });
});
