import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Cluster, Link, Thought, Vec3 } from '../types';
import type { UniverseLayout } from '../lib/layout';

export interface SceneCallbacks {
  onSelect: (thoughtId: string | null) => void;
  onHover?: (thoughtId: string | null) => void;
}

interface NodeVisual {
  id: string;
  group: THREE.Group;
  core: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  glow: THREE.Sprite;
  label: THREE.Sprite;
  ring: THREE.Mesh<THREE.IcosahedronGeometry, THREE.MeshBasicMaterial>;
  hit: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  current: THREE.Vector3;
  target: THREE.Vector3;
  baseScale: number;
  phase: number;
  color: THREE.Color;
}

interface LinkVisual {
  link: Link;
  line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
}

const BACKGROUND = new THREE.Color('#05070f');

function glowTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gradient.addColorStop(0.6, 'rgba(255,255,255,0.14)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function labelTexture(text: string, color: string, cluster = false): THREE.Texture {
  const width = 640;
  const height = 140;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const display = cluster ? text.toUpperCase() : text;
  const fontSize = cluster ? 40 : 42;
  ctx.font = `${cluster ? 500 : 500} ${fontSize}px "Space Grotesk", Inter, sans-serif`;
  const maxTextWidth = width - 110;
  let fitted = display;
  while (ctx.measureText(fitted).width > maxTextWidth && fitted.length > 4) {
    fitted = `${fitted.slice(0, -2)}…`;
  }
  const textWidth = ctx.measureText(fitted).width;
  const pillWidth = textWidth + (cluster ? 56 : 84);
  const x = (width - pillWidth) / 2;
  const y = (height - 76) / 2;
  ctx.beginPath();
  ctx.roundRect(x, y, pillWidth, 76, 38);
  ctx.fillStyle = cluster ? 'rgba(5,8,18,0.28)' : 'rgba(5,8,18,0.62)';
  ctx.fill();
  ctx.strokeStyle = cluster ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (!cluster) {
    ctx.beginPath();
    ctx.arc(x + 38, height / 2, 9, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 16;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.fillStyle = cluster ? 'rgba(226,232,255,0.72)' : 'rgba(240,244,255,0.96)';
  ctx.textBaseline = 'middle';
  ctx.fillText(fitted, x + (cluster ? 28 : 62), height / 2 + 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Owns everything Three.js: renderer, camera, controls, node/link visuals,
 * particles and raycasting. React state never enters the render loop; the app
 * talks to this class through the small public API below.
 */
export class UniverseScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private nodes = new Map<string, NodeVisual>();
  private links: LinkVisual[] = [];
  private clusterGroup = new THREE.Group();
  private nodeGroup = new THREE.Group();
  private linkGroup = new THREE.Group();
  private pulsePoints: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial> | null = null;
  private starfield: THREE.Points | null = null;
  private dust: THREE.Points | null = null;
  private sharedGlow: THREE.Texture;
  private coreGeometry = new THREE.SphereGeometry(1, 28, 28);
  /** Shared per-record-type geometries: distinct spatial identity, no per-node allocation. */
  private shapeGeometries: Record<string, THREE.BufferGeometry> = {
    sphere: this.coreGeometry,
    icosahedron: new THREE.IcosahedronGeometry(1.08, 0),
    cube: new THREE.BoxGeometry(1.55, 1.55, 1.55),
    octahedron: new THREE.OctahedronGeometry(1.18, 0),
    tetrahedron: new THREE.TetrahedronGeometry(1.3, 0),
    cone: new THREE.ConeGeometry(0.95, 1.9, 24),
    torus: new THREE.TorusGeometry(0.85, 0.34, 14, 32),
    dodecahedron: new THREE.DodecahedronGeometry(1.08, 0),
    ring: new THREE.TorusGeometry(0.95, 0.16, 10, 40),
  };
  private hitGeometry = new THREE.SphereGeometry(2.4, 10, 10);
  private ringGeometry = new THREE.IcosahedronGeometry(1.85, 1);
  private selectedId: string | null = null;
  private hoveredId: string | null = null;
  private connectSourceId: string | null = null;
  private highlight: Set<string> | null = null;
  private raf = 0;
  private clock = new THREE.Clock();
  private resizeObserver: ResizeObserver;
  private reducedMotion: boolean;
  private lastInteraction = performance.now();
  private cameraTween: {
    startedAt: number;
    duration: number;
    fromTarget: THREE.Vector3;
    toTarget: THREE.Vector3;
    fromPosition: THREE.Vector3;
    toPosition: THREE.Vector3;
  } | null = null;
  private pointerDown: { x: number; y: number; time: number } | null = null;
  private disposed = false;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    const smallScreen = container.clientWidth < 720;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, smallScreen ? 1.5 : 1.75));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.setAttribute('aria-label', 'Interactive 3D knowledge universe. Drag to orbit, scroll or pinch to zoom, click a node to select it.');
    container.appendChild(this.renderer.domElement);

    this.scene.background = BACKGROUND;
    this.scene.fog = new THREE.Fog(BACKGROUND, 110, 300);

    this.camera = new THREE.PerspectiveCamera(
      55,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      700,
    );
    this.camera.position.set(6, 21, this.homeDistance());

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.rotateSpeed = 0.55;
    this.controls.panSpeed = 0.8;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 6;
    this.controls.maxDistance = 170;

    this.scene.add(new THREE.AmbientLight(0x8fa8ff, 0.55));
    const key = new THREE.PointLight(0xffffff, 380, 0, 1.8);
    key.position.set(30, 42, 36);
    this.scene.add(key);
    const rim = new THREE.PointLight(0x5f7cff, 240, 0, 1.8);
    rim.position.set(-44, -18, -30);
    this.scene.add(rim);

    this.sharedGlow = glowTexture();
    this.buildAtmosphere();
    this.scene.add(this.clusterGroup, this.linkGroup, this.nodeGroup);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('wheel', this.markInteraction, { passive: true });
    canvas.addEventListener('dblclick', this.handleDoubleClick);

    this.animate();
  }

  /* ------------------------------------------------ public API */

  setData(
    thoughts: Thought[],
    links: Link[],
    layout: UniverseLayout,
    clusterById: Map<string, Cluster>,
  ): void {
    const previousPositions = new Map<string, THREE.Vector3>();
    for (const [id, node] of this.nodes) previousPositions.set(id, node.current.clone());
    this.clearGroup(this.nodeGroup);
    this.clearGroup(this.linkGroup);
    this.clearGroup(this.clusterGroup);
    this.nodes.clear();
    this.links = [];
    this.pulsePoints = null;

    // Cluster halos + names (skip the drifting shell — it has no centre).
    for (const anchor of layout.anchors) {
      if (anchor.cluster.id === 'cluster-drifting') continue;
      const color = new THREE.Color(anchor.cluster.color);
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(anchor.radius, 36, 24),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.018,
          depthWrite: false,
          side: THREE.BackSide,
        }),
      );
      halo.position.set(anchor.center.x, anchor.center.y, anchor.center.z);
      this.clusterGroup.add(halo);
      const nebula = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.sharedGlow,
          color,
          transparent: true,
          opacity: 0.1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      nebula.position.copy(halo.position);
      nebula.scale.setScalar(anchor.radius * 2.7);
      this.clusterGroup.add(nebula);
      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: labelTexture(anchor.cluster.name, anchor.cluster.color, true),
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        }),
      );
      label.scale.set(17, 3.7, 1);
      label.position.set(
        anchor.center.x,
        anchor.center.y + anchor.radius + 2.6,
        anchor.center.z,
      );
      this.clusterGroup.add(label);
    }

    for (const thought of thoughts) {
      const cluster = clusterById.get(thought.id);
      const colorHex = thought.colorHex ?? cluster?.color ?? '#8ab4ff';
      const color = new THREE.Color(colorHex);
      const targetPos = layout.positions.get(thought.id) ?? { x: 0, y: 0, z: 0 };
      const target = new THREE.Vector3(targetPos.x, targetPos.y, targetPos.z);
      const current = previousPositions.get(thought.id)?.clone() ?? target.clone();
      if (!previousPositions.has(thought.id)) {
        // New nodes bloom in from the centre of their cluster / origin.
        current.multiplyScalar(0.15);
      }
      const baseScale = 0.34 + thought.intensity * 0.11;

      const group = new THREE.Group();
      group.position.copy(current);

      const shape = thought.shape ?? 'sphere';
      const core = new THREE.Mesh(
        this.shapeGeometries[shape] ?? this.coreGeometry,
        new THREE.MeshStandardMaterial({
          color: color.clone().multiplyScalar(0.62),
          emissive: color,
          emissiveIntensity: 0.98,
          roughness: 0.28,
          metalness: 0.1,
          transparent: true,
          flatShading: shape !== 'sphere' && shape !== 'torus' && shape !== 'ring',
        }),
      );
      if (shape === 'cube') core.rotation.set(0.45, 0.65, 0.12);
      if (shape === 'torus' || shape === 'ring') core.rotation.x = Math.PI / 2.6;
      core.scale.setScalar(baseScale);
      group.add(core);

      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.sharedGlow,
          color,
          transparent: true,
          opacity: 0.52,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      glow.scale.setScalar(baseScale * 5.4);
      group.add(glow);

      const ring = new THREE.Mesh(
        this.ringGeometry,
        new THREE.MeshBasicMaterial({
          color,
          wireframe: true,
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
        }),
      );
      ring.scale.setScalar(baseScale);
      ring.visible = false;
      group.add(ring);

      const label = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: labelTexture(thought.title, colorHex),
          transparent: true,
          opacity: 0.96,
          depthWrite: false,
        }),
      );
      label.scale.set(7.4, 1.62, 1);
      label.position.y = baseScale + 1.3;
      group.add(label);

      const hit = new THREE.Mesh(
        this.hitGeometry,
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }),
      );
      hit.userData.thoughtId = thought.id;
      group.add(hit);

      this.nodeGroup.add(group);
      this.nodes.set(thought.id, {
        id: thought.id,
        group,
        core,
        glow,
        label,
        ring,
        hit,
        current,
        target,
        baseScale,
        phase: (thought.id.charCodeAt(0) % 10) * 0.63,
        color,
      });
    }

    for (const link of links) {
      const source = this.nodes.get(link.sourceId);
      const targetNode = this.nodes.get(link.targetId);
      if (!source || !targetNode) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(new Float32Array(6), 3),
      );
      const colors = new Float32Array(6);
      source.color.toArray(colors, 0);
      targetNode.color.toArray(colors, 3);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      const line = new THREE.Line(
        geometry,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.68,
          depthWrite: false,
        }),
      );
      this.linkGroup.add(line);
      this.links.push({ link, line });
    }

    if (this.links.length > 0) {
      const pulseGeometry = new THREE.BufferGeometry();
      pulseGeometry.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(new Float32Array(this.links.length * 3), 3),
      );
      this.pulsePoints = new THREE.Points(
        pulseGeometry,
        new THREE.PointsMaterial({
          map: this.sharedGlow,
          color: 0xcfe0ff,
          size: 1.5,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          sizeAttenuation: true,
        }),
      );
      this.linkGroup.add(this.pulsePoints);
    }

    this.applyVisualState();
  }

  setSelection(thoughtId: string | null): void {
    this.selectedId = thoughtId;
    this.applyVisualState();
  }

  setConnectSource(thoughtId: string | null): void {
    this.connectSourceId = thoughtId;
    this.applyVisualState();
  }

  /** Dim everything outside the highlight set; null clears the effect. */
  setHighlight(thoughtIds: Set<string> | null): void {
    this.highlight = thoughtIds;
    this.applyVisualState();
  }

  focusNode(thoughtId: string): void {
    const node = this.nodes.get(thoughtId);
    if (!node) return;
    this.tweenCamera(node.target.clone(), 18);
  }

  focusPoint(point: Vec3, radius = 10): void {
    this.tweenCamera(
      new THREE.Vector3(point.x, point.y, point.z),
      Math.max(16, radius * 2.3),
    );
  }

  resetView(): void {
    this.cameraTween = {
      startedAt: performance.now(),
      duration: this.reducedMotion ? 1 : 1100,
      fromTarget: this.controls.target.clone(),
      toTarget: new THREE.Vector3(0, 0, 0),
      fromPosition: this.camera.position.clone(),
      toPosition: new THREE.Vector3(6, 21, this.homeDistance()),
    };
    this.markInteraction();
  }

  zoomBy(factor: number): void {
    const offset = this.camera.position.clone().sub(this.controls.target);
    const distance = THREE.MathUtils.clamp(
      offset.length() * factor,
      this.controls.minDistance,
      this.controls.maxDistance,
    );
    offset.setLength(distance);
    this.cameraTween = {
      startedAt: performance.now(),
      duration: this.reducedMotion ? 1 : 450,
      fromTarget: this.controls.target.clone(),
      toTarget: this.controls.target.clone(),
      fromPosition: this.camera.position.clone(),
      toPosition: this.controls.target.clone().add(offset),
    };
    this.markInteraction();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('wheel', this.markInteraction);
    canvas.removeEventListener('dblclick', this.handleDoubleClick);
    this.controls.dispose();
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry && !this.isSharedGeometry(mesh.geometry)) {
        mesh.geometry.dispose();
      }
      const material = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((m) => this.disposeMaterial(m));
      else if (material) this.disposeMaterial(material);
    });
    for (const geometry of new Set(Object.values(this.shapeGeometries))) geometry.dispose();
    this.hitGeometry.dispose();
    this.ringGeometry.dispose();
    this.sharedGlow.dispose();
    this.renderer.dispose();
    canvas.remove();
  }

  /* ------------------------------------------------ internals */

  private isSharedGeometry(geometry: THREE.BufferGeometry): boolean {
    return geometry === this.hitGeometry || geometry === this.ringGeometry ||
      Object.values(this.shapeGeometries).includes(geometry);
  }

  private disposeMaterial(material: THREE.Material): void {
    const withMap = material as THREE.SpriteMaterial;
    if (withMap.map && withMap.map !== this.sharedGlow) withMap.map.dispose();
    material.dispose();
  }

  private clearGroup(group: THREE.Group): void {
    for (const child of [...group.children]) {
      group.remove(child);
      child.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (
          mesh.geometry && !this.isSharedGeometry(mesh.geometry)
        ) {
          mesh.geometry.dispose();
        }
        const material = mesh.material as THREE.Material | undefined;
        if (material) this.disposeMaterial(material);
      });
    }
  }

  private buildAtmosphere(): void {
    const makePoints = (
      count: number,
      radiusMin: number,
      radiusMax: number,
      size: number,
      opacity: number,
      palette: string[],
    ): THREE.Points => {
      const positions = new Float32Array(count * 3);
      const colors = new Float32Array(count * 3);
      const color = new THREE.Color();
      for (let i = 0; i < count; i += 1) {
        const theta = Math.random() * Math.PI * 2;
        const phi = Math.acos(2 * Math.random() - 1);
        const radius = radiusMin + Math.random() * (radiusMax - radiusMin);
        positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
        positions[i * 3 + 1] = radius * Math.cos(phi) * 0.72;
        positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
        color.set(palette[i % palette.length]).multiplyScalar(0.55 + Math.random() * 0.65);
        color.toArray(colors, i * 3);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return new THREE.Points(
        geometry,
        new THREE.PointsMaterial({
          map: this.sharedGlow,
          size,
          vertexColors: true,
          transparent: true,
          opacity,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          sizeAttenuation: true,
        }),
      );
    };

    this.starfield = makePoints(1500, 190, 380, 1.6, 0.9, ['#dbe7ff', '#8ab4ff', '#f2c879', '#ffffff']);
    this.dust = makePoints(550, 18, 95, 0.55, 0.5, ['#8ab4ff', '#c4a7ff', '#7de3e0']);
    this.scene.add(this.starfield, this.dust);

    const nebulaColors = ['#2b4acb', '#5b2ea6', '#0e5f6e', '#7a2e5a'];
    nebulaColors.forEach((hex, index) => {
      const sprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.sharedGlow,
          color: new THREE.Color(hex),
          transparent: true,
          opacity: 0.16,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        }),
      );
      const angle = (index / nebulaColors.length) * Math.PI * 2 + 0.7;
      sprite.position.set(Math.cos(angle) * 130, (index - 1.5) * 34, Math.sin(angle) * 130 - 60);
      sprite.scale.setScalar(190 + index * 26);
      this.scene.add(sprite);
    });
  }

  private applyVisualState(): void {
    for (const node of this.nodes.values()) {
      const dimmed = this.highlight !== null && !this.highlight.has(node.id);
      const isSelected = node.id === this.selectedId;
      const isConnectSource = node.id === this.connectSourceId;
      node.core.material.opacity = dimmed ? 0.16 : 1;
      node.core.material.emissiveIntensity = isSelected || isConnectSource ? 1.7 : 0.98;
      (node.glow.material as THREE.SpriteMaterial).opacity = dimmed
        ? 0.07
        : isSelected || isConnectSource
          ? 1
          : 0.52;
      (node.label.material as THREE.SpriteMaterial).opacity = dimmed ? 0.14 : 0.96;
      node.ring.visible = isSelected || isConnectSource || node.id === this.hoveredId;
      node.ring.material.color.set(isConnectSource ? '#f2c879' : node.color);
      node.ring.material.opacity = isConnectSource ? 0.95 : 0.6;
    }
    for (const { link, line } of this.links) {
      const touchesSelection =
        link.sourceId === this.selectedId || link.targetId === this.selectedId;
      const inHighlight =
        this.highlight === null ||
        (this.highlight.has(link.sourceId) && this.highlight.has(link.targetId));
      line.material.opacity = touchesSelection ? 0.95 : inHighlight ? 0.68 : 0.08;
    }
  }

  /** Portrait screens need to stand further back to frame the universe. */
  private homeDistance(): number {
    const aspect =
      Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight);
    return aspect >= 1 ? 72 : Math.min(165, (72 / Math.max(aspect, 0.42)) * 0.85);
  }

  private tweenCamera(target: THREE.Vector3, distance: number): void {
    if (this.camera.aspect < 1) distance *= 1.3;
    const direction = this.camera.position.clone().sub(this.controls.target);
    if (direction.lengthSq() < 0.001) direction.set(0.3, 0.35, 1);
    direction.normalize();
    this.cameraTween = {
      startedAt: performance.now(),
      duration: this.reducedMotion ? 1 : 1150,
      fromTarget: this.controls.target.clone(),
      toTarget: target,
      fromPosition: this.camera.position.clone(),
      toPosition: target.clone().add(direction.multiplyScalar(distance)),
    };
    this.markInteraction();
  }

  private markInteraction = (): void => {
    this.lastInteraction = performance.now();
    this.controls.autoRotate = false;
  };

  private pick(event: PointerEvent | MouseEvent): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(
      [...this.nodes.values()].map((node) => node.hit),
      false,
    );
    return hits.length > 0 ? (hits[0].object.userData.thoughtId as string) : null;
  }

  private handlePointerDown = (event: PointerEvent): void => {
    this.pointerDown = { x: event.clientX, y: event.clientY, time: performance.now() };
    this.cameraTween = null;
    this.markInteraction();
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (!this.pointerDown) return;
    const moved = Math.hypot(event.clientX - this.pointerDown.x, event.clientY - this.pointerDown.y);
    const elapsed = performance.now() - this.pointerDown.time;
    this.pointerDown = null;
    if (moved > 7 || elapsed > 450) return; // it was a drag, not a click
    this.callbacks.onSelect(this.pick(event));
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType !== 'mouse' || this.pointerDown) return;
    const id = this.pick(event);
    if (id !== this.hoveredId) {
      this.hoveredId = id;
      this.renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
      this.applyVisualState();
      this.callbacks.onHover?.(id);
    }
  };

  private handleDoubleClick = (event: MouseEvent): void => {
    const id = this.pick(event);
    if (id) {
      this.callbacks.onSelect(id);
      this.focusNode(id);
    }
  };

  private handleResize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.animate);
    const delta = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;
    const now = performance.now();

    // Camera tween (focus / reset / zoom buttons).
    if (this.cameraTween) {
      const t = Math.min(1, (now - this.cameraTween.startedAt) / this.cameraTween.duration);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.controls.target.lerpVectors(this.cameraTween.fromTarget, this.cameraTween.toTarget, eased);
      this.camera.position.lerpVectors(this.cameraTween.fromPosition, this.cameraTween.toPosition, eased);
      if (t >= 1) this.cameraTween = null;
    }

    // Gentle idle drift after a quiet spell (never with reduced motion).
    this.controls.autoRotate =
      !this.reducedMotion && !this.cameraTween && now - this.lastInteraction > 9000;
    this.controls.autoRotateSpeed = 0.32;
    this.controls.update();

    const positionLerp = this.reducedMotion ? 1 : 1 - Math.pow(0.0018, delta);
    for (const node of this.nodes.values()) {
      node.current.lerp(node.target, positionLerp);
      node.group.position.copy(node.current);
      const pulse = this.reducedMotion
        ? 1
        : 1 + Math.sin(elapsed * 1.6 + node.phase) * 0.06;
      const emphasis =
        node.id === this.selectedId || node.id === this.connectSourceId
          ? 1.28
          : node.id === this.hoveredId
            ? 1.16
            : 1;
      node.core.scale.setScalar(node.baseScale * pulse * emphasis);
      node.glow.scale.setScalar(node.baseScale * 5.4 * pulse * emphasis);
      if (node.ring.visible) {
        node.ring.rotation.y += delta * 0.9;
        node.ring.rotation.x += delta * 0.45;
        node.ring.scale.setScalar(node.baseScale * (1.5 + Math.sin(elapsed * 2.4) * 0.08));
      }
    }

    // Link lines + travelling pulses follow animated node positions.
    for (const { link, line } of this.links) {
      const source = this.nodes.get(link.sourceId);
      const target = this.nodes.get(link.targetId);
      if (!source || !target) continue;
      const attribute = line.geometry.getAttribute('position') as THREE.BufferAttribute;
      attribute.setXYZ(0, source.current.x, source.current.y, source.current.z);
      attribute.setXYZ(1, target.current.x, target.current.y, target.current.z);
      attribute.needsUpdate = true;
    }
    if (this.pulsePoints) {
      const attribute = this.pulsePoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      this.links.forEach(({ link }, index) => {
        const source = this.nodes.get(link.sourceId);
        const target = this.nodes.get(link.targetId);
        if (!source || !target) return;
        const t = this.reducedMotion
          ? 0.5
          : (elapsed * 0.14 + index * 0.37) % 1;
        attribute.setXYZ(
          index,
          source.current.x + (target.current.x - source.current.x) * t,
          source.current.y + (target.current.y - source.current.y) * t,
          source.current.z + (target.current.z - source.current.z) * t,
        );
      });
      attribute.needsUpdate = true;
    }

    if (!this.reducedMotion) {
      if (this.starfield) this.starfield.rotation.y += delta * 0.0045;
      if (this.dust) this.dust.rotation.y -= delta * 0.01;
      this.clusterGroup.rotation.y = Math.sin(elapsed * 0.05) * 0.01;
    }

    this.renderer.render(this.scene, this.camera);
  };
}
