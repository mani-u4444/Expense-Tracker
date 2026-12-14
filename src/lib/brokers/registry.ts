import "server-only";
import type { BrokerAdapter, BrokerId } from "./types";
import { upstoxAdapter } from "./adapters/upstox";
import { zerodhaAdapter } from "./adapters/zerodha";
import { angelOneAdapter } from "./adapters/angelone";
import { fyersAdapter } from "./adapters/fyers";
import { dhanAdapter } from "./adapters/dhan";

const ADAPTERS: Record<BrokerId, BrokerAdapter> = {
  upstox: upstoxAdapter,
  zerodha: zerodhaAdapter,
  angelone: angelOneAdapter,
  fyers: fyersAdapter,
  dhan: dhanAdapter,
};

export function getBrokerAdapter(id: BrokerId): BrokerAdapter {
  const adapter = ADAPTERS[id];
  if (!adapter) throw new Error(`Unsupported broker adapter: ${id}`);
  return adapter;
}
