# Gameplay Simulation Foundation

## Purpose

This module establishes a deterministic game-scale simulation boundary alongside Lighthouse's existing astronomical renderer and orbital solver. Astronomical positions may span many orders of magnitude; character movement, settlements, collision radii, inventories, and credits must use a separate local/world coordinate convention.

## Modules

- `src/simulation/types.ts`: entity, NPC, community, event, and world-state contracts.
- `src/simulation/physics.ts`: fixed-step entity integration, sphere contact resolution, and seek velocity.
- `src/simulation/agents.ts`: baseline needs-driven NPC policy.
- `src/simulation/economy.ts`: validated atomic settlement between community inventories and treasuries.
- `src/simulation/SimulationKernel.ts`: fixed-step orchestration and bounded catch-up.

## Runtime contract

Create one `SimulationKernel` for a simulation shard/world instance. Feed it elapsed wall-clock seconds from the host loop. The kernel advances at 30 Hz by default and returns domain events. Rendering should interpolate between authoritative simulation snapshots; it must not mutate authoritative state. For multiplayer or server authority, move kernel ownership to a server process and replicate snapshots/events to clients.

## Current limitations

This is a foundation, not a complete game implementation. It currently has no player-input adapter, navmesh/pathfinding, mesh/terrain collision, gravity wells, orbital docking, NPC memory/planning, social graphs, production recipes, price discovery, logistics scheduling, diplomacy, combat, save/load, replication, or UI integration. Sphere collision is O(n²) and intended for small local groups only. Large populations require spatial partitioning (grid, BVH, or hierarchical spatial hash) and server-side simulation sharding.

## Required integration sequence

1. Add a player controller that maps keyboard/touch/gamepad input to velocity/acceleration commands.
2. Connect `SimulationKernel` to a fixed-step clock in the application lifecycle, with render interpolation.
3. Add spatial hashing and collision layers before increasing entity counts.
4. Replace direct NPC steering with navmesh/path planning and persistent agent goals/memory.
5. Add production chains, market clearing, route capacity, transport costs, and time-delayed logistics.
6. Persist authoritative state and event logs; add deterministic replay tests.
7. Build UI panels for NPC inspection, settlement management, market prices, and trade routes.

## Safety invariants

- Reject non-finite or negative time deltas.
- Reject trades with invalid participants, quantities, prices, stock, or funds before mutating state.
- Keep game-scale movement separate from astrophysical N-body coordinates and units.
- Treat client rendering as presentation, not authority, for economy or persistent world state.
