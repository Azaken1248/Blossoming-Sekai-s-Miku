export interface PageFonts {
    readonly body: string;
    readonly mono: string;
    readonly stylesheet?: string;
    readonly styleHosts: readonly string[];
    readonly fontHosts: readonly string[];
}

export const PAGE_FONTS: PageFonts = {
    body: "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
    mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
    styleHosts: [],
    fontHosts: [],
};

export const fontLink = (fonts: PageFonts): string =>
    fonts.stylesheet ? `<link rel="stylesheet" href="${fonts.stylesheet}">` : '';
