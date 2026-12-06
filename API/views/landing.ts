import type { Page } from '../security.ts';
import { fontLink, PAGE_FONTS, type PageFonts } from './fonts.ts';

const landingStyles = (fonts: PageFonts): string => `
            :root {
                --ctp-base: #1e1e2e; --ctp-surface0: #313244; --ctp-surface1: #45475a;
                --ctp-text: #cdd6f4; --ctp-subtext0: #a6adc8; --miku-primary: #94e2d5;
                --miku-secondary: #f5c2e7; --miku-accent: #89dceb; --ctp-green: #a6e3a1;
                --font-body: ${fonts.body}; --font-mono: ${fonts.mono};
            }
            body {
                background-color: var(--ctp-base); color: var(--ctp-text);
                font-family: var(--font-body); display: flex; flex-direction: column;
                align-items: center; justify-content: center; min-height: 100vh; margin: 0;
            }
            .container {
                background-color: var(--ctp-surface0); padding: 3rem; border-radius: 20px;
                border: 1px solid var(--ctp-surface1); box-shadow: 0 20px 40px rgba(0,0,0,0.4);
                text-align: center; max-width: 650px; width: 90%;
            }
            h1 {
                font-weight: 800; font-size: 2.2rem; margin-bottom: 0.5rem;
                background: linear-gradient(to right, var(--miku-primary), var(--miku-accent));
                -webkit-background-clip: text; -webkit-text-fill-color: transparent;
            }
            p { color: var(--ctp-subtext0); margin-bottom: 2.5rem; font-size: 1.1rem; }
            .endpoint {
                background-color: var(--ctp-base); padding: 1.2rem; border-radius: 12px;
                font-family: var(--font-mono); text-align: left;
                border-left: 4px solid var(--miku-primary); margin-bottom: 1rem;
            }
            .method { 
                color: var(--miku-secondary); font-weight: 600; margin-right: 15px; 
                background: rgba(245, 194, 231, 0.1); padding: 0.2rem 0.6rem; border-radius: 6px;
            }
            .status {
                display: inline-block; padding: 0.4rem 1rem; color: var(--ctp-green);
                background-color: rgba(166, 227, 161, 0.15); border-radius: 50px;
                font-size: 0.9rem; font-weight: 600; margin-top: 2.5rem;
                border: 1px solid rgba(166, 227, 161, 0.3);
            }
`;

export const landingPage = (fonts: PageFonts = PAGE_FONTS): Page => {
    const styles = landingStyles(fonts);
    const html = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Blossoming Sekai API Gateway</title>
        ${fontLink(fonts)}
        <style>${styles}</style>
    </head>
    <body>
        <div class="container">
            <h1>Blossoming Sekai API</h1>
            <p>The Blossoming Sekai API and the profile share pages.</p>
            <div class="endpoint"><span class="method">USE</span> /api/v1/users</div>
            <div class="endpoint"><span class="method">USE</span> /api/v1/assignments</div>
            <div class="endpoint"><span class="method">USE</span> /api/v1/analytics</div>
            <div class="endpoint"><span class="method">GET</span> /share/user/:discordId</div>
            <div class="endpoint"><span class="method">GET</span> /health/ready</div>
            <div class="status">● System Operational</div>
        </div>
    </body>
    </html>
    `;
    return { html, styles: [styles] };
};
