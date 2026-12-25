import * as THREE from 'three';

export interface DisposableResource {
  dispose(): void;
}

export interface RendererMemorySnapshot {
  geometries: number;
  textures: number;
  programs: number;
  drawCalls: number;
  triangles: number;
}

/**
 * Centralized GPU & runtime resource disposal tracker aligned with `threejs-scene-setup`
 * and `performance-optimization` skills. Prevents GPU leaks on scene teardown or hot reload.
 */
export class DisposalRegistry {
  private disposables = new Set<DisposableResource>();
  private cleanups: Array<() => void> = [];

  public track<T extends DisposableResource>(resource: T): T {
    this.disposables.add(resource);
    return resource;
  }

  public onDispose(fn: () => void): void {
    this.cleanups.push(fn);
  }

  public disposeAll(): void {
    for (let i = this.cleanups.length - 1; i >= 0; i -= 1) {
      try {
        this.cleanups[i]();
      } catch {
        // Ignore teardown errors during unmount
      }
    }
    this.cleanups = [];

    for (const res of this.disposables) {
      try {
        res.dispose();
      } catch {
        // Ignore double-dispose
      }
    }
    this.disposables.clear();
  }
}

export function getRendererMemorySnapshot(
  renderer: THREE.WebGLRenderer | null
): RendererMemorySnapshot {
  if (!renderer) {
    return { geometries: 0, textures: 0, programs: 0, drawCalls: 0, triangles: 0 };
  }
  return {
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    programs: renderer.info.programs?.length ?? 0,
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
  };
}
