const fs = require('node:fs');

const JEMALLOC_PATHS = ['/usr/lib/x86_64-linux-gnu/libjemalloc.so.2', '/usr/lib/aarch64-linux-gnu/libjemalloc.so.2'];

const JEMALLOC_CONF = 'background_thread:true,dirty_decay_ms:1000,muzzy_decay_ms:1000';

const allocatorEnv = (env = process.env, exists = fs.existsSync) => {
    if (env.MIKU_ALLOCATOR === 'system') return {};
    const found = JEMALLOC_PATHS.find((file) => exists(file));
    if (!found) return {};
    const preload = (env.LD_PRELOAD ?? '').split(/[\s:]+/).filter(Boolean);
    return {
        ...(preload.includes(found) ? {} : { LD_PRELOAD: [...preload, found].join(' ') }),
        ...(env.MALLOC_CONF ? {} : { MALLOC_CONF: JEMALLOC_CONF }),
    };
};

const allocatorName = (env) => (/libjemalloc/.test(env.LD_PRELOAD ?? '') ? 'jemalloc' : 'system');

module.exports = { JEMALLOC_CONF, JEMALLOC_PATHS, allocatorEnv, allocatorName };
