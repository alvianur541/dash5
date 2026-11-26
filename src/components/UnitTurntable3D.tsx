import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type TouchEvent } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const MODEL_URL = '/unit-models/zx200-5g.glb';
const FALLBACK_IMG = '/unit-models/zx200-2.webp';
const INITIAL_YAW_DEG = 328;
const CAMERA_ELEV_RAD = THREE.MathUtils.degToRad(10);
const CAMERA_FOV = 27;

const HIDDEN_NODES = new Set([
  'gnss_antenna_l',
  'gnss_antenna_r',
  'gnss_mast_l',
  'gnss_mast_r',
  'signal_bar',
  'signal_blue',
  'signal_green',
  'signal_red',
  'signal_amber',
  'counterweight_chevrons_k',
  'counterweight_chevrons_y',
  'boom_labels_k',
  'boom_labels_y',
]);

const ZX200_RIG = {
  links: { house: 'body_link', boom: 'boom_link', stick: 'arm_link', bucket: 'bucket_link' },
  cylinders: {
    boom: { head: ['house', 0.686, 0.247] as const, rod: ['boom', 1.776, 2.249] as const, mesh: [0.3425, 0.9395] as const, length: 2.73 },
    arm: { head: ['boom', 2.276, 2.789] as const, rod: ['stick', -0.778, -0.367] as const, mesh: [0.9486, 0.3165] as const, length: 1.7 },
    bucket: { head: ['stick', -0.248, 0.733] as const, rod: null, mesh: [0.6761, 0.7368] as const, length: 2.16 },
  },
  guide: ['stick', 1.577, 1.878] as const,
  side: ['bucket', -0.328, 0.548] as const,
  guideLen: 0.561,
  sideLen: 0.583,
  linkMesh: {
    side: [[0, 0], [-0.328, 0.482]] as const,
    guide: [[0, 0], [-0.338, -0.448]] as const,
  },
};

function normDeg(d: number): number {
  const r = d % 360;
  return r < 0 ? r + 360 : r;
}

function solveZx200Linkage(root: THREE.Object3D, byName: Record<string, THREE.Object3D>) {
  const body = byName[ZX200_RIG.links.house];
  if (!body || !byName.boom_barrel) return;

  for (const name of ['boom_barrel', 'boom_rod', 'arm_barrel', 'arm_rod', 'bucket_barrel', 'bucket_rod', 'side_link', 'guide_link']) {
    if (byName[name]) byName[name].visible = true;
  }

  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
  const toHouse: Record<string, THREE.Matrix4> = {};
  for (const [k, n] of Object.entries(ZX200_RIG.links)) {
    const obj = byName[n];
    if (!obj) return;
    toHouse[k] = new THREE.Matrix4().multiplyMatrices(inv, obj.matrixWorld);
  }

  const point = ([link, x, z]: readonly [string, number, number]) =>
    new THREE.Vector3(x, 0, z).applyMatrix4(toHouse[link]);

  const Y = new THREE.Vector3(0, 1, 0);
  const frame = (p0: THREE.Vector3, p1: THREE.Vector3, dir: readonly [number, number]) => {
    const u = p1.clone().sub(p0).normalize();
    const w = Y.clone().addScaledVector(u, -Y.dot(u)).normalize();
    const world = new THREE.Matrix4().makeBasis(u, w, u.clone().cross(w));
    const d = new THREE.Vector3(dir[0], 0, dir[1]).normalize();
    const local = new THREE.Matrix4().makeBasis(d, Y, d.clone().cross(Y));
    return new THREE.Matrix4().multiplyMatrices(world, local.transpose());
  };

  const place = (name: string, rh: THREE.Matrix4, ph: THREE.Vector3) => {
    const node = byName[name];
    if (!node || !node.parent) return;
    const tmp = rh.clone().setPosition(ph);
    const houseToParent = new THREE.Matrix4().copy(node.parent.matrixWorld).invert().multiply(body.matrixWorld);
    node.matrix.multiplyMatrices(houseToParent, tmp);
    node.matrix.decompose(node.position, node.quaternion, node.scale);
  };

  const pts: Record<string, THREE.Vector3> = {};
  for (const [name, c] of Object.entries(ZX200_RIG.cylinders)) {
    pts[name + '_head'] = point(c.head);
    if (c.rod) pts[name + '_rod'] = point(c.rod);
  }

  const g = point(ZX200_RIG.guide);
  const k = point(ZX200_RIG.side);
  const d = Math.hypot(k.x - g.x, k.z - g.z);
  const a = (ZX200_RIG.guideLen ** 2 - ZX200_RIG.sideLen ** 2 + d ** 2) / (2 * d);
  const h = Math.sqrt(Math.max(ZX200_RIG.guideLen ** 2 - a ** 2, 0));
  const ux = (k.x - g.x) / d;
  const uz = (k.z - g.z) / d;
  pts.bucket_rod = new THREE.Vector3(g.x + a * ux - h * uz, g.y, g.z + a * uz + h * ux);

  for (const [name, c] of Object.entries(ZX200_RIG.cylinders)) {
    const head = pts[name + '_head'];
    const rod = pts[name + '_rod'];
    const rc = frame(head, rod, c.mesh);
    const len = rod.distanceTo(head);
    place(name + '_barrel', rc, head);
    place(name + '_rod', rc, head.clone().lerp(rod, (len - c.length) / len));
  }

  const links: Array<[string, readonly [readonly [number, number], readonly [number, number]], [THREE.Vector3, THREE.Vector3]]> = [
    ['side', ZX200_RIG.linkMesh.side, [pts.bucket_rod, k]],
    ['guide', ZX200_RIG.linkMesh.guide, [g, pts.bucket_rod]],
  ];
  for (const [name, [p0a, p1a], [a0, a1]] of links) {
    const rl = frame(a0, a1, [p1a[0] - p0a[0], p1a[1] - p0a[1]]);
    place(name + '_link', rl, a0.clone().sub(new THREE.Vector3(p0a[0], 0, p0a[1]).applyMatrix4(rl)));
  }
  root.updateMatrixWorld(true);
}

function makeHitachiTexture(text: string): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 224;
  const ctx = cv.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 142px "Plus Jakarta Sans", "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cv.width / 2, cv.height / 2 + 4);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function orientDecal(mesh: THREE.Mesh, u: THREE.Vector3, v: THREE.Vector3, n: THREE.Vector3) {
  const m = new THREE.Matrix4().makeBasis(u.clone().normalize(), v.clone().normalize(), n.clone().normalize());
  mesh.quaternion.setFromRotationMatrix(m);
}

function attachHitachiDecals(byName: Record<string, THREE.Object3D>): THREE.Texture[] {
  const textures: THREE.Texture[] = [];
  const tex = makeHitachiTexture('HITACHI');
  textures.push(tex);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const boom = byName.boom_link;
  if (boom) {
    const geom = new THREE.PlaneGeometry(1.34, 0.29);
    const slope = 0.123;
    const up = new THREE.Vector3(-slope, 0, 1);

    const rightDecal = new THREE.Mesh(geom, mat);
    rightDecal.position.set(3.26, -0.237, 2.835);
    orientDecal(rightDecal, new THREE.Vector3(1, 0, slope), up, new THREE.Vector3(0, -1, 0));
    boom.add(rightDecal);

    const leftDecal = new THREE.Mesh(geom, mat);
    leftDecal.position.set(3.26, 0.237, 2.835);
    orientDecal(leftDecal, new THREE.Vector3(-1, 0, -slope), up, new THREE.Vector3(0, 1, 0));
    boom.add(leftDecal);
  }

  const body = byName.body_link;
  if (body) {
    const segs = 24;
    const radius = 2.382;
    const cx = -0.355;
    const halfArc = 0.3;
    const h = 0.3;
    const zMid = 0.5;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const theta = -halfArc + u * 2 * halfArc;
      const x = cx - radius * Math.cos(theta);
      const y = -radius * Math.sin(theta);
      positions.push(x, y, zMid + h / 2);
      uvs.push(u, 1);
      positions.push(x, y, zMid - h / 2);
      uvs.push(u, 0);
      if (i < segs) {
        const k = i * 2;
        indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
    const cwGeo = new THREE.BufferGeometry();
    cwGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    cwGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    cwGeo.setIndex(indices);
    cwGeo.computeVertexNormals();
    const cwDecal = new THREE.Mesh(cwGeo, mat);
    body.add(cwDecal);
  }

  return textures;
}

function tuneMaterials(root: THREE.Object3D) {
  root.traverse(obj => {
    if (HIDDEN_NODES.has(obj.name)) {
      obj.visible = false;
      return;
    }
    if (!(obj instanceof THREE.Mesh)) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach(mat => {
      if (!(mat instanceof THREE.MeshStandardMaterial)) return;
      const n = mat.name;
      if (n === 'paint_orange') {
        mat.color.set('#FF7A22');
        mat.roughness = 0.34;
        mat.metalness = 0.08;
        mat.envMapIntensity = 1.0;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 0.62;
          mat.clearcoatRoughness = 0.16;
        }
      } else if (n === 'paint_cab_grey') {
        mat.color.set('#444B56');
        mat.roughness = 0.38;
        mat.metalness = 0.24;
        mat.envMapIntensity = 1.25;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 0.45;
          mat.clearcoatRoughness = 0.16;
        }
      } else if (n === 'paint_graphite') {
        mat.color.set('#3E4550');
        mat.roughness = 0.42;
        mat.metalness = 0.3;
        mat.envMapIntensity = 1.25;
      } else if (n === 'glass_tinted') {
        mat.color.set('#16242E');
        mat.roughness = 0.04;
        mat.metalness = 0.22;
        mat.opacity = 0.62;
        mat.transparent = true;
        mat.depthWrite = false;
        mat.envMapIntensity = 2.5;
        if (mat instanceof THREE.MeshPhysicalMaterial) {
          mat.clearcoat = 1.0;
          mat.clearcoatRoughness = 0.02;
        }
      } else if (n === 'chrome_rod') {
        mat.color.set('#F2F6FA');
        mat.metalness = 1.0;
        mat.roughness = 0.04;
        mat.envMapIntensity = 2.1;
      } else if (n === 'track_steel' || n === 'steel_frame' || n === 'wear_steel') {
        mat.color.set('#848E9B');
        mat.roughness = 0.4;
        mat.metalness = 0.56;
        mat.envMapIntensity = 1.5;
      } else if (n === 'bucket_steel') {
        mat.color.set('#B4BECB');
        mat.roughness = 0.36;
        mat.metalness = 0.42;
        mat.envMapIntensity = 1.7;
      } else if (n === 'rubber_black' || n === 'plastic_black') {
        mat.envMapIntensity = 1.2;
      }
      mat.needsUpdate = true;
    });
  });
}

function poseShowroom(byName: Record<string, THREE.Object3D>) {
  const setRelAngle = (nodeName: string, rad: number) => {
    const node = byName[nodeName];
    const j = node?.userData?.urdf_joint as { axis_local?: [number, number, number] } | undefined;
    if (!node || !j?.axis_local) return;
    const axis = new THREE.Vector3(...j.axis_local).normalize();
    node.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(axis, rad));
  };
  setRelAngle('boom_link', -0.5);
  setRelAngle('arm_link', 1.92);
  setRelAngle('bucket_link', 0.9);
}

export default function UnitTurntable3D() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const stateRef = useRef({
    yaw: THREE.MathUtils.degToRad(INITIAL_YAW_DEG),
    vel: 0,
    dragging: false,
    lineDrag: false,
    lineMoved: false,
    lineStartX: 0,
    lastX: 0,
    autoSpin: false,
  });

  const [autoSpin, setAutoSpin] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [displayDeg, setDisplayDeg] = useState(INITIAL_YAW_DEG);

  const toggleSpin = useCallback(() => {
    setAutoSpin(prev => {
      const next = !prev;
      stateRef.current.autoSpin = next;
      if (next) stateRef.current.vel = 0;
      return next;
    });
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;

    let active = true;
    let rafId = 0;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setFailed(true);
      return;
    }

    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.85;

    const hemi = new THREE.HemisphereLight(0xf0f5ff, 0x262b34, 0.42);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e8, 2.05);
    keyLight.position.set(10, 14, 7);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc8dcff, 0.72);
    fillLight.position.set(-11, 5, 8);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 1.55);
    rimLight.position.set(-4, 9, -12);
    scene.add(rimLight);

    const underFill = new THREE.DirectionalLight(0x8fa4c2, 0.32);
    underFill.position.set(2, -7, 7);
    scene.add(underFill);

    const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 920 / 510, 0.1, 120);
    const pivot = new THREE.Group();
    scene.add(pivot);

    let orbitRadius = 12.5;
    let loadedRoot: THREE.Object3D | null = null;
    let extraTextures: THREE.Texture[] = [];

    const updateSize = () => {
      const w = Math.max(1, stage.clientWidth);
      const h = Math.max(1, stage.clientHeight);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    updateSize();

    const ro = new ResizeObserver(updateSize);
    ro.observe(stage);

    const loader = new GLTFLoader();
    loader.load(
      MODEL_URL,
      gltf => {
        if (!active) return;
        const root = gltf.scene;
        loadedRoot = root;
        root.traverse(o => {
          if (o.userData?.free_part) o.visible = false;
        });

        const byName: Record<string, THREE.Object3D> = {};
        root.traverse(o => {
          if (o.name && !byName[o.name]) byName[o.name] = o;
        });

        poseShowroom(byName);
        solveZx200Linkage(root, byName);
        tuneMaterials(root);
        extraTextures = attachHitachiDecals(byName);

        root.updateMatrixWorld(true);
        const box = new THREE.Box3();
        root.traverse(o => {
          if (o instanceof THREE.Mesh && o.visible) {
            box.expandByObject(o);
          }
        });
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const trackObj = byName.track_link;
        if (trackObj) {
          const trackBox = new THREE.Box3().setFromObject(trackObj);
          const trackCenter = trackBox.getCenter(new THREE.Vector3());
          center.x = trackCenter.x * 0.35 + center.x * 0.65;
          center.z = trackCenter.z * 0.35 + center.z * 0.65;
        }
        root.position.sub(center);
        pivot.add(root);
        pivot.rotation.y = stateRef.current.yaw;

        const maxHoriz = Math.max(
          Math.hypot(box.max.x - center.x, box.max.z - center.z),
          Math.hypot(box.min.x - center.x, box.max.z - center.z),
          Math.hypot(box.max.x - center.x, box.min.z - center.z),
          Math.hypot(box.min.x - center.x, box.min.z - center.z),
        );
        const halfH = size.y * 0.5;
        const vFovRad = THREE.MathUtils.degToRad(CAMERA_FOV);
        const distForH = halfH / Math.tan(vFovRad / 2);
        const hFovRad = 2 * Math.atan(Math.tan(vFovRad / 2) * (920 / 510));
        const distForW = maxHoriz / Math.tan(hFovRad / 2);
        orbitRadius = Math.max(distForH * 1.2, distForW * 1.06);

        camera.position.set(
          0,
          orbitRadius * Math.sin(CAMERA_ELEV_RAD),
          orbitRadius * Math.cos(CAMERA_ELEV_RAD),
        );
        camera.lookAt(0, -size.y * 0.055, 0);
        renderer.render(scene, camera);
        setReady(true);
      },
      undefined,
      () => {
        if (active) setFailed(true);
      },
    );

    let lastTime = performance.now();
    let lastShownDeg = INITIAL_YAW_DEG;

    const tick = (now: number) => {
      if (!active) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const s = stateRef.current;
      if (s.autoSpin && !s.dragging && !s.lineDrag) {
        s.yaw += THREE.MathUtils.degToRad(34) * dt;
      } else if (!s.dragging && !s.lineDrag && Math.abs(s.vel) > 0.0004) {
        s.yaw += s.vel * dt;
        s.vel *= Math.pow(0.04, dt);
        if (Math.abs(s.vel) < 0.002) s.vel = 0;
      }

      pivot.rotation.y = s.yaw;
      if (loadedRoot) renderer.render(scene, camera);

      const deg = normDeg(THREE.MathUtils.radToDeg(s.yaw));
      if (dotRef.current) {
        const t = deg / 360;
        const omt = 1 - t;
        const dx = omt * omt * 16 + 2 * omt * t * 120 + t * t * 224;
        const dy = omt * omt * 6 + 2 * omt * t * 18 + t * t * 6;
        dotRef.current.setAttribute('cx', dx.toFixed(1));
        dotRef.current.setAttribute('cy', dy.toFixed(1));
        dotRef.current.setAttribute('opacity', Math.abs(dx - 120) < 22 ? '0' : '0.92');
      }

      const rounded = Math.round(deg) % 360;
      if (rounded !== lastShownDeg) {
        lastShownDeg = rounded;
        setDisplayDeg(rounded);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      extraTextures.forEach(t => t.dispose());
      if (loadedRoot) {
        loadedRoot.traverse(o => {
          if (o instanceof THREE.Mesh) {
            o.geometry?.dispose();
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            mats.forEach(m => {
              if (!m) return;
              for (const val of Object.values(m)) {
                if (val instanceof THREE.Texture) val.dispose();
              }
              m.dispose();
            });
          }
        });
      }
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  const onPointerDown = useCallback((e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();
    const s = stateRef.current;
    s.dragging = true;
    s.lastX = e.clientX;
    s.vel = 0;
    if (s.autoSpin) {
      s.autoSpin = false;
      setAutoSpin(false);
    }
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const onPointerMove = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (!s.dragging) return;
    e.stopPropagation();
    const dx = e.clientX - s.lastX;
    s.lastX = e.clientX;
    const width = Math.max(200, stageRef.current?.clientWidth ?? 460);
    const delta = (dx / width) * Math.PI * 2.15;
    s.yaw += delta;
    s.vel = delta * 38;
  }, []);

  const endDrag = useCallback((e: PointerEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (!s.dragging) return;
    e.stopPropagation();
    s.dragging = false;
  }, []);

  const onLineDown = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const s = stateRef.current;
    s.lineDrag = true;
    s.lineMoved = false;
    s.lineStartX = e.clientX;
    s.lastX = e.clientX;
    s.vel = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);

  const onLineMove = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const s = stateRef.current;
    if (!s.lineDrag) return;
    e.stopPropagation();
    const dx = e.clientX - s.lastX;
    if (Math.abs(e.clientX - s.lineStartX) > 4) {
      s.lineMoved = true;
      if (s.autoSpin) {
        s.autoSpin = false;
        setAutoSpin(false);
      }
    }
    s.lastX = e.clientX;
    if (s.lineMoved) {
      const width = Math.max(160, e.currentTarget.clientWidth || 240);
      s.yaw += (dx / width) * Math.PI * 2;
    }
  }, []);

  const onLineUp = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const s = stateRef.current;
    if (!s.lineDrag) return;
    e.stopPropagation();
    s.lineDrag = false;
  }, []);

  const onLineClick = useCallback(() => {
    if (stateRef.current.lineMoved) {
      stateRef.current.lineMoved = false;
      return;
    }
    toggleSpin();
  }, [toggleSpin]);

  const stopTouch = useCallback((e: TouchEvent<HTMLElement>) => {
    e.stopPropagation();
  }, []);

  const onKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    const s = stateRef.current;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      if (s.autoSpin) {
        s.autoSpin = false;
        setAutoSpin(false);
      }
      s.vel = (e.key === 'ArrowRight' ? 1 : -1) * 1.4;
    } else if (e.key === ' ') {
      e.preventDefault();
      toggleSpin();
    }
  }, [toggleSpin]);

  if (failed) {
    return (
      <div className="unit-turntable">
        <img className="unit-icon" src={FALLBACK_IMG} alt="" draggable={false} width={224} height={168} />
      </div>
    );
  }

  return (
    <div className="unit-turntable" onTouchStart={stopTouch} onTouchEnd={stopTouch}>
      <div
        ref={stageRef}
        className="unit-turntable-stage"
        role="slider"
        tabIndex={0}
        aria-label="Putar tampilan 3D 360 derajat ZX200-5G"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={displayDeg}
        aria-valuetext={`${displayDeg} derajat`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
      >
        <img
          className={ready ? 'unit-turntable-fallback is-hidden' : 'unit-turntable-fallback'}
          src={FALLBACK_IMG}
          alt=""
          draggable={false}
          width={920}
          height={510}
        />
        <canvas
          ref={canvasRef}
          className={ready ? 'unit-turntable-canvas is-ready' : 'unit-turntable-canvas'}
          aria-hidden="true"
        />
      </div>
      <button
        type="button"
        className={autoSpin ? 'unit-turntable-line is-spinning' : 'unit-turntable-line'}
        onPointerDown={onLineDown}
        onPointerMove={onLineMove}
        onPointerUp={onLineUp}
        onPointerCancel={onLineUp}
        onClick={onLineClick}
        aria-pressed={autoSpin}
        aria-label={autoSpin ? 'Hentikan putaran 360 derajat' : 'Putar 360 derajat otomatis atau geser garis'}
      >
        <svg viewBox="0 0 240 20" fill="none" aria-hidden="true">
          <path d="M 16 6 Q 58 13.5 96 14.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M 144 14.8 Q 182 13.5 224 6" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          <path d="M 21 3.6 L 15.2 6 L 20.2 9.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M 219 3.6 L 224.8 6 L 219.8 9.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
          <circle ref={dotRef} cx="50" cy="10.2" r="2.2" fill="var(--accent-main)" opacity="0.92" />
        </svg>
        <span className="unit-turntable-deg">360°</span>
      </button>
    </div>
  );
}
