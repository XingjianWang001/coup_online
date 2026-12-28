# Coding standards

Review-time rules that need judgement. Mechanical rules belong in tests, types, or CI instead.

## Tests replay real message flows

Client tests feed `reduceSession` only message sequences recorded from the real server: `packages/server/src/message-flows.test.ts` plays flows through a real `Room` and `publish()` (`packages/server/src/push.ts`) and writes what each connection received to `packages/shared/fixtures/message-flows.json`. That test fails when the server's output drifts from the fixture; check the new order, then run `pnpm fixtures` to regenerate and rerun the client tests. A case the flows don't cover gets a new step or flow there, not a hand-written sequence.

Flag a hand-written `publish()` sequence (`events`, `publicState`, `privateState`, `lobby`, `gameStarted`, `joined`) in a client test. Single messages the transport sends on its own (`error`, `left`, `tunnelUrl`, `showdownFocus`, `reaction`) may stay literal.

## Cross-file contracts live in code, not comments

A comment like "keep this in sync with X in another file" is a contract nothing enforces. Put the value in `@coup/shared` and import it on both sides, or add a test that fails when the two drift (see `REVEAL_STEPS_MS` in `packages/client/src/motion.ts`). Flag new sync comments in review.

Socket input enters the server only through `parseClientIntent`. Room and engine code takes typed intents and checks game rules, never field shapes; a new `as` on client-supplied data is a review finding.

## State for one decision ends with that decision

Client state that holds only for the decision, step or group on screen, such as folded, pressed or expanded, is cleared as soon as that decision ends. Don't keep it and compare it with a key that can come back: tutorial step numbers repeat when a tutorial restarts, log group ids start again from 0 in each game, and `controlKey` in `RoomView.tsx` repeats while you wait. For your own decisions `controlKey` ends with the server's deadline, which changes only when a new decision opens, so it never comes back (#225): key decision state on it, and don't build a second key for your decisions without the deadline. Otherwise clear the state when the key changes (`RoomView.tsx` `collapsedKey`), or keep it in the session so `joined` and `gameStarted` reset it (`continuedStep`, #141).

Flag new state that is set from such a key and that only a user action clears.
