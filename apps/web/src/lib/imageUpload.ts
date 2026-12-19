import type { FacMartApiClient } from '@facmart/shared';

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function readFileAsDataUrl(file: File): Promise<string> {
  if (!ALLOWED_TYPES.has(file.type)) {
    return Promise.reject(new Error('Only PNG, JPEG, or WebP images are supported.'));
  }
  if (file.size > MAX_FILE_BYTES) {
    return Promise.reject(new Error('Image must be under 2 MB.'));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadImageFile(api: FacMartApiClient, file: File): Promise<string> {
  const dataUrl = await readFileAsDataUrl(file);
  const res = await api.uploadImage(dataUrl);
  return res.urlPath;
}
