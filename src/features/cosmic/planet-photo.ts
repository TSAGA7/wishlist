import * as THREE from "three";

export async function loadPlanetPhotoTexture(url: string, maxSize: number): Promise<THREE.CanvasTexture | null> {
  const image = new Image();
  image.decoding = "async";
  if (!url.startsWith("blob:") && !url.startsWith("data:")) image.crossOrigin = "anonymous";
  const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });
  if (!loaded) return null;
  const width = loaded.naturalWidth || loaded.width;
  const height = loaded.naturalHeight || loaded.height;
  if (!width || !height) return null;

  const sourceSide = Math.min(width, height);
  const outputSide = Math.max(1, Math.min(maxSize, sourceSide));
  const canvas = document.createElement("canvas");
  canvas.width = outputSide;
  canvas.height = outputSide;
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return null;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(loaded, (width - sourceSide) / 2, (height - sourceSide) / 2, sourceSide, sourceSide, 0, 0, outputSide, outputSide);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Curved circular photo inset following the front hemisphere. */
export function createPlanetPhotoPatch(planetRadius: number, texture: THREE.Texture): THREE.Mesh {
  const patchRadius = planetRadius * 0.69;
  const rings = 10;
  const segments = 64;
  const positions: number[] = [0, 0, planetRadius + 0.008];
  const uvs: number[] = [0.5, 0.5];
  const indices: number[] = [];

  for (let ring = 1; ring <= rings; ring++) {
    const distance = patchRadius * (ring / rings);
    for (let segment = 0; segment < segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const x = Math.cos(angle) * distance;
      const y = Math.sin(angle) * distance;
      const z = Math.sqrt(Math.max(0, planetRadius * planetRadius - x * x - y * y)) + 0.008;
      positions.push(x, y, z);
      uvs.push(0.5 + x / (patchRadius * 2), 0.5 + y / (patchRadius * 2));
    }
  }

  for (let segment = 0; segment < segments; segment++) {
    indices.push(0, 1 + segment, 1 + ((segment + 1) % segments));
  }
  for (let ring = 1; ring < rings; ring++) {
    const innerStart = 1 + (ring - 1) * segments;
    const outerStart = 1 + ring * segments;
    for (let segment = 0; segment < segments; segment++) {
      const next = (segment + 1) % segments;
      const innerA = innerStart + segment;
      const innerB = innerStart + next;
      const outerA = outerStart + segment;
      const outerB = outerStart + next;
      indices.push(innerA, outerA, outerB, innerA, outerB, innerB);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    side: THREE.DoubleSide,
    toneMapped: false,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const patch = new THREE.Mesh(geometry, material);
  patch.name = "wish-photo-inset";
  patch.renderOrder = 2;
  patch.raycast = () => undefined;
  return patch;
}
