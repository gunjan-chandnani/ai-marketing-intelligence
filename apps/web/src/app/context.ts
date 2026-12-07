import { createContext, useContext } from "react";
import { useOutletContext } from "react-router-dom";
import type { ClientSummary, Me } from "@ami/shared";

export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext)!;
export const useClient = () => useOutletContext<ClientSummary>();
