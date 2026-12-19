import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ValidatedUpload {
  filename: string;
  mimeType: string;
  urlPath: string;
  sizeBytes: number;
}

function detectImageExtension(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mime: 'image/webp' };
  }
  return null;
}

export function saveValidatedImageBase64(
  base64Data: string,
  uploadDir: string,
  maxBytes: number
): ValidatedUpload {
  const cleaned = base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const buffer = Buffer.from(cleaned, 'base64');

  if (buffer.length === 0 || buffer.length > maxBytes) {
    throw new Error(`Image size must be between 1 byte and ${maxBytes} bytes`);
  }

  const detected = detectImageExtension(buffer);
  if (!detected) {
    throw new Error('Only valid PNG, JPEG, or WEBP images are allowed');
  }

  fs.mkdirSync(uploadDir, { recursive: true });
  const filename = `${crypto.randomUUID()}${detected.ext}`;
  const fullPath = path.join(uploadDir, filename);
  fs.writeFileSync(fullPath, buffer);

  return {
    filename,
    mimeType: detected.mime,
    urlPath: `/uploads/${filename}`,
    sizeBytes: buffer.length,
  };
}
