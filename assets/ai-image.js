export const imageLimit = 2 * 1024 * 1024;
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];

export function validModelImage(image) {
    if (typeof image !== 'string' || image.length > 32 + 4 * Math.ceil(imageLimit / 3)) return false;
    const comma = image.indexOf(',');
    const type = imageTypes.find(mime => image.slice(0, comma) === 'data:' + mime + ';base64');
    if (!type) return false;
    const encoded = image.slice(comma + 1);
    if (encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false;
    const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0;
    if (encoded.length * 3 / 4 - padding > imageLimit) return false;

    const header = atob(encoded.slice(0, 16));
    if (type === 'image/png') return header.startsWith('\x89PNG\r\n\x1a\n');
    if (type === 'image/jpeg') return header.startsWith('\xff\xd8\xff');
    return header.startsWith('RIFF') && header.slice(8) === 'WEBP';
}
