# One-Click Invite Links — Design

**Date:** 2026-07-16
**Status:** Approved (design), pending spec review
**Author:** brainstormed with Claude

## Problem

Getting into a Collab room is harder than it should be. To invite someone today, the
host opens the in-room invite modal, which shows only the bare **Session ID** with a
Copy button. The invitee then has to sign in, navigate to the dashboard, open the
Collab choice modal, open the Join modal, and paste the code. Worse, the app uses
`HashRouter` and `ProtectedRoute` sends any logged-out visitor to `/` (the landing
page) **with no memory of where they were headed** — so pasting a room URL to someone
who isn't signed in loses the room entirely after they log in.

We want a genuine **one-click invite link**: a URL the host can share that drops the
recipient straight into the room, signing them in first if needed, then running the
existing join/approval flow unchanged.

This is approach "A" from brainstorming (deep-link + return-path preservation). Short
opaque/expiring tokens (approach "B") are a deliberate future follow-up, not part of
this work.

## Goals

- A host can copy a working invite **link** (not just a code) from inside a room.
- Clicking the link while signed in goes straight into the room.
- Clicking the link while signed out signs the user in and then returns them to that
  exact room — fixing the lost-return-path bug for all deep links, not just invites.
- The manual join box also accepts a pasted full invite URL, not only a bare code.

## Non-Goals

- Expiring, revocable, or opaque invite tokens (approach B; future work).
- Changing the host-approval / waiting / denial flow, which already works.
- Fixing the pre-existing quirk where deep-linking to a *deleted* room makes the
  visitor the host of a fresh empty room. Unrelated to invite links; tracked separately.

## Architecture

Three small, independently testable units plus wiring. No server changes — this is
entirely client-side routing and UI, reusing the existing socket join/approval path.

### Unit 1 — `returnPath` helper (new module)

**What it does:** persists and retrieves the internal path a logged-out user was trying
to reach, across a full-page auth redirect.

**Interface:**
- `saveReturnPath(path: string): void` — stores `path` in `sessionStorage`.
- `consumeReturnPath(): string | null` — reads, clears, and returns the stored path, or
  `null` if none/invalid.

**Depends on:** `sessionStorage` only.

**Why sessionStorage (not router `state`):** Clerk's OAuth sign-in performs a full-page
redirect, which discards in-memory React Router `state`. `sessionStorage` survives the
round trip and is cleared on tab close.

**Safety:** `consumeReturnPath` returns a value **only if** it is an internal path that
starts with `/room/`. Any other value (absolute URL, `//host`, arbitrary path) is
discarded and treated as absent, preventing an open-redirect via a tampered
`sessionStorage` entry.

### Unit 2 — `buildInviteUrl` helper (new pure function)

**What it does:** builds the HashRouter-correct absolute invite URL for a room.

**Interface:** `buildInviteUrl(roomType: string, roomId: string): string`
→ `` `${location.origin}${location.pathname}#/room/${type}/${roomId}` `` where `type` is
the lowercased room type (e.g. `collab`).

**Depends on:** `window.location` (origin + pathname). Pure with respect to its inputs.

### Unit 3 — `extractRoomId` helper (new pure function)

**What it does:** normalizes user input in the join box into a room id.

**Interface:** `extractRoomId(input: string): string`
- If `input` contains a `#/room/:type/:id` hash segment, return `:id`.
- Otherwise return `input` trimmed (treated as a bare code).
- Tolerates trailing slashes and surrounding whitespace.

**Depends on:** nothing (pure string parsing).

### Wiring

- **`src/App.tsx`**
  - `ProtectedRoute`: before `<Navigate to="/" />`, call `saveReturnPath(location path)`
    for the current in-hash location (via `useLocation`).
  - New `PostLoginRedirect` component mounted inside the router: an effect keyed on
    `isAuthenticated` that, when auth becomes true, calls `consumeReturnPath()` and, if
    it returns a path, `navigate(path, { replace: true })`. Placed so it runs regardless
    of which route Clerk lands the user on after sign-in. One extra client-side
    transition (e.g. `/dashboard` → room) is acceptable.
- **`src/features/workspace/WorkspaceLayout.tsx`**: pass `roomType={mode}` into
  `<InviteModal />`.
- **`src/features/workspace/participants/InviteModal.tsx`**: accept `roomType`; compute
  `buildInviteUrl(roomType, roomId)`; lead with the full **link** in a read-only field +
  Copy button; keep the raw Session ID as a secondary copy; keep the security note.
- **`src/features/dashboard/Dashboard.tsx` / `JoinSessionModal`**: run join-box input
  through `extractRoomId(...)` before `checkRoomExists` / navigation.

## Data Flow

**Logged-out invitee clicks a link:**
1. Router matches `/room/collab/ID` → `ProtectedRoute` sees not authenticated →
   `saveReturnPath('/room/collab/ID')` → `<Navigate to="/">`.
2. `/` renders the landing page; user signs in (Clerk full-page redirect, or in-app dev
   login).
3. Auth becomes true → `PostLoginRedirect` effect calls `consumeReturnPath()` →
   `/room/collab/ID` → `navigate` there.
4. `ProtectedRoute` now authenticated → `RoomPage` → existing socket join/approval flow
   runs unchanged.

**Signed-in invitee clicks a link:** straight to step 4.

**Host shares:** opens invite modal → copies the full link (Unit 2).

**Manual join with a pasted link:** join box → `extractRoomId` → existing check/navigate.

## Error Handling

- **Clipboard unavailable** (insecure context / older browser): `navigator.clipboard`
  may be absent. Copy falls back to selecting the field text (or `execCommand('copy')`);
  worst case the link remains visible and selectable for manual copy. No thrown errors.
- **Tampered / stale `returnPath`:** sanitized on consume (must start with `/room/`);
  otherwise ignored.
- **Deep link to a nonexistent/expired room:** handled by the existing join flow; no new
  handling here (see Non-Goals for the known host-of-empty-room quirk).

## Testing

Unit tests (pure functions — high value, low cost):
- `buildInviteUrl`: correct hash URL for a given type/id; lowercases the type.
- `extractRoomId`: bare code; full hash URL; trailing slash; surrounding whitespace;
  garbage input falls back to the trimmed string.
- `returnPath`: `save` then `consume` round-trips; second `consume` returns `null`
  (cleared); a non-`/room/` value is rejected (open-redirect guard).

Manual / driven verification:
- Logged-out deep-link round trip returns the user to the exact room after sign-in.
- Copy button yields a link that opens the correct room.
- Pasting a full invite URL into the join box joins the right room.

## Rollout

Pure additive client change, no migrations, no server/schema changes. Shippable behind
no flag; the only behavioral change to existing flows is that logged-out deep links now
return correctly (strictly better) and the invite modal shows a link (superset of the
old code display).
