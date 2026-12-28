import { validateDeployment } from './deployment-config.mjs';
try { process.loadEnvFile(); } catch (error) { if (error.code !== 'ENOENT') throw error; }
const scope = process.argv.find(arg => arg.startsWith('--scope='))?.split('=')[1] || 'all';
if (!['all', 'client', 'admin', 'server'].includes(scope)) throw new Error('Use --scope=all, client, admin, or server');
const errors = validateDeployment(process.env, scope);
for (const error of errors) console.error(`FAIL: ${error}`);
if (!errors.length) console.log(`Production ${scope} configuration passed. Run verify:deployment and complete real-account acceptance.`);
if (process.env.EXECUTOR === 'disabled') console.log('INFO: Showcase Run and challenge judging are disabled.');
if (!process.env.OPENROUTER_API_KEY) console.log('INFO: Production AI is disabled.');
process.exitCode = errors.length ? 1 : 0;
