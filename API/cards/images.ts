type Fetch = (url: string) => Promise<Response>;

export const IMAGE_HOSTS: ReadonlySet<string> = new Set(['cdn.discordapp.com', 'api.dicebear.com']);

const isImageHost = (url: string) => {
    const { protocol, hostname } = new URL(url);
    return protocol === 'https:' && IMAGE_HOSTS.has(hostname);
};

export const createImageLoader =
    (fetch: Fetch) =>
    async (url: string): Promise<string> => {
        try {
            if (!isImageHost(url)) return '';
            const response = await fetch(url);
            const mimeType = response.headers.get('content-type') || 'image/png';
            if (!response.ok || !mimeType.startsWith('image/')) return '';
            const buffer = Buffer.from(await response.arrayBuffer());
            return `data:${mimeType};base64,${buffer.toString('base64')}`;
        } catch {
            return '';
        }
    };

export const loadImage = createImageLoader((url) => globalThis.fetch(url));
