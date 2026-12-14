import { defineConfig } from 'vitepress';

export default defineConfig({
    title: 'Miku API',
    description: 'The Blossoming Sekai Miku API reference',
    base: '/api/v1/docs/',
    cleanUrls: false,
    lastUpdated: false,
    themeConfig: {
        nav: [{ text: 'openapi.json', link: 'https://sekaiapi.azaken.com/api/v1/openapi.json' }],
        sidebar: [
            { text: 'Overview', link: '/' },
            {
                text: 'Routes',
                items: ['Members', 'Tasks', 'Analytics', 'Me', 'Docs'].map((group) => ({
                    text: group,
                    link: `/${group.toLowerCase()}`,
                })),
            },
        ],
        search: { provider: 'local' },
    },
});
