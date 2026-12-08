import { createContext, useContext } from "react";
import { useOutletContext } from "react-router-dom";
import type { ClientSummary, Me } from "@ami/shared";

export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;
export const useClient = () => useOutletContext<ClientSummary>();

/** The AI that will write for this client, or why rule-based text is used instead. */
export function useClientAi() {
  const { ai } = useMe();
  const client = useClient();
  if (!ai) return { name: null, why: "No AI provider is configured" };
  if (ai.sampleOnly && !client.isDemo) return { name: null, why: `Real client data is not sent to ${ai.name}` };
  return { name: ai.name, why: "" };
}
