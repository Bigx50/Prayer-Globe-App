import * as THREE from 'three';

export interface GeoJsonFeature {
  type: 'Feature';
  id?: string | number;
  properties: {
    name?: string;
    iso3?: string | null;
  };
  geometry: {
    type: 'Polygon' | 'MultiPolygon';
    coordinates: number[][][] | number[][][][];
  };
}

function lonToX(lon: number, width: number): number {
  return ((lon + 180) / 360) * width;
}

function latToY(lat: number, height: number): number {
  return ((90 - lat) / 180) * height;
}

function traceRing(ctx: CanvasRenderingContext2D, ring: number[][], width: number, height: number): void {
  if (ring.length === 0) return;
  let prevLon = ring[0][0];
  ctx.moveTo(lonToX(ring[0][0], width), latToY(ring[0][1], height));
  for (let i = 1; i < ring.length; i++) {
    const lon = ring[i][0];
    const lat = ring[i][1];
    // Prevent horizontal antimeridian streak artifacts
    if (Math.abs(lon - prevLon) > 180) {
      ctx.moveTo(lonToX(lon, width), latToY(lat, height));
    } else {
      ctx.lineTo(lonToX(lon, width), latToY(lat, height));
    }
    prevLon = lon;
  }
  ctx.closePath();
}

function traceFeature(ctx: CanvasRenderingContext2D, feature: GeoJsonFeature, width: number, height: number): void {
  const { type, coordinates } = feature.geometry;
  if (type === 'Polygon') {
    for (const ring of coordinates as number[][][]) {
      traceRing(ctx, ring, width, height);
    }
  } else if (type === 'MultiPolygon') {
    for (const poly of coordinates as number[][][][]) {
      for (const ring of poly) {
        traceRing(ctx, ring, width, height);
      }
    }
  }
}

/**
 * Generates a realistic, moody dark-orbital night Earth texture and matching ocean specular/bump map
 * from world-atlas country geometries. Continents are subtle velvet dark charcoal-slate over deep
 * midnight-obsidian oceans with zero pre-lit city lights so prayer glows truly illuminate the planet.
 */
export function createDarkEarthTextures(features: GeoJsonFeature[]): {
  colorTexture: THREE.CanvasTexture;
  bumpTexture: THREE.CanvasTexture;
} {
  const width = 1024;
  const height = 512;

  // --- 1. Dark Orbital Surface Color Canvas ---
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Deep midnight ocean gradient (slightly darker toward poles, subtle depth near equator)
  const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
  oceanGrad.addColorStop(0.0, '#02050b');
  oceanGrad.addColorStop(0.2, '#030812');
  oceanGrad.addColorStop(0.5, '#050c1a');
  oceanGrad.addColorStop(0.8, '#030812');
  oceanGrad.addColorStop(1.0, '#02050b');
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle satellite ocean bathymetry mottling (very low contrast)
  ctx.save();
  for (let i = 0; i < 420; i++) {
    const sx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
    const sy = ((Math.sin(i * 78.233) * 24634.6345) % 1 + 1) % 1;
    const sr = 28 + (((i * 37) % 110));
    const gx = sx * width;
    const gy = sy * height;
    const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, sr);
    g.addColorStop(0, 'rgba(12, 28, 54, 0.16)');
    g.addColorStop(1, 'rgba(5, 12, 26, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(gx, gy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Subtle continental shelf halo around coastlines
  ctx.save();
  ctx.beginPath();
  for (const f of features) {
    traceFeature(ctx, f, width, height);
  }
  ctx.shadowColor = 'rgba(30, 68, 118, 0.55)';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#111c2e';
  ctx.fill();
  ctx.restore();

  // Dark satellite night-side land fill clipped with subtle terrain shading
  ctx.save();
  ctx.beginPath();
  for (const f of features) {
    traceFeature(ctx, f, width, height);
  }
  ctx.clip();

  const landGrad = ctx.createLinearGradient(0, 0, 0, height);
  landGrad.addColorStop(0.0, '#172336');
  landGrad.addColorStop(0.25, '#152032');
  landGrad.addColorStop(0.5, '#18263b');
  landGrad.addColorStop(0.75, '#142032');
  landGrad.addColorStop(1.0, '#182436');
  ctx.fillStyle = landGrad;
  ctx.fillRect(0, 0, width, height);

  // Organic night-side satellite terrain variation (subtle mountains/deserts/basins)
  for (let i = 0; i < 650; i++) {
    const sx = ((Math.sin(i * 45.164) * 91823.123) % 1 + 1) % 1;
    const sy = ((Math.sin(i * 93.719) * 19283.456) % 1 + 1) % 1;
    const sr = 12 + ((i * 23) % 58);
    const bright = i % 3 === 0;
    const g = ctx.createRadialGradient(sx * width, sy * height, 0, sx * width, sy * height, sr);
    g.addColorStop(0, bright ? 'rgba(46, 68, 102, 0.28)' : 'rgba(6, 11, 22, 0.3)');
    g.addColorStop(1, 'rgba(20, 32, 50, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx * width, sy * height, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Whisper-thin dark coastline definition
  ctx.save();
  ctx.beginPath();
  for (const f of features) {
    traceFeature(ctx, f, width, height);
  }
  ctx.strokeStyle = 'rgba(105, 145, 195, 0.45)';
  ctx.lineWidth = 1.05;
  ctx.stroke();
  ctx.restore();

  // --- 2. Subtle Land Relief Bump Map ---
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 1024;
  bumpCanvas.height = 512;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#080808';
  bCtx.fillRect(0, 0, 1024, 512);
  bCtx.beginPath();
  for (const f of features) {
    traceFeature(bCtx, f, 1024, 512);
  }
  bCtx.fillStyle = '#383838';
  bCtx.fill();

  const colorTexture = new THREE.CanvasTexture(canvas);
  colorTexture.colorSpace = THREE.SRGBColorSpace;
  colorTexture.anisotropy = 4;
  colorTexture.needsUpdate = true;

  const bumpTexture = new THREE.CanvasTexture(bumpCanvas);
  bumpTexture.needsUpdate = true;

  return { colorTexture, bumpTexture };
}
