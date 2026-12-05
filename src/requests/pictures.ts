/**
 * Pictures (revision 47): the existing single job (job.open), limited to pictures: up to four real screenshots and the
 * logo, each listed with its sha256 in artifacts/pictures.json. Tag kind "pictures"; no instruction file. The newest
 * pictures job's images are shown on the page whatever research run wrote its text (src/research.ts newestPictures).
 */
import { ACTIONS } from "../config";
import { PICTURES_OUTPUTS, picturesBody } from "../research";
import type { RequestKind } from "./kind";

export const PICTURES: RequestKind<{ subject: string }> = {
  id: "pictures",
  label: "Add pictures",
  action: ACTIONS.research,
  tagKind: "pictures",
  body: (i) => picturesBody(i.subject),
  price: (read) => read(ACTIONS.research),
  results: PICTURES_OUTPUTS,
};
