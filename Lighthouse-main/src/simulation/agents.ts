import type { NpcAgent, SimulationEvent, SimulationState, Vec3 } from './types';
import { seekVelocity } from './physics';

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x-b.x, a.y-b.y, a.z-b.z);

/** Deterministic needs-driven NPC policy. No LLM is required for baseline autonomy. */
export function updateNpc(agent: NpcAgent, state: SimulationState, dt: number): SimulationEvent | null {
  const previous = agent.disposition;
  agent.energy = clamp01(agent.energy - dt * 0.0007);
  agent.morale = clamp01(agent.morale + (agent.energy > 0.35 ? 1 : -1) * dt * 0.00008);
  if (agent.energy < 0.18) {
    agent.disposition = 'resting';
    agent.velocity = { x: 0, y: 0, z: 0 };
  } else if (agent.destination) {
    agent.disposition = 'travelling';
    agent.velocity = seekVelocity(agent.position, agent.destination, 3.5);
    if (distance(agent.position, agent.destination) < 1.5) {
      agent.position = { ...agent.destination };
      agent.destination = undefined;
      agent.disposition = 'working';
      agent.energy = clamp01(agent.energy + 0.04);
    }
  } else {
    agent.disposition = agent.desiredWork ? 'working' : 'idle';
    agent.velocity = { x: 0, y: 0, z: 0 };
    if (agent.disposition === 'working') agent.energy = clamp01(agent.energy + dt * 0.00035);
  }
  if (!state.communities.has(agent.communityId)) return { tick: state.tick, type: 'warning', entityIds: [agent.id], detail: `NPC references missing community ${agent.communityId}` };
  return previous === agent.disposition ? null : { tick: state.tick, type: 'npc-state', entityIds: [agent.id], detail: `${previous} -> ${agent.disposition}` };
}
