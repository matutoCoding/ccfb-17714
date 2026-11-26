import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Project } from '../domain/types';
import { buildLayout, type TileKind, type TileLayout } from '../roof/layout';
import { computeMetrics, surfacePoint } from '../roof/model';
import {
  createCapGeometry,
  createCoverGeometry,
  createDripGeometry,
  createPanGeometry,
  createRafterGeometry
} from './geometries';

export interface ViewerStats {
  fps: number;
  calls: number;
  triangles: number;
  instances: number;
}

const TILE_KINDS: TileKind[] = ['pan', 'cover', 'cap', 'drip', 'rafter'];

export class RoofViewer {
  readonly host: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private resizeObserver: ResizeObserver;
  private frameId = 0;
  private disposed = false;

  private world = new THREE.Group();
  private buildingGroup = new THREE.Group();
  private tileGroup = new THREE.Group();
  private ridgeGroup = new THREE.Group();
  private scanGroup = new THREE.Group();
  private roofDeck?: THREE.Mesh;
  private scanPoints?: THREE.Points;

  private layout?: TileLayout;
  private project?: Project;
  private tileMeshes = {} as Record<TileKind, THREE.InstancedMesh | undefined>;
  private sharedGeometries: Record<TileKind, THREE.BufferGeometry>;
  private tileMaterial: THREE.MeshPhysicalMaterial;
  private woodMaterial: THREE.MeshStandardMaterial;

  private frames = 0;
  private lastFpsTime = performance.now();
  private lowFpsStreak = 0;
  private pixelRatioCap = Math.min(window.devicePixelRatio || 1, 1.5);
  onStats?: (stats: ViewerStats) => void;

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false
    });
    this.renderer.setPixelRatio(this.pixelRatioCap);
    this.renderer.setSize(host.clientWidth || 800, host.clientHeight || 600, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    host.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(48, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 180);
    this.camera.position.set(12.5, 9.2, 14.5);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 55;
    this.controls.target.set(0, 3.1, 0);

    this.scene.background = new THREE.Color(0xe8eef0);
    this.scene.fog = new THREE.Fog(0xe8eef0, 34, 78);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.setupLightsAndGround();

    this.sharedGeometries = {
      pan: createPanGeometry(),
      cover: createCoverGeometry(),
      cap: createCapGeometry(),
      drip: createDripGeometry(),
      rafter: createRafterGeometry()
    };
    this.tileMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.43,
      metalness: 0.025,
      clearcoat: 0.7,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.05,
      side: THREE.DoubleSide
    });
    this.woodMaterial = new THREE.MeshStandardMaterial({ color: 0x6e4b34, roughness: 0.78 });

    this.world.add(this.buildingGroup, this.tileGroup, this.ridgeGroup, this.scanGroup);
    this.scene.add(this.world);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.animate();
  }

  private setupLightsAndGround() {
    const hemi = new THREE.HemisphereLight(0xeaf6ff, 0x777064, 1.35);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d2, 2.6);
    sun.position.set(9, 17, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -16;
    sun.shadow.camera.right = 16;
    sun.shadow.camera.top = 16;
    sun.shadow.camera.bottom = -16;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 45;
    sun.shadow.bias = -0.00035;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0xbfd8ff, 0.55);
    fill.position.set(-10, 8, -9);
    this.scene.add(fill);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 90),
      new THREE.MeshStandardMaterial({ color: 0xc7d0c8, roughness: 0.96 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const grid = new THREE.GridHelper(48, 48, 0x7d8b82, 0xaab5ad);
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.28;
    grid.position.y = 0.006;
    this.scene.add(grid);
  }

  private resize() {
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setProject(project: Project) {
    this.project = project;
    this.layout = buildLayout(project);
    this.tileMaterial.clearcoat = project.tile.glaze;
    this.tileMaterial.roughness = THREE.MathUtils.lerp(0.58, 0.28, project.tile.glaze);
    this.tileMaterial.needsUpdate = true;

    this.clearBuilding();
    this.clearTiles();
    this.buildArchitecture();
    this.buildDeck();
    this.buildRidges();
    this.buildInstancedTiles();
    this.setDay(this.layout.totalDays);
  }

  getLayout() {
    return this.layout;
  }

  private clearBuilding() {
    this.buildingGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    this.buildingGroup.clear();
    this.ridgeGroup.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    this.ridgeGroup.clear();
  }

  private clearTiles() {
    for (const kind of TILE_KINDS) {
      const mesh = this.tileMeshes[kind];
      if (mesh) {
        this.tileGroup.remove(mesh);
        mesh.dispose();
        this.tileMeshes[kind] = undefined;
      }
    }
  }

  private buildArchitecture() {
    const p = this.project!;
    const m = this.layout!.metrics;
    const b = p.building;
    const eaveBaseY = b.platformHeight + b.eaveHeight;
    const roofGroup = new THREE.Group();
    roofGroup.name = 'roof-coordinate-group';
    roofGroup.position.y = eaveBaseY;
    this.world.add(roofGroup);
    // roofGroup 需要在重建时随 buildingGroup 一起清理；直接挂到 buildingGroup。
    this.world.remove(roofGroup);
    this.buildingGroup.add(roofGroup);

    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x9b9a90, roughness: 0.92 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd8c8a7, roughness: 0.86 });
    const redMat = new THREE.MeshStandardMaterial({ color: 0x7c3f2d, roughness: 0.58 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x302820, roughness: 0.7 });

    const platform = new THREE.Mesh(new THREE.BoxGeometry(m.width + 1.4, b.platformHeight, m.depth + 1.4), stoneMat);
    platform.position.y = b.platformHeight / 2;
    platform.receiveShadow = true;
    platform.castShadow = true;
    this.buildingGroup.add(platform);

    const step = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 0.9), stoneMat);
    step.position.set(0, 0.11, m.depth / 2 + 0.95);
    step.castShadow = true;
    step.receiveShadow = true;
    this.buildingGroup.add(step);

    const wallH = b.eaveHeight * 0.72;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(m.width * 0.9, wallH, m.depth * 0.72), wallMat);
    wall.position.y = b.platformHeight + wallH / 2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    this.buildingGroup.add(wall);

    const xs = [-m.width / 2];
    let acc = -m.width / 2;
    b.bayWidths.forEach((w) => {
      acc += w;
      xs.push(acc);
    });
    const columnGeo = new THREE.CylinderGeometry(0.13, 0.17, b.eaveHeight, 14);
    for (const x of xs) {
      for (const z of [-m.depth / 2, m.depth / 2]) {
        const col = new THREE.Mesh(columnGeo, redMat);
        col.position.set(x, b.platformHeight + b.eaveHeight / 2, z);
        col.castShadow = true;
        this.buildingGroup.add(col);
      }
    }
    for (const sx of [-1, 1]) {
      for (const z of [-m.depth * 0.24, m.depth * 0.24]) {
        const col = new THREE.Mesh(columnGeo, redMat);
        col.position.set(sx * m.width / 2, b.platformHeight + b.eaveHeight / 2, z);
        col.castShadow = true;
        this.buildingGroup.add(col);
      }
    }

    const beamF = new THREE.Mesh(new THREE.BoxGeometry(m.width + 0.55, 0.28, 0.24), redMat);
    beamF.position.set(0, b.platformHeight + b.eaveHeight - 0.18, m.depth / 2);
    this.buildingGroup.add(beamF);
    const beamB = beamF.clone();
    beamB.position.z = -m.depth / 2;
    this.buildingGroup.add(beamB);
    for (const sx of [-1, 1]) {
      const beamS = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, m.depth + 0.55), redMat);
      beamS.position.set(sx * m.width / 2, b.platformHeight + b.eaveHeight - 0.18, 0);
      this.buildingGroup.add(beamS);
    }

    const door = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.45, 0.08), darkMat);
    door.position.set(0, b.platformHeight + 1.23, m.depth * 0.36 + 0.045);
    this.buildingGroup.add(door);
    for (const x of [-2.65, 2.65]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.45, 1.35, 0.07), redMat);
      win.position.set(x, b.platformHeight + 1.85, m.depth * 0.36 + 0.05);
      this.buildingGroup.add(win);
      const inner = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.08, 0.08), darkMat);
      inner.position.set(x, b.platformHeight + 1.85, m.depth * 0.36 + 0.09);
      this.buildingGroup.add(inner);
    }

    // 硬山/歇山的山面示意。
    if (b.roofForm !== 'wudian') {
      const panelMat = new THREE.MeshStandardMaterial({
        color: b.roofForm === 'hard' ? 0xcfc2a2 : 0x8f4634,
        roughness: 0.82,
        side: THREE.DoubleSide
      });
      const x = b.roofForm === 'hard' ? m.width / 2 + 0.03 : m.ridgeHalf - 0.08;
      const halfZ = b.roofForm === 'hard' ? m.depth / 2 : 1.35;
      const baseY = b.roofForm === 'hard' ? -b.eaveHeight + 0.2 : m.ridgeHeight - 1.55;
      const peakY = m.ridgeHeight - 0.08;
      for (const sx of [-1, 1]) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(
            [
              sx * x, baseY, -halfZ,
              sx * x, baseY, halfZ,
              sx * x, peakY, 0
            ],
            3
          )
        );
        geo.setIndex([0, 1, 2]);
        geo.computeVertexNormals();
        const panel = new THREE.Mesh(geo, panelMat);
        roofGroup.add(panel);
      }
    }
  }

  private buildDeck() {
    const p = this.project!;
    const m = this.layout!.metrics;
    const eaveBaseY = p.building.platformHeight + p.building.eaveHeight;
    const group = new THREE.Group();
    group.position.y = eaveBaseY;
    group.name = 'deck-group';
    this.buildingGroup.add(group);

    const nx = 84;
    const nz = 60;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let iz = 0; iz <= nz; iz++) {
      const z = -m.halfD + (2 * m.halfD * iz) / nz;
      for (let ix = 0; ix <= nx; ix++) {
        const x = -m.halfW + (2 * m.halfW * ix) / nx;
        const pt = surfacePoint(p, m, x, z, new THREE.Vector3());
        positions.push(pt.x, pt.y - 0.035, pt.z);
        uvs.push(ix / nx, iz / nz);
      }
    }
    for (let iz = 0; iz < nz; iz++) {
      for (let ix = 0; ix < nx; ix++) {
        const a = iz * (nx + 1) + ix;
        const b = a + 1;
        const c = a + nx + 1;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x39434a,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    this.roofDeck = new THREE.Mesh(geo, mat);
    this.roofDeck.receiveShadow = true;
    group.add(this.roofDeck);

    // tileGroup 与脊组使用同一檐口高度。
    this.tileGroup.position.y = eaveBaseY;
    this.ridgeGroup.position.y = eaveBaseY;
    this.scanGroup.position.y = eaveBaseY;
  }

  private buildRidges() {
    const p = this.project!;
    const layout = this.layout!;
    const m = layout.metrics;
    const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x46515a, roughness: 0.48, metalness: 0.04 });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x5c3928, roughness: 0.72 });

    const main = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, m.ridgeHalf * 2 + 0.42, 18), ridgeMat);
    main.rotation.z = Math.PI / 2;
    main.position.set(0, m.ridgeHeight + 0.17, 0);
    main.castShadow = true;
    this.ridgeGroup.add(main);

    for (const sx of [-1, 1]) {
      const ornament = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 10), ridgeMat);
      ornament.position.set(sx * (m.ridgeHalf + 0.18), m.ridgeHeight + 0.2, 0);
      this.ridgeGroup.add(ornament);
    }

    layout.hipCurves.forEach((curve) => {
      const ridgeCurve = new THREE.CatmullRomCurve3(curve.points.map((pt) => pt.clone().add(new THREE.Vector3(0, 0.1, 0))));
      const tube = new THREE.Mesh(new THREE.TubeGeometry(ridgeCurve, 36, 0.105, 8, false), ridgeMat);
      tube.castShadow = true;
      this.ridgeGroup.add(tube);

      const beamCurve = new THREE.CatmullRomCurve3(curve.points.map((pt) => pt.clone().add(new THREE.Vector3(0, -0.13, 0))));
      const beam = new THREE.Mesh(new THREE.TubeGeometry(beamCurve, 36, 0.15, 8, false), beamMat);
      beam.castShadow = true;
      this.ridgeGroup.add(beam);
    });
  }

  private buildInstancedTiles() {
    const layout = this.layout!;
    (Object.keys(layout.items) as TileKind[]).forEach((kind) => {
      const items = layout.items[kind];
      if (!items.length) return;
      const material = kind === 'rafter' ? this.woodMaterial : this.tileMaterial;
      const mesh = new THREE.InstancedMesh(this.sharedGeometries[kind], material, items.length);
      mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      items.forEach((item, i) => {
        mesh.setMatrixAt(i, item.matrix);
        if (kind !== 'rafter') mesh.setColorAt(i, item.color);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      mesh.count = items.length;
      this.tileGroup.add(mesh);
      this.tileMeshes[kind] = mesh;
    });
  }

  setDay(day: number) {
    if (!this.layout || !this.project) return;
    for (const kind of TILE_KINDS) {
      const mesh = this.tileMeshes[kind];
      const items = this.layout.items[kind];
      if (!mesh) continue;
      let lo = 0;
      let hi = items.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (items[mid].day <= day) lo = mid + 1;
        else hi = mid;
      }
      mesh.count = lo;
    }
    if (this.roofDeck) this.roofDeck.visible = day >= 1;
    const ridgeStart = this.project.schedule.baseDays + this.layout.tileDays + 1;
    this.ridgeGroup.visible = day >= ridgeStart - 0.5;
  }

  setScan(positions: Float32Array | null, colors?: Float32Array, offset: [number, number, number] = [0, 0, 0]) {
    if (this.scanPoints) {
      this.scanGroup.remove(this.scanPoints);
      this.scanPoints.geometry.dispose();
      this.scanPoints = undefined;
    }
    if (!positions) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    if (colors) geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.045,
      vertexColors: true,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.92
    });
    this.scanPoints = new THREE.Points(geo, mat);
    this.scanGroup.add(this.scanPoints);
    this.setScanOffset(offset);
  }

  setScanColors(colors: Float32Array) {
    if (!this.scanPoints) return;
    this.scanPoints.geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  setScanOffset(offset: [number, number, number]) {
    this.scanGroup.position.set(0, (this.project?.building.platformHeight ?? 0) + (this.project?.building.eaveHeight ?? 0), 0);
    if (this.scanPoints) this.scanPoints.position.set(offset[0], offset[1], offset[2]);
  }

  setScanVisible(visible: boolean) {
    this.scanGroup.visible = visible;
  }

  setPointSize(size: number) {
    if (this.scanPoints) (this.scanPoints.material as THREE.PointsMaterial).size = size;
  }

  setCameraView(view: 'perspective' | 'front' | 'top') {
    const eaveY = (this.project?.building.platformHeight ?? 0) + (this.project?.building.eaveHeight ?? 4);
    const target = new THREE.Vector3(0, eaveY + 2.1, 0);
    this.controls.target.copy(target);
    if (view === 'front') this.camera.position.set(0, eaveY + 2.8, 19);
    if (view === 'top') this.camera.position.set(0.01, eaveY + 22, 0.01);
    if (view === 'perspective') this.camera.position.set(12.5, eaveY + 5.4, 14.5);
    this.camera.lookAt(target);
    this.controls.update();
  }

  private animate = () => {
    if (this.disposed) return;
    this.frameId = requestAnimationFrame(this.animate);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);

    this.frames++;
    const now = performance.now();
    if (now - this.lastFpsTime >= 700) {
      const fps = (this.frames * 1000) / (now - this.lastFpsTime);
      this.frames = 0;
      this.lastFpsTime = now;
      const instances = this.layout
        ? TILE_KINDS.reduce((sum, k) => sum + this.layout!.items[k].length, 0)
        : 0;
      this.onStats?.({
        fps: Math.round(fps),
        calls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
        instances
      });
      if (fps < 45 && this.pixelRatioCap > 1) {
        this.lowFpsStreak++;
        if (this.lowFpsStreak >= 2) {
          this.pixelRatioCap = Math.max(1, this.pixelRatioCap - 0.25);
          this.renderer.setPixelRatio(this.pixelRatioCap);
          this.lowFpsStreak = 0;
        }
      } else {
        this.lowFpsStreak = 0;
      }
    }
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    Object.values(this.sharedGeometries).forEach((g) => g.dispose());
    this.tileMaterial.dispose();
    this.woodMaterial.dispose();
  }
}
