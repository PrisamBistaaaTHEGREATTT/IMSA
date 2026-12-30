import { seededRandom, type Cluster, type Thought, type Vec3 } from '../types';

export interface ClusterAnchor {
  cluster: Cluster;
  center: Vec3;
  radius: number;
}

export interface UniverseLayout {
  positions: Map<string, Vec3>;
  anchors: ClusterAnchor[];
}

/**
 * Deterministic layout: real clusters sit on a slowly-rising spiral around the
 * origin; members orbit their cluster centre at hash-seeded offsets so the
 * universe looks identical on every reload and only rearranges when the
 * underlying grouping genuinely changes. Drifting singletons scatter on a
 * wide outer shell.
 */
export function computeLayout(thoughts: Thought[], clusters: Cluster[]): UniverseLayout {
  const positions = new Map<string, Vec3>();
  const anchors: ClusterAnchor[] = [];
  const realClusters = clusters.filter((c) => c.id !== 'cluster-drifting');
  const drifting = clusters.find((c) => c.id === 'cluster-drifting');

  realClusters.forEach((cluster, index) => {
    const angle = index * 2.39996; // golden angle — even spiral spread
    const ringRadius = realClusters.length === 1 ? 0 : 16 + index * 7;
    const center: Vec3 = {
      x: Math.cos(angle) * ringRadius,
      y: (index - (realClusters.length - 1) / 2) * 5.5,
      z: Math.sin(angle) * ringRadius,
    };
    const memberRadius = 3.2 + Math.sqrt(cluster.thoughtIds.length) * 2.0;
    anchors.push({ cluster, center, radius: memberRadius + 1.3 });

    cluster.thoughtIds.forEach((id, memberIndex) => {
      // Fibonacci-sphere placement guarantees members spread out instead of
      // clumping; the hash jitter keeps it organic and stable per thought.
      const count = cluster.thoughtIds.length;
      const yFraction = count === 1 ? 0 : 1 - (memberIndex / (count - 1)) * 2;
      const theta = memberIndex * 2.39996 + seededRandom(id, 1) * 0.9;
      const phi = Math.acos(Math.max(-1, Math.min(1, yFraction * 0.82)));
      const distance = memberRadius * (0.62 + seededRandom(id, 3) * 0.42);
      positions.set(id, {
        x: center.x + distance * Math.sin(phi) * Math.cos(theta),
        y: center.y + distance * Math.cos(phi) * 0.72,
        z: center.z + distance * Math.sin(phi) * Math.sin(theta),
      });
    });
  });

  if (drifting) {
    const shellRadius = 30 + realClusters.length * 4;
    anchors.push({
      cluster: drifting,
      center: { x: 0, y: 0, z: 0 },
      radius: shellRadius + 6,
    });
    for (const id of drifting.thoughtIds) {
      const theta = seededRandom(id, 11) * Math.PI * 2;
      const phi = Math.acos(2 * seededRandom(id, 12) - 1);
      const distance = shellRadius * (0.8 + seededRandom(id, 13) * 0.4);
      positions.set(id, {
        x: distance * Math.sin(phi) * Math.cos(theta),
        y: distance * Math.cos(phi) * 0.6,
        z: distance * Math.sin(phi) * Math.sin(theta),
      });
    }
  }

  // Safety net: any thought the clusters missed still gets a home.
  for (const thought of thoughts) {
    if (!positions.has(thought.id)) {
      positions.set(thought.id, {
        x: (seededRandom(thought.id, 21) - 0.5) * 40,
        y: (seededRandom(thought.id, 22) - 0.5) * 24,
        z: (seededRandom(thought.id, 23) - 0.5) * 40,
      });
    }
  }

  return { positions, anchors };
}
