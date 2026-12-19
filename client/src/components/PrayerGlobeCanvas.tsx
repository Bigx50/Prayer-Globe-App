import { useEffect, useMemo, useRef } from 'react';
import Globe, { type GlobeInstance } from 'globe.gl';
import * as THREE from 'three';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import countriesAtlas from 'world-atlas/countries-110m.json';
import { resolveIso3FromFeature } from '../data/isoNumericToIso3';
import { createDarkEarthTextures, type GeoJsonFeature } from '../utils/earthTextures';
import { OrbitalGlowRenderer } from '../utils/glowCanvas';
import { formatCompactNumber } from '../utils/format';
import type { CityPrayerState, SelectedLocation } from '../types';

export interface RipplePulse {
  id: string;
  lat: number;
  lng: number;
  maxR: number;
  propagationSpeed: number;
  repeatPeriod: number;
  createdAt: number;
}

export interface CameraTarget {
  lat: number;
  lng: number;
  altitude?: number;
  nonce: number;
}

interface PrayerGlobeCanvasProps {
  cities: CityPrayerState[];
  selected: SelectedLocation;
  cameraTarget: CameraTarget | null;
  ripples: RipplePulse[];
  onSelectCity: (city: CityPrayerState) => void;
  onSelectCountry: (iso3: string, countryName: string, lat: number, lng: number) => void;
}

function getPolygonCentroid(feat: GeoJsonFeature): { lat: number; lng: number } {
  const { type, coordinates } = feat.geometry;
  let ring: number[][] = [];
  if (type === 'Polygon') {
    ring = (coordinates as number[][][])[0] ?? [];
  } else if (type === 'MultiPolygon') {
    let largestArea = -1;
    for (const poly of coordinates as number[][][][]) {
      const r = poly[0] ?? [];
      if (r.length > largestArea) {
        largestArea = r.length;
        ring = r;
      }
    }
  }
  if (ring.length === 0) return { lat: 20, lng: 0 };
  let sumLng = 0;
  let sumLat = 0;
  for (const pt of ring) {
    sumLng += pt[0];
    sumLat += pt[1];
  }
  return { lat: sumLat / ring.length, lng: sumLng / ring.length };
}

function createStarfield(): THREE.Points {
  const count = 850;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const v = Math.random();
    const theta = u * 2.0 * Math.PI;
    const phi = Math.acos(2.0 * v - 1.0);
    const radius = 620 + Math.random() * 480;

    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
    positions[i * 3 + 2] = radius * Math.cos(phi);

    // Subtle natural star tints (cool blue-white to faint warm amber)
    const tint = Math.random();
    const brightness = 0.38 + Math.random() * 0.55;
    if (tint < 0.15) {
      colors[i * 3] = brightness;
      colors[i * 3 + 1] = brightness * 0.88;
      colors[i * 3 + 2] = brightness * 0.72;
    } else if (tint > 0.8) {
      colors[i * 3] = brightness * 0.82;
      colors[i * 3 + 1] = brightness * 0.9;
      colors[i * 3 + 2] = brightness;
    } else {
      colors[i * 3] = brightness * 0.92;
      colors[i * 3 + 1] = brightness * 0.94;
      colors[i * 3 + 2] = brightness * 0.98;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 1.75,
    vertexColors: true,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
    sizeAttenuation: true,
  });

  return new THREE.Points(geometry, material);
}

export function PrayerGlobeCanvas({
  cities,
  selected,
  cameraTarget,
  ripples,
  onSelectCity,
  onSelectCountry,
}: PrayerGlobeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const globeRef = useRef<GlobeInstance | null>(null);
  const glowRendererRef = useRef<OrbitalGlowRenderer | null>(null);
  const citiesRef = useRef<CityPrayerState[]>(cities);
  const selectedRef = useRef<SelectedLocation>(selected);
  const hoveredCountryIsoRef = useRef<string | null>(null);

  citiesRef.current = cities;
  selectedRef.current = selected;

  // Decode world-atlas TopoJSON once
  const countryFeatures = useMemo<GeoJsonFeature[]>(() => {
    const topo = countriesAtlas as unknown as Topology<{
      countries: GeometryCollection<{ name?: string }>;
    }>;
    const fc = feature(topo, topo.objects.countries);
    return fc.features
      .filter((f) => f.geometry && (f.geometry.type === 'Polygon' || f.geometry.type === 'MultiPolygon'))
      .map((f) => {
        const name = f.properties?.name ?? 'Unknown';
        const iso3 = resolveIso3FromFeature(f.id, name);
        return {
          type: 'Feature' as const,
          id: f.id,
          properties: { name, iso3 },
          geometry: f.geometry as GeoJsonFeature['geometry'],
        };
      })
      .filter((f) => f.properties.iso3 !== 'ATA');
  }, []);

  const selectedIso3 = useMemo(() => {
    if (!selected) return null;
    if (selected.kind === 'country') return selected.iso3;
    const city = cities.find((c) => c.id === selected.cityId);
    return city?.iso3 ?? null;
  }, [selected, cities]);

  const selectedCityId = selected?.kind === 'city' ? selected.cityId : null;

  // Initialize Globe.gl + Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const globe = new Globe(container, {
      animateIn: false,
      waitForGlobeReady: false,
      rendererConfig: { antialias: true, powerPreference: 'high-performance' },
    });
    globeRef.current = globe;

    // Cap pixel ratio to keep rendering crisp without starving software/integrated GPUs
    globe.renderer().setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    globe
      .width(width)
      .height(height)
      .backgroundColor('#02040a')
      .showGlobe(true)
      .globeCurvatureResolution(6)
      .showAtmosphere(true)
      .atmosphereColor('#2b548a')
      .atmosphereAltitude(0.17)
      .showGraticules(false);

    // Apply dark satellite night-Earth texture + subtle ocean sheen
    const { colorTexture, bumpTexture } = createDarkEarthTextures(countryFeatures);
    const globeMat = globe.globeMaterial() as THREE.MeshPhongMaterial;
    globeMat.map = colorTexture;
    globeMat.color = new THREE.Color('#ffffff');
    globeMat.emissive = new THREE.Color('#050b18');
    globeMat.emissiveIntensity = 0.35;
    globeMat.specular = new THREE.Color('#1d3557');
    globeMat.shininess = 16;
    globeMat.needsUpdate = true;

    // Configure lighting for moody orbital night atmosphere
    const scene = globe.scene();
    const ambient = scene.children.find((c) => c instanceof THREE.AmbientLight) as
      | THREE.AmbientLight
      | undefined;
    if (ambient) {
      ambient.intensity = 2.6;
      ambient.color = new THREE.Color('#b4cceb');
    }

    const dirLight = scene.children.find((c) => c instanceof THREE.DirectionalLight) as
      | THREE.DirectionalLight
      | undefined;
    if (dirLight) {
      dirLight.intensity = 1.05;
      dirLight.color = new THREE.Color('#d4e4f7');
      dirLight.position.set(180, 120, 260);
    }

    // Add deep space twinkling starfield
    const stars = createStarfield();
    scene.add(stars);

    // Add concentric additive-blended Orbital Prayer Glow Sphere
    const glowRenderer = new OrbitalGlowRenderer();
    glowRendererRef.current = glowRenderer;
    const globeRadius = globe.getGlobeRadius();
    const glowGeometry = new THREE.SphereGeometry(globeRadius * 1.0055, 48, 32);
    const glowMaterial = new THREE.MeshBasicMaterial({
      map: glowRenderer.texture,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 1,
    });
    const glowMesh = new THREE.Mesh(glowGeometry, glowMaterial);
    // Match three-globe's exact prime-meridian alignment
    glowMesh.rotation.y = -Math.PI / 2;
    glowMesh.renderOrder = 2;
    scene.add(glowMesh);

    // Country outlines & clickable country polygons (higher curvature step = 3x fewer triangles)
    globe
      .polygonsData(countryFeatures)
      .polygonAltitude(0.004)
      .polygonsTransitionDuration(0)
      .polygonCapCurvatureResolution(10)
      .polygonCapColor((obj) => {
        const feat = obj as GeoJsonFeature;
        const iso = feat.properties.iso3;
        const sel = selectedRef.current;
        const selIso =
          sel?.kind === 'country'
            ? sel.iso3
            : sel?.kind === 'city'
              ? citiesRef.current.find((c) => c.id === sel.cityId)?.iso3 ?? null
              : null;
        if (iso && iso === selIso) return 'rgba(245, 158, 11, 0.14)';
        if (iso && iso === hoveredCountryIsoRef.current) return 'rgba(148, 184, 232, 0.1)';
        return 'rgba(10, 18, 32, 0.01)';
      })
      .polygonSideColor(() => 'rgba(0, 0, 0, 0)')
      .polygonStrokeColor((obj) => {
        const feat = obj as GeoJsonFeature;
        const iso = feat.properties.iso3;
        const sel = selectedRef.current;
        const selIso =
          sel?.kind === 'country'
            ? sel.iso3
            : sel?.kind === 'city'
              ? citiesRef.current.find((c) => c.id === sel.cityId)?.iso3 ?? null
              : null;
        if (iso && iso === selIso) return 'rgba(251, 191, 36, 0.92)';
        if (iso && iso === hoveredCountryIsoRef.current) return 'rgba(196, 220, 248, 0.65)';
        return 'rgba(148, 184, 224, 0.36)';
      })
      .polygonLabel((obj) => {
        const feat = obj as GeoJsonFeature;
        const iso = feat.properties.iso3;
        const countryCities = iso ? citiesRef.current.filter((c) => c.iso3 === iso) : [];
        const countryPrayers = countryCities.reduce((sum, c) => sum + c.active24hCount, 0);
        const prayerLine =
          countryPrayers > 0
            ? `<div class="globe-tip-glow">${countryPrayers.toLocaleString()} prayer${countryPrayers === 1 ? '' : 's'} · 24h</div>`
            : `<div class="globe-tip-muted">Dark · Click to explore & pray</div>`;
        return `<div class="globe-tip"><div class="globe-tip-title">${feat.properties.name ?? 'Country'}</div>${prayerLine}</div>`;
      })
      .onPolygonHover((obj) => {
        const feat = obj as GeoJsonFeature | null;
        hoveredCountryIsoRef.current = feat?.properties.iso3 ?? null;
        container.style.cursor = feat ? 'pointer' : 'grab';
        globe.polygonStrokeColor(globe.polygonStrokeColor());
        globe.polygonCapColor(globe.polygonCapColor());
      })
      .onPolygonClick((obj, _event, coords) => {
        const feat = obj as GeoJsonFeature;
        const iso3 = feat.properties.iso3;
        const name = feat.properties.name ?? 'Country';
        if (!iso3) return;
        const fallback = getPolygonCentroid(feat);
        const lat = coords?.lat ?? fallback.lat;
        const lng = coords?.lng ?? fallback.lng;
        onSelectCountry(iso3, name, lat, lng);
      });

    // Major cities interactive pins (low-poly 6-sided cylinders for smooth performance)
    globe
      .pointsData(citiesRef.current)
      .pointsTransitionDuration(0)
      .pointLat((d) => (d as CityPrayerState).lat)
      .pointLng((d) => (d as CityPrayerState).lng)
      .pointAltitude((d) => {
        const c = d as CityPrayerState;
        const isSel = selectedRef.current?.kind === 'city' && selectedRef.current.cityId === c.id;
        if (isSel) return 0.028;
        if (c.glowIntensity > 0) return 0.011 + c.glowIntensity * 0.018;
        return 0.008;
      })
      .pointRadius((d) => {
        const c = d as CityPrayerState;
        const isSel = selectedRef.current?.kind === 'city' && selectedRef.current.cityId === c.id;
        if (isSel) return 0.44;
        if (c.glowIntensity > 0) return 0.26 + c.glowIntensity * 0.24;
        return c.population > 8_000_000 ? 0.22 : 0.16;
      })
      .pointColor((d) => {
        const c = d as CityPrayerState;
        const isSel = selectedRef.current?.kind === 'city' && selectedRef.current.cityId === c.id;
        if (isSel) return '#fff3c4';
        if (c.glowIntensity > 0.65) return '#fde68a';
        if (c.glowIntensity > 0.2) return '#fbbf24';
        if (c.glowIntensity > 0) return '#f59e0b';
        return 'rgba(148, 168, 196, 0.48)';
      })
      .pointsMerge(false)
      .pointResolution(6)
      .pointLabel((d) => {
        const c = d as CityPrayerState;
        const status =
          c.active24hCount > 0
            ? `<div class="globe-tip-glow">${c.active24hCount.toLocaleString()} prayer${c.active24hCount === 1 ? '' : 's'} (24h)</div>`
            : `<div class="globe-tip-muted">Pop. ${formatCompactNumber(c.population)} · Click to pray</div>`;
        return `<div class="globe-tip"><div class="globe-tip-title">${c.name}, ${c.countryName}</div>${status}</div>`;
      })
      .onPointHover((obj) => {
        container.style.cursor = obj ? 'pointer' : 'grab';
      })
      .onPointClick((obj) => {
        if (obj) {
          onSelectCity(obj as CityPrayerState);
        }
      });

    // Subtle floating city labels for lit cities, selected city, and top global anchors
    globe
      .labelsData([])
      .labelsTransitionDuration(0)
      .labelLat((d) => (d as CityPrayerState).lat)
      .labelLng((d) => (d as CityPrayerState).lng)
      .labelText((d) => (d as CityPrayerState).name)
      .labelSize((d) => {
        const c = d as CityPrayerState;
        if (selectedRef.current?.kind === 'city' && selectedRef.current.cityId === c.id) return 0.82;
        return c.active24hCount > 0 ? 0.68 : 0.5;
      })
      .labelDotRadius(0)
      .labelAltitude(0.018)
      .labelColor((d) => {
        const c = d as CityPrayerState;
        if (selectedRef.current?.kind === 'city' && selectedRef.current.cityId === c.id) {
          return 'rgba(255, 245, 214, 0.98)';
        }
        if (c.active24hCount > 0) return 'rgba(253, 216, 138, 0.92)';
        return 'rgba(148, 168, 196, 0.52)';
      })
      .labelResolution(1)
      .onLabelClick((obj) => {
        if (obj) onSelectCity(obj as CityPrayerState);
      });

    // Expanding warm golden ripple rings when a prayer is counted
    globe
      .ringsData([])
      .ringLat((d) => (d as RipplePulse).lat)
      .ringLng((d) => (d as RipplePulse).lng)
      .ringAltitude(0.012)
      .ringColor(() => (t: number) => `rgba(251, 164, 52, ${(1 - t) * 0.85})`)
      .ringMaxRadius((d) => (d as RipplePulse).maxR)
      .ringPropagationSpeed((d) => (d as RipplePulse).propagationSpeed)
      .ringRepeatPeriod((d) => (d as RipplePulse).repeatPeriod);

    // Camera controls — gentle auto-rotate until user interacts
    const controls = globe.controls();
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.minDistance = 135;
    controls.maxDistance = 540;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.24;

    // Initial orbital vantage overlooking Africa, Europe, Middle East & Asia
    globe.pointOfView({ lat: 22, lng: 28, altitude: 2.35 }, 0);

    const stopAutoRotate = () => {
      controls.autoRotate = false;
    };
    container.addEventListener('pointerdown', stopAutoRotate, { passive: true });
    container.addEventListener('wheel', stopAutoRotate, { passive: true });

    // Animation loop for smooth slow orbital city glow illumination
    let rafId = 0;
    let prevTime = performance.now();
    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - prevTime) / 1000);
      prevTime = now;
      glowRenderer.step(citiesRef.current, dtSec);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    // Responsive resize observer
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width: w, height: h } = entry.contentRect;
        if (w > 0 && h > 0) {
          globe.width(w).height(h);
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      container.removeEventListener('pointerdown', stopAutoRotate);
      container.removeEventListener('wheel', stopAutoRotate);
      glowRenderer.dispose();
      glowGeometry.dispose();
      glowMaterial.dispose();
      colorTexture.dispose();
      bumpTexture.dispose();
      stars.geometry.dispose();
      (stars.material as THREE.Material).dispose();
      globe._destructor();
      globeRef.current = null;
      glowRendererRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countryFeatures]);

  // Sync city markers, labels, and country highlight whenever cities or selection changes
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;

    globe.pointsData(cities);

    // Show golden labels for glowing cities and the selected city (keeps unprayed Earth dark & fast)
    const visibleLabels = cities.filter(
      (c) => c.id === selectedCityId || c.active24hCount > 0
    );
    globe.labelsData(visibleLabels);

    // Refresh polygon highlight styles
    globe.polygonStrokeColor(globe.polygonStrokeColor());
    globe.polygonCapColor(globe.polygonCapColor());
  }, [cities, selectedCityId, selectedIso3]);

  // Sync active golden ripple waves
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;
    globe.ringsData(ripples);
  }, [ripples]);

  // Fly camera smoothly when requested (search, Unreached of the Day, Pray for a Dark City)
  useEffect(() => {
    const globe = globeRef.current;
    if (!globe || !cameraTarget) return;
    globe.controls().autoRotate = false;
    globe.pointOfView(
      {
        lat: cameraTarget.lat,
        lng: cameraTarget.lng,
        altitude: cameraTarget.altitude ?? 1.55,
      },
      1100
    );
  }, [cameraTarget]);

  return <div ref={containerRef} className="globe-viewport" aria-label="Interactive 3D Prayer Globe" />;
}
