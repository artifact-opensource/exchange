import type { Community, SimulationEvent } from './types';

export interface TradeOrder { buyerId: string; sellerId: string; good: string; quantity: number; unitPrice?: number; }

/** Atomic, validated community-to-community settlement. Returns no partial mutations on failure. */
export function settleTrade(communities: Map<string, Community>, order: TradeOrder, tick: number): SimulationEvent {
  const buyer = communities.get(order.buyerId), seller = communities.get(order.sellerId);
  const fail = (reason: string): SimulationEvent => ({ tick, type: 'warning', entityIds: [order.buyerId, order.sellerId], detail: `Trade rejected: ${reason}` });
  if (!buyer || !seller || buyer.id === seller.id) return fail('invalid buyer or seller');
  if (!Number.isFinite(order.quantity) || order.quantity <= 0) return fail('quantity must be positive');
  const market = seller.market[order.good] ?? buyer.market[order.good];
  const price = order.unitPrice ?? market?.price;
  if (!Number.isFinite(price) || (price as number) < 0) return fail('no valid market price');
  const total = (price as number) * order.quantity;
  if ((seller.inventory[order.good] ?? 0) < order.quantity) return fail('seller stock is insufficient');
  if (buyer.treasury < total) return fail('buyer treasury is insufficient');
  buyer.treasury -= total; seller.treasury += total;
  buyer.inventory[order.good] = (buyer.inventory[order.good] ?? 0) + order.quantity;
  seller.inventory[order.good] -= order.quantity;
  const buyerMarket = buyer.market[order.good];
  if (buyerMarket) { buyerMarket.demand = Math.max(0, buyerMarket.demand - order.quantity); buyerMarket.supply += order.quantity; }
  const sellerMarket = seller.market[order.good];
  if (sellerMarket) sellerMarket.supply = Math.max(0, sellerMarket.supply - order.quantity);
  return { tick, type: 'trade', entityIds: [buyer.id, seller.id], detail: `${order.quantity} ${order.good} settled at ${price} credits/unit (${total} total)` };
}
