/**
 * Publish (or update) the `replies-off` label definition on the labeler
 * account, so subscribers can choose Hide / Warn / Show in the Bluesky app.
 *
 * Run AFTER `npx @skyware/labeler setup` has pointed the account's DID
 * document at your labeler URL.
 *
 *   LABELER_IDENTIFIER=you-labeler.bsky.social LABELER_PASSWORD=xxxx-xxxx-xxxx-xxxx npm run declare
 */
import { declareLabeler } from "@skyware/labeler/scripts";
import { LABEL } from "../src/gate.js";

const identifier = process.env.LABELER_IDENTIFIER;
const password = process.env.LABELER_PASSWORD;
if (!identifier || !password) {
  console.error("Set LABELER_IDENTIFIER (handle or DID) and LABELER_PASSWORD (an app password works).");
  process.exit(1);
}

await declareLabeler(
  { identifier, password, pds: process.env.LABELER_PDS || undefined },
  [
    {
      identifier: LABEL,
      severity: "inform",
      blurs: "content",
      defaultSetting: "hide",
      adultOnly: false,
      locales: [
        {
          lang: "en",
          name: "Replies off",
          description: "The author turned replies off on this post: nobody can reply to it.",
        },
      ],
    },
  ],
  true,
);
console.log(`Declared label "${LABEL}" on ${identifier}.`);
