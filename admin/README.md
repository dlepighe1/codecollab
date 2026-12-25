# Admin site

A separate site for running CodeCollab: system health, users and plans, rooms, and a log
of every admin action. It uses the same backend and sign-in as the main app. It shows
room names and people, never code, file names or drawings.

## Run it locally

1. In `.env`, set `ADMIN_USER_IDS=dev-local` and keep `DEV_MODE` and `VITE_DEV_MODE` true.
2. Run `npm run server`, then `npm run dev:admin`, and open http://localhost:3010.

With Clerk keys set, sign in instead. The first visit shows your user ID to put in
`ADMIN_USER_IDS`; restart the server after changing it.

## Deploy it

1. On Vercel, add a second project from this repository with **Root Directory** `admin`.
2. Set `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_SOCKET_URL` and `VITE_DEV_MODE=false`.
3. Give it its own address, such as `admin.example.com`.
4. On the backend, add that address to `ALLOWED_ORIGINS` and your Clerk user ID to
   `ADMIN_USER_IDS`. Turn on two-step sign-in for every admin's Clerk account.

## Good to know

- Only `ADMIN_USER_IDS` on the server grants access. Every request is checked.
- Deleting an account removes the Clerk sign-in first, then rooms they host, profile,
  settings, usage and challenge work. If a step fails, delete again to finish. Files
  they wrote in other people's rooms stay with those rooms, as does the log entry (user ID only).
- Log entries are kept for about 13 months, in Redis.
- User and room lists read every key in Redis. That suits a beta; add an index before
  reaching tens of thousands of users or rooms.
