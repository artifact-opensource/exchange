import type { SimEntity, Vec3 } from './types';

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
const length = (v: Vec3) => Math.hypot(v.x, v.y, v.z);
const addScaled = (p: Vec3, v: Vec3, dt: number): Vec3 => ({ x: p.x + v.x * dt, y: p.y + v.y * dt, z: p.z + v.z * dt });

/** Semi-implicit Euler integration with a fixed timestep. Game-scale movement is deliberately
 * separate from the astronomical N-body solver and its light-year coordinate conventions. */
export function integrateEntity(entity: SimEntity, dt: number): void {
  if (entity.isStatic) return;
  entity.position = addScaled(entity.position, entity.velocity, dt);
}

/** Sphere contact resolution. This is a stable gameplay broad-phase primitive, not a substitute
 * for mesh-level collision or relativistic astrophysical interactions. */
export function resolveSphereCollisions(entities: Iterable<SimEntity>, restitution = 0.15): Array<[string, string]> {
  const list = [...entities];
  const contacts: Array<[string, string]> = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i], b = list[j];
    const dx = b.position.x - a.position.x, dy = b.position.y - a.position.y, dz = b.position.z - a.position.z;
    const d = Math.hypot(dx, dy, dz), minD = Math.max(0, a.radius) + Math.max(0, b.radius);
    if (d >= minD || minD <= 0) continue;
    contacts.push([a.id, b.id]);
    const nx = d > 1e-9 ? dx / d : 1, ny = d > 1e-9 ? dy / d : 0, nz = d > 1e-9 ? dz / d : 0;
    const invA = a.isStatic ? 0 : 1 / Math.max(a.massKg, 1e-6);
    const invB = b.isStatic ? 0 : 1 / Math.max(b.massKg, 1e-6);
    const invSum = invA + invB;
    if (invSum === 0) continue;
    const penetration = minD - d;
    a.position = { x: a.position.x - nx * penetration * invA / invSum, y: a.position.y - ny * penetration * invA / invSum, z: a.position.z - nz * penetration * invA / invSum };
    b.position = { x: b.position.x + nx * penetration * invB / invSum, y: b.position.y + ny * penetration * invB / invSum, z: b.position.z + nz * penetration * invB / invSum };
    const rvx = b.velocity.x - a.velocity.x, rvy = b.velocity.y - a.velocity.y, rvz = b.velocity.z - a.velocity.z;
    const along = rvx * nx + rvy * ny + rvz * nz;
    if (along >= 0) continue;
    const impulse = -(1 + restitution) * along / invSum;
    if (!a.isStatic) a.velocity = { x: a.velocity.x - impulse * invA * nx, y: a.velocity.y - impulse * invA * ny, z: a.velocity.z - impulse * invA * nz };
    if (!b.isStatic) b.velocity = { x: b.velocity.x + impulse * invB * nx, y: b.velocity.y + impulse * invB * ny, z: b.velocity.z + impulse * invB * nz };
  }
  return contacts;
}

export function seekVelocity(from: Vec3, to: Vec3, speed: number): Vec3 {
  const delta = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
  const n = length(delta);
  return n < 1e-8 ? ZERO : { x: delta.x / n * speed, y: delta.y / n * speed, z: delta.z / n * speed };
}
