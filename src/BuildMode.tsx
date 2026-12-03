import { createContext, useContext } from "react";

/**
 * Two ways to build a page, in "Add an app" and on a page's Rebuild: Deep (a many-agent goal, selected and listed
 * first) and Quick (one research job). Each shows its price, read live, before the pay dialog opens.
 */
export type Mode = "standard" | "deep";

/** The default: Deep research. */
export const DEFAULT_MODE: Mode = "deep";
export const MODE_ORDER: readonly Mode[] = ["deep", "standard"];
export const MODE_NAMES: Record<Mode, string> = { deep: "Deep", standard: "Quick" };
export const MODE_WORDS: Record<Mode, string> = {
  deep: "a longer research run that also checks the contracts on chain",
  standard: "a single job, faster and shorter",
};

/** The Deep option's live price text, provided once by the app (a goal's priceOf, read like every other kind). */
export const DeepPrice = createContext("Reading price…");

/** `quick`: the Quick option's price text (a first page or a rebuild job, as the place offers). */
export function BuildMode({ id, mode, set, quick }: { id: string; mode: Mode; set: (m: Mode) => void; quick: string }) {
  const deep = useContext(DeepPrice);
  const prices: Record<Mode, string> = { deep, standard: quick };
  return (
    <fieldset className="build-mode">
      <legend>How to build it</legend>
      {MODE_ORDER.map((m) => (
        <label key={m} className="build-mode-opt" htmlFor={`${id}-${m}`}>
          <input id={`${id}-${m}`} type="radio" name={id} value={m} checked={mode === m} onChange={() => set(m)} />
          <span className="build-mode-text">
            <span className="build-mode-name">{MODE_NAMES[m]}</span>
            <span className="build-mode-line">{MODE_WORDS[m]}</span>
          </span>
          <span className="build-mode-price mono">{prices[m]}</span>
        </label>
      ))}
      <p className="small">{mode === "deep" ? "Research only: it builds and deploys nothing." : "One research job."} The price is read again before you pay.</p>
    </fieldset>
  );
}
