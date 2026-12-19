import * as THREE from 'three';
import type { CityPrayerState } from '../types';

interface ClusterOffset {
  dx: number;
  dy: number;
  weight: number;
  radiusScale: number;
}

/**
 * Deterministic hash so each city's surrounding suburban/regional light clusters
 * remain rock-steady as the city slowly illuminates or dims over 24 hours.
 */
function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createSeededRng(seed: number): () => number {
  let s = seed || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

/**
 * Renders realistic Earth-from-orbit warm amber-orange city light blooms onto a
 * high-resolution equirectangular canvas texture overlaid additively on the 3D globe.
 * Smoothly interpolates glow intensity so each newly prayed city slowly lights up.
 */
export class OrbitalGlowRenderer {
  public readonly canvas: HTMLCanvasElement;
  public readonly texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly width = 1024;
  private readonly height = 512;

  private displayedIntensity = new Map<string, number>();
  private clusterCache = new Map<string, ClusterOffset[]>();
  private lastDrawHadChange = true;
  private accumSec = 0;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.RepeatWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.needsUpdate = true;
  }

  private getClusters(cityId: string): ClusterOffset[] {
    let clusters = this.clusterCache.get(cityId);
    if (clusters) return clusters;

    const rng = createSeededRng(hashString(cityId));
    const count = 7;
    clusters = [];
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const dist = 0.22 + rng() * 0.68;
      clusters.push({
        dx: Math.cos(angle) * dist,
        dy: Math.sin(angle) * dist,
        weight: 0.35 + rng() * 0.55,
        radiusScale: 0.28 + rng() * 0.34,
      });
    }
    this.clusterCache.set(cityId, clusters);
    return clusters;
  }

  /**
   * Advances smooth interpolation by `dtSec` and repaints the orbital glow texture
   * at most ~18 times/sec during animations, and 0 times/sec when settled.
   */
  public step(cities: CityPrayerState[], dtSec: number, forceRedraw = false): boolean {
    this.accumSec += dtSec;
    if (!forceRedraw && this.accumSec < 0.055) {
      return false;
    }
    const effectiveDt = forceRedraw ? Math.max(dtSec, 0.055) : this.accumSec;
    this.accumSec = 0;

    let needsRepaint = forceRedraw || this.lastDrawHadChange;
    let stillAnimating = false;

    // Gentle, serene ~2.4s rise when lighting up, smooth settle when decaying
    const riseRate = Math.min(1, effectiveDt * 1.75);
    const fallRate = Math.min(1, effectiveDt * 1.15);

    for (const city of cities) {
      const target = city.glowIntensity;
      const current = this.displayedIntensity.get(city.id) ?? 0;
      const diff = target - current;

      if (Math.abs(diff) > 0.004) {
        const rate = diff > 0 ? riseRate : fallRate;
        const next = current + diff * rate;
        this.displayedIntensity.set(city.id, next);
        needsRepaint = true;
        stillAnimating = true;
      } else if (current !== target) {
        this.displayedIntensity.set(city.id, target);
        needsRepaint = true;
      }
    }

    if (!needsRepaint) {
      return false;
    }

    this.render(cities);
    this.lastDrawHadChange = stillAnimating;
    return true;
  }

  private render(cities: CityPrayerState[]): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.globalCompositeOperation = 'lighter';

    for (const city of cities) {
      const intensity = this.displayedIntensity.get(city.id) ?? 0;
      if (intensity <= 0.002) continue;

      const x = ((city.lng + 180) / 360) * this.width;
      const y = ((90 - city.lat) / 180) * this.height;
      // Longitude stretch compensation so orbital glows remain circular at higher latitudes
      const latRad = (city.lat * Math.PI) / 180;
      const scaleX = Math.min(3.2, 1 / Math.max(0.28, Math.cos(latRad)));

      // Base radius scaled for 1024x512 canvas: warm ember (~12px) to radiant regional halo (~36px)
      const baseRadius = 12 + intensity * 24;

      this.drawCityBloom(ctx, x, y, baseRadius, scaleX, intensity, city.id);

      // Wrap smoothly across ±180° antimeridian edge if needed
      const effectiveHalfWidth = baseRadius * scaleX;
      if (x - effectiveHalfWidth < 0) {
        this.drawCityBloom(ctx, x + this.width, y, baseRadius, scaleX, intensity, city.id);
      } else if (x + effectiveHalfWidth > this.width) {
        this.drawCityBloom(ctx, x - this.width, y, baseRadius, scaleX, intensity, city.id);
      }
    }

    ctx.globalCompositeOperation = 'source-over';
    this.texture.needsUpdate = true;
  }

  private drawCityBloom(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    baseRadius: number,
    scaleX: number,
    intensity: number,
    cityId: string
  ): void {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scaleX, 1);

    // 1. Wide regional warm atmospheric glow (illuminating surrounding area)
    const outerRadius = baseRadius * 1.25;
    const outerGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, outerRadius);
    outerGrad.addColorStop(0, `rgba(249, 115, 22, ${Math.min(0.68, 0.24 + 0.44 * intensity).toFixed(3)})`);
    outerGrad.addColorStop(0.38, `rgba(217, 78, 12, ${Math.min(0.45, 0.14 + 0.3 * intensity).toFixed(3)})`);
    outerGrad.addColorStop(0.72, `rgba(146, 52, 16, ${(0.14 * intensity + 0.04).toFixed(3)})`);
    outerGrad.addColorStop(1, 'rgba(124, 45, 18, 0)');
    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.arc(0, 0, outerRadius, 0, Math.PI * 2);
    ctx.fill();

    // 2. Organic surrounding urban light clusters (orbital satellite feel)
    const clusters = this.getClusters(cityId);
    const clusterSpread = baseRadius * 0.56;
    for (const c of clusters) {
      const subX = c.dx * clusterSpread;
      const subY = c.dy * clusterSpread;
      const subR = Math.max(3, baseRadius * 0.34 * c.radiusScale);
      const subAlpha = Math.min(0.85, (0.28 + intensity * 0.65) * c.weight);
      const subGrad = ctx.createRadialGradient(subX, subY, 0, subX, subY, subR);
      subGrad.addColorStop(0, `rgba(255, 212, 125, ${subAlpha.toFixed(3)})`);
      subGrad.addColorStop(0.45, `rgba(249, 115, 22, ${(subAlpha * 0.6).toFixed(3)})`);
      subGrad.addColorStop(1, 'rgba(234, 88, 12, 0)');
      ctx.fillStyle = subGrad;
      ctx.beginPath();
      ctx.arc(subX, subY, subR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Vibrant golden-amber metropolitan core halo
    const midRadius = baseRadius * 0.52;
    const midGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, midRadius);
    midGrad.addColorStop(0, `rgba(255, 238, 180, ${Math.min(1, 0.6 + intensity * 0.4).toFixed(3)})`);
    midGrad.addColorStop(0.38, `rgba(251, 146, 60, ${Math.min(0.92, 0.48 + intensity * 0.44).toFixed(3)})`);
    midGrad.addColorStop(1, 'rgba(234, 88, 12, 0)');
    ctx.fillStyle = midGrad;
    ctx.beginPath();
    ctx.arc(0, 0, midRadius, 0, Math.PI * 2);
    ctx.fill();

    // 4. Incandescent warm candle-white center dot
    const coreRadius = Math.max(3, 3.2 + intensity * 5.8);
    const coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, coreRadius);
    coreGrad.addColorStop(0, `rgba(255, 252, 238, ${Math.min(1, 0.78 + intensity * 0.22).toFixed(3)})`);
    coreGrad.addColorStop(0.55, `rgba(253, 186, 116, ${Math.min(0.9, 0.35 + 0.55 * intensity).toFixed(3)})`);
    coreGrad.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, coreRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  public dispose(): void {
    this.texture.dispose();
  }
}
