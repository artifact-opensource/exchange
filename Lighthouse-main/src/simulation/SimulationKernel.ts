import type { SimulationEvent, SimulationState } from './types';
import { integrateEntity, resolveSphereCollisions } from './physics';
import { updateNpc } from './agents';

export const DEFAULT_FIXED_STEP_SECONDS = 1 / 30;
export const MAX_STEPS_PER_ADVANCE = 8;

/** Fixed-step deterministic simulation kernel. Rendering may run at any frame rate; call advance()
 * with wall-clock delta and consume events separately from the render loop. */
export class SimulationKernel {
  readonly state: SimulationState;
  private accumulator = 0;
  readonly fixedStep: number;
  constructor(state: SimulationState, fixedStep = DEFAULT_FIXED_STEP_SECONDS) {
    if (!Number.isFinite(fixedStep) || fixedStep <= 0) throw new Error('fixedStep must be > 0');
    this.state = state;
    this.fixedStep = fixedStep;
  }
  advance(realDeltaSeconds: number): SimulationEvent[] {
    if (!Number.isFinite(realDeltaSeconds) || realDeltaSeconds < 0) throw new Error('delta must be finite and non-negative');
    this.accumulator += Math.min(realDeltaSeconds, 1);
    const events: SimulationEvent[] = [];
    let steps = 0;
    while (this.accumulator >= this.fixedStep && steps < MAX_STEPS_PER_ADVANCE) {
      events.push(...this.step());
      this.accumulator -= this.fixedStep;
      steps++;
    }
    // Prevent a spiral of death after a suspended/background tab.
    if (steps === MAX_STEPS_PER_ADVANCE && this.accumulator > this.fixedStep * MAX_STEPS_PER_ADVANCE) this.accumulator = 0;
    return events;
  }
  step(): SimulationEvent[] {
    const s = this.state;
    s.tick++;
    s.elapsedSeconds += this.fixedStep;
    const events: SimulationEvent[] = [];
    for (const npc of s.npcs.values()) {
      const event = updateNpc(npc, s, this.fixedStep);
      if (event) events.push(event);
    }
    for (const entity of s.entities.values()) integrateEntity(entity, this.fixedStep);
    for (const npc of s.npcs.values()) integrateEntity(npc, this.fixedStep);
    for (const [a, b] of resolveSphereCollisions([...s.entities.values(), ...s.npcs.values()])) {
      events.push({ tick: s.tick, type: 'collision', entityIds: [a, b], detail: 'Sphere contact resolved' });
    }
    return events;
  }
}
