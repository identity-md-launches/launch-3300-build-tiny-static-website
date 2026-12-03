/**
 * Deep research (revision 38): the same page, written by a many-agent goal. Sent through the same Intake call to
 * goal.start@goal-start-1, price read live. The goal body accepts no tag and no outputs, so the objective's first line,
 * "Swarmpedia rec-test-1 add <subject>", is what finds it again (src/chain.ts), and its third line is the standard
 * page objective naming the current rebuild instruction file (checked like a job's, src/counts.ts).
 */
import { ACTIONS } from "../config";
import { deepBody } from "../bodies";
import type { RequestKind } from "./kind";
import type { PageInput } from "./firstPage";

export const DEEP: RequestKind<PageInput & { first?: boolean }> = {
  id: "deep",
  label: "Deep research",
  action: ACTIONS.goal,
  tagKind: "deep",
  instructions: "rebuild",
  body: (i) => deepBody(i.prior, i.subject, i.channels ?? [], i.moreChannels ?? 0, { first: i.first ?? !i.prior.files.length, leads: i.leads ?? [] }),
  price: (read) => read(ACTIONS.goal),
  // Read from the goal's result files (artifacts/page.json) or the write-up block (src/api.ts fetchGoalPage). The
  // screenshots and the logo are read when the goal lists them and their bytes match the listed sha256 (revision 42);
  // a goal without them shows its page without them. Nothing here is sent: the goal body has no outputs.
  results: [
    { name: "page", path: "artifacts/page.json", mediaType: "application/json" },
    { name: "logo", path: "artifacts/logo.png", mediaType: "image/png" },
    ...[1, 2, 3, 4].map((n) => ({ name: `shot-${n}`, path: `artifacts/shot-${n}.png`, mediaType: "image/png" })),
  ],
};
