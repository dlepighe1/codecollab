# Running CodeCollab on one VM

Caddy (HTTPS) → one or more backends → Redis, plus optional execution workers.
Host the frontend separately, for example on Vercel. All images run on x86 and ARM.

## Start

1. Install Docker on the VM. Open ports 80 and 443 only, both in the cloud console and
   in the VM's own firewall.
2. Point a DNS record for the API hostname at the VM.
3. In this folder, copy `.env.example` to `.env` and fill it in.
4. Run `docker compose up -d --build`, then check `https://<API_DOMAIN>/ready`.
5. Build the frontend with `VITE_SOCKET_URL=https://<API_DOMAIN>` and
   `VITE_HOCUSPOCUS_URL=wss://<API_DOMAIN>/collaboration`.

## Scale

| Change | How |
| --- | --- |
| Allow more people | Raise `MAX_ACTIVE_USERS`, then `docker compose up -d` |
| More backends | `docker compose up -d --scale backend=2` |
| More code runs at once | `docker compose --profile workers up -d --scale worker=3` |

Pass every `--scale` value you want each time: plain `up` returns to one of each.
Node uses about one CPU core per backend, so more backends than cores will not help.
More workers will not help once the Judge0 quota is the limit.

## When it is full

Past `MAX_ACTIVE_USERS`, new arrivals see their place in line and are let in
automatically, in order. Nobody is removed to make room, and a dropped connection keeps
its seat for 60 seconds. An idle open tab does hold a seat. `/ready` reports
`capacity: {active, waiting, max}`; a line that is often non-empty means it is time to scale.

## Back up

Everything is in the `redis-data` volume. Copy it off the VM regularly:

    docker compose exec redis redis-cli BGREWRITEAOF
    docker run --rm -v codecollab_redis-data:/data -v "$PWD":/backup alpine tar czf /backup/redis.tgz /data
