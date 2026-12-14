const fs = require('node:fs');

const JEMALLOC_PATHS = ['/usr/lib/x86_64-linux-gnu/libjemalloc.so.2', '/usr/lib/aarch64-linux-gnu/libjemalloc.so.2'];

const allocatorEnv = (env = process.env, exists = fs.existsSync) => {
    if (env.MIKU_ALLOCATOR === 'system') return {};
    const found = JEMALLOC_PATHS.find((file) => exists(file));
    if (!found) return {};
    const preload = (env.LD_PRELOAD ?? '').split(/[\s:]+/).filter(Boolean);
    return preload.includes(found) ? {} : { LD_PRELOAD: [...preload, found].join(' ') };
};

const allocatorName = (env) => (/libjemalloc/.test(env.LD_PRELOAD ?? '') ? 'jemalloc' : 'system');

module.exports = { JEMALLOC_PATHS, allocatorEnv, allocatorName };
