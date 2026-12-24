<!-- impeccable:product-schema 1 -->

# CodeCollab product truth

## Product

CodeCollab is a browser-based pair-programming workspace for developers who want to practice, teach, interview, or solve a small coding problem together without configuring a local environment.

## Core audience

- Students and early-career developers practicing with a peer.
- Mentors, tutors, and interviewers running short collaborative sessions.
- Small developer groups that need a disposable shared coding room, not a full repository host.

## Primary job

A user should be able to create or join a room, edit the same code with another person, run it, sketch an idea on a shared whiteboard, and ask for AI help without leaving the workspace.

## Product promises we can make

- Real-time collaborative code editing with presence and remote cursors.
- Shared file metadata and a synchronized whiteboard.
- In-browser execution for the languages configured by the deployment's execution provider.
- Host controls for joining, removal, and ending a collaborative room.
- Optional AI chat, review, and completions when OpenRouter and the user's plan permit them.
- Development mode for local evaluation without third-party authentication.

- One Two Sum challenge has server-backed drafts and judging through the configured isolated executor. Hidden checks and correctness scores are supported; generated challenges and rankings are unavailable.

## Claims we must not make yet

- Paid billing, refunds, or plan upgrades are not implemented.
- Organization administration, audit logs, enterprise security controls, and support SLAs are not implemented.
- Analytics dashboards, streaks, skill levels, rankings, and community activity are not derived from real product data.
- Reliability, latency, customer-count, hiring-outcome, or security-certification claims have not been established.
- A language is only advertised when the active executor supports and exposes it.

## Product constraints

- Production authentication uses Clerk; profile persistence can use Supabase.
- Redis is required for durable multi-process room state, quotas, and the optional execution queue. In-memory storage is development-only.
- Socket.IO Redis adapters, shared locks, and optional Hocuspocus Redis synchronization are implemented. Multi-instance rollout still requires failure and load acceptance; begin with one backend instance.
- Code execution must be isolated in Piston or Judge0 in production. The mock executor is development-only.
- The frontend and backend may be deployed to separate origins, so CORS and secure WebSocket URLs must be explicit.

## Experience principles

- Show the working mechanism instead of inventing social proof or metrics.
- The landing page may be expressive; the editor must remain calm, dense, and familiar.
- State limitations and unavailable services honestly.
- Keep the fastest path to value obvious: create a playground or collaborative room.
- Accessibility, keyboard operation, reduced motion, and small-screen recovery are release requirements.

## Primary success path

1. A visitor understands that CodeCollab is a shared coding room.
2. They sign in, or use clearly labeled development mode locally.
3. They create a playground or collaboration room.
4. They edit and run code successfully.
5. For collaboration, they share an invite and a second person joins.
6. Both users see synchronized code, presence, and whiteboard state.

## Durable brand commitments

- Name: CodeCollab.
- The product is a practical developer tool, not a game, social network, or enterprise suite.
- Copy is direct, specific, and free of hype.
- No fake testimonials, customer logos, pricing, metrics, or roadmap promises.
