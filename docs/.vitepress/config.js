import { defineConfig } from 'vitepress';

const section = (text, base, pages) => ({
    text,
    collapsed: false,
    items: pages.map(([label, page]) => ({ text: label, link: page.startsWith('/') ? page : `${base}/${page}` })),
});

export default defineConfig({
    title: 'Miku',
    description: "Blossoming Sekai's Miku: how it works, how to run it, and its API",
    base: '/api/v1/docs/',
    cleanUrls: false,
    lastUpdated: false,
    rewrites: { 'adr/README.md': 'adr/index.md' },
    themeConfig: {
        nav: [
            { text: 'Guide', link: '/guide/introduction' },
            { text: 'Architecture', link: '/architecture/overview' },
            { text: 'Operations', link: '/operations/deployment' },
            { text: 'API', link: '/api/' },
            { text: 'openapi.json', link: 'https://sekaiapi.azaken.com/api/v1/openapi.json' },
        ],
        sidebar: [
            section('Guide', '/guide', [
                ['Introduction', 'introduction'],
                ['Glossary', 'glossary'],
            ]),
            section('Functional spec', '/functional', [
                ['Roles and permissions', 'roles'],
                ['Commands', 'commands'],
                ['Tasks', 'tasks'],
                ['Reminders and deadlines', 'reminders'],
                ['Strikes', 'strikes'],
                ['Requests and approvals', 'requests'],
                ['Hiatus', 'hiatus'],
                ['Profiles and cards', 'profiles'],
                ['History and analytics', 'history'],
                ["Miku's lines", 'lines'],
            ]),
            section('Architecture', '/architecture', [
                ['Overview', 'overview'],
                ['Layers', 'layers'],
                ['Data model', 'data-model'],
                ['Scheduler', 'scheduler'],
                ['Audit trail', 'audit'],
                ['Decision records', '/adr/'],
            ]),
            section('Operations', '/operations', [
                ['Deployment', 'deployment'],
                ['Staging', 'staging'],
                ['Release pipeline', 'release-pipeline'],
                ['Configuration', 'configuration'],
                ['Database', 'database'],
                ['Migrations', 'migrations'],
                ['Backups and restore', 'backups'],
                ['Observability', 'observability'],
                ['Runbooks', 'runbooks'],
                ['Pre-deploy checklist', 'pre-deploy-checklist'],
                ['Capacity', 'capacity'],
            ]),
            section('Security', '/security', [
                ['Overview', 'overview'],
                ['Access', 'access'],
            ]),
            section('Development', '/development', [
                ['Setup', 'setup'],
                ['Testing and checks', 'testing'],
                ['Contributing', 'contributing'],
            ]),
            section('API reference', '/api', [
                ['Overview', '/api/'],
                ['Members', 'members'],
                ['Tasks', 'tasks'],
                ['Analytics', 'analytics'],
                ['Me', 'me'],
                ['Docs', 'docs'],
            ]),
        ],
        outline: { level: [2, 3] },
        search: { provider: 'local' },
        socialLinks: [{ icon: 'github', link: 'https://github.com/Azaken1248/Blossoming-Sekai-s-Miku' }],
    },
});
