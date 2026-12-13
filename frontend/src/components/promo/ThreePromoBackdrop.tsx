import { useEffect, useRef } from 'react';
import * as THREE from 'three';

interface ThreePromoBackdropProps {
  sceneId: number;
  isPlaying: boolean;
}

interface ScenePalette {
  primary: number;
  secondary: number;
  accent: number;
  fog: number;
  gridColor: number;
  camPos: [number, number, number];
  speed: number;
}

const SCENE_PALETTES: Record<number, ScenePalette> = {
  1: {
    primary: 0x3b82f6,
    secondary: 0x22d3ee,
    accent: 0x34d399,
    fog: 0x050914,
    gridColor: 0x1e3a8a,
    camPos: [0, 1.8, 12.5],
    speed: 1.0,
  },
  2: {
    primary: 0x06b6d4,
    secondary: 0x38bdf8,
    accent: 0x10b981,
    fog: 0x040b18,
    gridColor: 0x0e7490,
    camPos: [1.6, 2.6, 11.2],
    speed: 1.35,
  },
  3: {
    primary: 0x10b981,
    secondary: 0x2dd4bf,
    accent: 0x3b82f6,
    fog: 0x041013,
    gridColor: 0x065f46,
    camPos: [-1.4, 3.3, 12.0],
    speed: 0.95,
  },
  4: {
    primary: 0xf59e0b,
    secondary: 0x10b981,
    accent: 0x60a5fa,
    fog: 0x090b16,
    gridColor: 0x92400e,
    camPos: [0, 2.2, 11.8],
    speed: 1.1,
  },
  5: {
    primary: 0xec4899,
    secondary: 0x22d3ee,
    accent: 0x8b5cf6,
    fog: 0x0a0716,
    gridColor: 0x831843,
    camPos: [1.2, 1.6, 11.5],
    speed: 1.25,
  },
  6: {
    primary: 0x22c55e,
    secondary: 0x38bdf8,
    accent: 0xfbbf24,
    fog: 0x050d14,
    gridColor: 0x166534,
    camPos: [-1.2, 2.0, 11.8],
    speed: 1.1,
  },
  7: {
    primary: 0xf43f5e,
    secondary: 0x06b6d4,
    accent: 0x22c55e,
    fog: 0x090612,
    gridColor: 0x1e293b,
    camPos: [0, 2.1, 13.0],
    speed: 1.2,
  },
  8: {
    primary: 0x38bdf8,
    secondary: 0x34d399,
    accent: 0xfbbf24,
    fog: 0x050916,
    gridColor: 0x1d4ed8,
    camPos: [0, 1.4, 10.6],
    speed: 1.4,
  },
};

export default function ThreePromoBackdrop({ sceneId, isPlaying }: ThreePromoBackdropProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneIdRef = useRef(sceneId);
  const isPlayingRef = useRef(isPlaying);

  useEffect(() => {
    sceneIdRef.current = sceneId;
  }, [sceneId]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const width = container.clientWidth || 1280;
    const height = container.clientHeight || 720;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x050914, 0.042);

    const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 100);
    camera.position.set(0, 1.8, 12.5);

    // Subtle 3D Isometric Fiber Grid Floor
    const grid = new THREE.GridHelper(60, 44, 0x1e40af, 0x0f172a);
    grid.position.y = -3.8;
    const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
    gridMaterials.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.28;
    });
    scene.add(grid);

    // Floating Telemetry Particle Field
    const particleCount = 520;
    const positions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 34;
      positions[i * 3 + 1] = (Math.random() - 0.5) * 18;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 26 - 2;
    }
    const particleGeo = new THREE.BufferGeometry();
    particleGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particleMat = new THREE.PointsMaterial({
      color: 0x38bdf8,
      size: 0.085,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
    });
    const particles = new THREE.Points(particleGeo, particleMat);
    scene.add(particles);

    // Central 3D Network Core Group
    const coreGroup = new THREE.Group();
    coreGroup.position.set(0, 0.2, -1.2);
    scene.add(coreGroup);

    const icosaGeo = new THREE.IcosahedronGeometry(2.15, 1);
    const coreWireMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      wireframe: true,
      transparent: true,
      opacity: 0.24,
    });
    const coreWire = new THREE.Mesh(icosaGeo, coreWireMat);
    coreGroup.add(coreWire);

    const innerGeo = new THREE.OctahedronGeometry(1.1, 0);
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      wireframe: true,
      transparent: true,
      opacity: 0.35,
    });
    const innerCrystal = new THREE.Mesh(innerGeo, innerMat);
    coreGroup.add(innerCrystal);

    // Three Gyroscopic Orbital Rings
    const ringGeo1 = new THREE.TorusGeometry(3.35, 0.025, 12, 96);
    const ringMat1 = new THREE.MeshBasicMaterial({
      color: 0x3b82f6,
      transparent: true,
      opacity: 0.35,
    });
    const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
    ring1.rotation.x = Math.PI * 0.36;
    coreGroup.add(ring1);

    const ringGeo2 = new THREE.TorusGeometry(4.15, 0.02, 12, 96);
    const ringMat2 = new THREE.MeshBasicMaterial({
      color: 0x10b981,
      transparent: true,
      opacity: 0.26,
    });
    const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
    ring2.rotation.y = Math.PI * 0.28;
    ring2.rotation.x = -Math.PI * 0.22;
    coreGroup.add(ring2);

    const ringGeo3 = new THREE.TorusGeometry(5.1, 0.018, 12, 100);
    const ringMat3 = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.2,
    });
    const ring3 = new THREE.Mesh(ringGeo3, ringMat3);
    ring3.rotation.z = Math.PI * 0.4;
    coreGroup.add(ring3);

    // 7 Orbiting OLT / Node Satellites + Optical Connection Lines
    const nodeGeo = new THREE.OctahedronGeometry(0.24, 0);
    const nodeMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      wireframe: false,
      transparent: true,
      opacity: 0.75,
    });
    const nodes: THREE.Mesh[] = [];
    const linePositions = new Float32Array(7 * 2 * 3);
    for (let i = 0; i < 7; i++) {
      const m = new THREE.Mesh(nodeGeo, nodeMat);
      nodes.push(m);
      coreGroup.add(m);
    }
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.26,
    });
    const radialLines = new THREE.LineSegments(lineGeo, lineMat);
    coreGroup.add(radialLines);

    // Left Chaotic Red Cluster (highlighted in Scene 7 Competitor side)
    const legacyGroup = new THREE.Group();
    legacyGroup.position.set(-5.6, 0.1, -1.5);
    const legacyCubes: THREE.Mesh[] = [];
    const cubeGeo = new THREE.BoxGeometry(0.65, 0.65, 0.65);
    const legacyMat = new THREE.MeshBasicMaterial({
      color: 0xf43f5e,
      wireframe: true,
      transparent: true,
      opacity: 0.0,
    });
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Mesh(cubeGeo, legacyMat);
      c.position.set((Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.4);
      legacyCubes.push(c);
      legacyGroup.add(c);
    }
    scene.add(legacyGroup);

    const targetPrimary = new THREE.Color(0x3b82f6);
    const targetSecondary = new THREE.Color(0x22d3ee);
    const targetAccent = new THREE.Color(0x34d399);
    const targetCamPos = new THREE.Vector3(0, 1.8, 12.5);

    let timeAcc = 0;
    let lastNow = performance.now();
    let rafId = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;

      const palette = SCENE_PALETTES[sceneIdRef.current] ?? SCENE_PALETTES[1];
      const activeSpeed = isPlayingRef.current ? palette.speed : 0.22;
      timeAcc += dt * activeSpeed;

      // Smooth palette & camera transitions
      targetPrimary.setHex(palette.primary);
      targetSecondary.setHex(palette.secondary);
      targetAccent.setHex(palette.accent);
      targetCamPos.set(palette.camPos[0], palette.camPos[1], palette.camPos[2]);

      coreWireMat.color.lerp(targetPrimary, 0.04);
      ringMat1.color.lerp(targetPrimary, 0.04);
      ringMat2.color.lerp(targetAccent, 0.04);
      ringMat3.color.lerp(targetSecondary, 0.04);
      innerMat.color.lerp(targetSecondary, 0.04);
      particleMat.color.lerp(targetSecondary, 0.04);
      nodeMat.color.lerp(targetAccent, 0.04);
      lineMat.color.lerp(targetSecondary, 0.04);

      camera.position.lerp(targetCamPos, 0.03);
      camera.lookAt(0, 0.1, -1.2);

      // Rotate 3D telemetry core & rings
      coreWire.rotation.y = timeAcc * 0.24;
      coreWire.rotation.x = Math.sin(timeAcc * 0.35) * 0.2;
      innerCrystal.rotation.y = -timeAcc * 0.55;
      innerCrystal.rotation.z = timeAcc * 0.3;

      ring1.rotation.z = timeAcc * 0.35;
      ring2.rotation.z = -timeAcc * 0.25;
      ring3.rotation.y = timeAcc * 0.22;

      // Orbit 7 satellite nodes & update optical beam segments
      const lineAttr = lineGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < 7; i++) {
        const angle = (i / 7) * Math.PI * 2 + timeAcc * 0.42;
        const radius = 4.35 + Math.sin(timeAcc * 1.4 + i) * 0.32;
        const nx = Math.cos(angle) * radius;
        const ny = Math.sin(angle * 1.3 + i) * 1.25;
        const nz = Math.sin(angle) * radius * 0.72;
        nodes[i].position.set(nx, ny, nz);
        nodes[i].rotation.y = timeAcc * 1.5;

        const base = i * 6;
        linePositions[base] = 0;
        linePositions[base + 1] = 0;
        linePositions[base + 2] = 0;
        linePositions[base + 3] = nx;
        linePositions[base + 4] = ny;
        linePositions[base + 5] = nz;
      }
      lineAttr.needsUpdate = true;

      // Animate comparison chaos cluster in Scene 7
      const isCompareScene = sceneIdRef.current === 7;
      legacyMat.opacity += ((isCompareScene ? 0.38 : 0) - legacyMat.opacity) * 0.06;
      if (legacyMat.opacity > 0.01) {
        legacyCubes.forEach((c, idx) => {
          c.rotation.x += dt * (idx + 1) * 0.6;
          c.rotation.y += dt * (idx + 1) * 0.45;
        });
        coreGroup.position.x += (3.8 - coreGroup.position.x) * 0.05;
      } else {
        coreGroup.position.x += (0 - coreGroup.position.x) * 0.05;
      }

      // Gently glide fiber grid & particle cloud
      grid.position.z = (timeAcc * 1.4) % 1.36;
      particles.rotation.y = timeAcc * 0.04;

      renderer?.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(100, entry.contentRect.width);
        const h = Math.max(100, entry.contentRect.height);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer?.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      particleGeo.dispose();
      particleMat.dispose();
      icosaGeo.dispose();
      coreWireMat.dispose();
      innerGeo.dispose();
      innerMat.dispose();
      ringGeo1.dispose();
      ringMat1.dispose();
      ringGeo2.dispose();
      ringMat2.dispose();
      ringGeo3.dispose();
      ringMat3.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      lineGeo.dispose();
      lineMat.dispose();
      cubeGeo.dispose();
      legacyMat.dispose();
      gridMaterials.forEach((m) => m.dispose());
      grid.geometry.dispose();
      renderer?.dispose();
      if (renderer?.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 opacity-85"
    />
  );
}
