// Shared by release checks and the server boot guard; errors never include values.
export function validateDeployment(env, scope = 'all') {
    const errors = [];
    const requireValue = name => { if (!env[name]?.trim()) errors.push(`${name} is required`); };
    const publicUrl = (name, value, protocol, originOnly = false) => {
        try {
            const url = new URL(value);
            if (url.protocol !== protocol || url.username || url.password || url.search || url.hash ||
                /^(localhost|127\..*|0\.0\.0\.0|\[::1\])$/.test(url.hostname) || url.hostname.includes('*') ||
                (originOnly && url.origin !== value)) throw new Error();
        } catch { errors.push(`${name} must be an explicit public ${protocol.slice(0, -1).toUpperCase()} ${originOnly ? 'origin' : 'URL'}`); }
    };
    if (scope === 'all' || scope === 'server') {
        for (const name of ['CLERK_SECRET_KEY', 'REDIS_URL', 'ALLOWED_ORIGINS']) requireValue(name);
        if (env.DEV_MODE !== 'false') errors.push('DEV_MODE must be false');
        for (const name of ['ALLOW_IN_MEMORY_STORE', 'ALLOW_MOCK_EXECUTOR', 'QUOTA_FAIL_OPEN']) {
            if (env[name] === 'true') errors.push(`${name} must not be true`);
        }
        for (const origin of (env.ALLOWED_ORIGINS || '').split(',')) publicUrl('ALLOWED_ORIGINS', origin.trim(), 'https:', true);
        try { if (!['redis:', 'rediss:'].includes(new URL(env.REDIS_URL).protocol)) throw new Error(); }
        catch { errors.push('REDIS_URL must be a Redis TCP URL'); }
        for (const name of ['MAX_ACTIVE_USERS', 'TRUST_PROXY_HOPS']) {
            if (env[name] && !/^\d+$/.test(env[name])) errors.push(`${name} must be a whole number`);
        }
        const mode = env.DEPLOYMENT_MODE || 'full';
        if (!['full', 'showcase'].includes(mode)) errors.push('DEPLOYMENT_MODE must be full or showcase');
        const executor = env.EXECUTOR;
        if (!['piston', 'judge0', 'disabled'].includes(executor)) errors.push('EXECUTOR must be piston, judge0, or disabled');
        if (executor === 'disabled' && mode !== 'showcase') errors.push('Disabled execution requires DEPLOYMENT_MODE=showcase');
        if (executor === 'disabled' && env.EXEC_WORKER === 'true') errors.push('Disabled execution cannot use EXEC_WORKER');
        if (executor === 'piston') requireValue('PISTON_API_URL');
        if (executor === 'judge0') requireValue('JUDGE0_API_URL');
        if (env.PROFILE_STORAGE && !['redis', 'supabase'].includes(env.PROFILE_STORAGE)) errors.push('PROFILE_STORAGE must be redis or supabase');
        if (env.PROFILE_STORAGE !== 'redis') {
            const url = env.SUPABASE_URL;
            const key = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
            if (!!url !== !!key || (env.PROFILE_STORAGE === 'supabase' && !url) || (env.VITE_SUPABASE_URL && !url)) errors.push('Configure both server Supabase credentials or select PROFILE_STORAGE=redis');
        }
    }
    if (scope !== 'server') {
        requireValue('VITE_CLERK_PUBLISHABLE_KEY');
        if (env.VITE_DEV_MODE !== 'false') errors.push('VITE_DEV_MODE must be false');
        publicUrl('VITE_SOCKET_URL', env.VITE_SOCKET_URL, 'https:', true);
        if (scope !== 'admin' && env.VITE_HOCUSPOCUS_URL) publicUrl('VITE_HOCUSPOCUS_URL', env.VITE_HOCUSPOCUS_URL, 'wss:');
        if (scope !== 'admin' && env.VITE_ENABLE_WHITEBOARD !== 'false') requireValue('VITE_TLDRAW_LICENSE_KEY');
    }
    return [...new Set(errors)];
}
