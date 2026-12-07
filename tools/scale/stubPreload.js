import cluster from 'node:cluster';
import { createStubFetch, installStubs, stubAvatar } from './discordStub.js';

installStubs(globalThis, process, cluster.isPrimary, createStubFetch(await stubAvatar()));
