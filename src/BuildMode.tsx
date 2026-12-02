/**
 * Two ways to build a page (revision 38), in the first-page dialog and on Rebuild: Standard (one agent, today's job,
 * the default) and Deep (a many-agent goal). Each price is read live before the pay dialog opens.
 */
export type Mode = "standard" | "deep";

export const MODE_WORDS: Record<Mode, string> = {
  standard: "Standard: one agent, about 15 minutes",
  deep: "Deep: many agents, about an hour",
};

export function BuildMode({ id, mode, set }: { id: string; mode: Mode; set: (m: Mode) => void }) {
  return (
    <fieldset className="build-mode">
      <legend>How to build it</legend>
      {(["standard", "deep"] as const).map((m) => (
        <label key={m} className="build-mode-opt" htmlFor={`${id}-${m}`}>
          <input id={`${id}-${m}`} type="radio" name={id} value={m} checked={mode === m} onChange={() => set(m)} />
          <span>{MODE_WORDS[m]}</span>
        </label>
      ))}
      {mode === "deep" && <p className="small">Research only: the goal builds and deploys nothing. Its price is read before you pay.</p>}
    </fieldset>
  );
}
