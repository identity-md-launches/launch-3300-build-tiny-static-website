/**
 * ENS names for Latest activity, charged to the same 20-request budget as the scan (revision 43). Every POST is
 * counted before it is sent, viem's transport retries are off (retryCount 0) and off-chain lookups are not followed
 * (ccipRead false), so one name costs exactly the POSTs counted here. When the budget is spent no lookup starts and
 * the row keeps the shortened address.
 */
import { createPublicClient, custom } from "viem";
import { mainnet } from "viem/chains";
import { CHAIN, RPCS } from "./config";
import { BudgetSpent, type LogBudget } from "./product";

/** A client whose every POST is charged to budget; an empty budget throws BudgetSpent before anything is sent. */
export function meteredEnsClient(budget: LogBudget, url = RPCS[0]!.url, fetchFn: typeof fetch = (...a) => fetch(...a)) {
  let id = 0;
  return createPublicClient({
    chain: CHAIN.id === mainnet.id ? CHAIN : mainnet,
    ccipRead: false,
    transport: custom(
      {
        async request({ method, params }: { method: string; params?: unknown }) {
          if (budget.left <= 0) throw new BudgetSpent();
          budget.left--;
          budget.sent++;
          const r = await fetchFn(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: params ?? [] }) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const j = (await r.json()) as { result?: unknown; error?: { message?: string; code?: number; data?: unknown } };
          if (j.error) throw Object.assign(new Error(j.error.message || "RPC error"), { code: j.error.code, data: j.error.data });
          return j.result;
        },
      },
      { retryCount: 0 },
    ),
  });
}

/** Names for the addresses, one lookup at a time, while the budget lasts. Unnamed addresses are left out. */
export async function ensNames(addresses: string[], budget: LogBudget, client = meteredEnsClient(budget)): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  for (const a of addresses) {
    if (budget.left <= 0) break;
    try {
      const n = await client.getEnsName({ address: a as `0x${string}` });
      if (n) names.set(a.toLowerCase(), n);
    } catch (e) {
      if (e instanceof BudgetSpent || (e as { cause?: unknown })?.cause instanceof BudgetSpent) break;
    }
  }
  return names;
}
