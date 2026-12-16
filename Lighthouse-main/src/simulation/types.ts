/** Deterministic gameplay simulation primitives. Distances are metres, time is seconds. */
export type EntityId = string;
export type Vec3 = { x: number; y: number; z: number };
export type NpcDisposition = 'idle' | 'travelling' | 'working' | 'trading' | 'resting' | 'distressed';

export interface SimEntity {
  id: EntityId;
  position: Vec3;
  velocity: Vec3;
  radius: number;
  massKg: number;
  isStatic?: boolean;
}

export interface NpcAgent extends SimEntity {
  kind: 'npc';
  communityId: EntityId;
  disposition: NpcDisposition;
  energy: number;       // [0, 1]
  morale: number;       // [0, 1]
  credits: number;
  inventory: Record<string, number>;
  destination?: Vec3;
  desiredWork?: string;
}

export interface PlayerEntity extends SimEntity { kind: 'player'; }
export interface Community {
  id: EntityId;
  name: string;
  treasury: number;
  population: number;
  inventory: Record<string, number>;
  market: Record<string, { price: number; demand: number; supply: number }>;
}
export interface SimulationState {
  tick: number;
  elapsedSeconds: number;
  entities: Map<EntityId, SimEntity>;
  npcs: Map<EntityId, NpcAgent>;
  communities: Map<EntityId, Community>;
}
export interface SimulationEvent {
  tick: number;
  type: 'collision' | 'npc-state' | 'trade' | 'warning';
  entityIds: EntityId[];
  detail: string;
}
