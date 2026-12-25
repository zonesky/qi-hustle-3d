import * as THREE from 'three';

export type LightingMood = 'day' | 'fever' | 'night';

/**
 * Structured lighting rig for the 2.5D tea-shop diorama aligned with `threejs-materials-lighting`.
 * Owns Hemisphere fill, shadow-casting key DirectionalLight (tight play-area frustum),
 * rim accent light, and warm shop lantern PointLight.
 */
export class DioramaLightingRig {
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly sunLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly lanternLight: THREE.PointLight;

  private scene: THREE.Scene;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.hemiLight = new THREE.HemisphereLight(0xfff8ec, 0x6b5344, 0.88);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1dc, 1.72);
    this.sunLight.position.set(5.5, 11.5, 6.5);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 32;
    this.sunLight.shadow.camera.left = -8.5;
    this.sunLight.shadow.camera.right = 8.5;
    this.sunLight.shadow.camera.top = 8.5;
    this.sunLight.shadow.camera.bottom = -8.5;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.025;
    scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0xffcda0, 0.5);
    this.rimLight.position.set(-6, 5, -7);
    scene.add(this.rimLight);

    this.lanternLight = new THREE.PointLight(0xffb454, 2.3, 14, 1.6);
    this.lanternLight.position.set(0, 2.7, -3.2);
    scene.add(this.lanternLight);
  }

  public setMood(mood: LightingMood): void {
    if (mood === 'fever') {
      this.sunLight.intensity = 1.92;
      this.sunLight.color.setHex(0xffe6ba);
      this.rimLight.intensity = 0.72;
      this.rimLight.color.setHex(0xffa76c);
    } else if (mood === 'night') {
      this.hemiLight.intensity = 0.62;
      this.hemiLight.color.setHex(0xd8e0f5);
      this.hemiLight.groundColor.setHex(0x3a2a22);
      this.sunLight.intensity = 1.25;
      this.sunLight.color.setHex(0xffe0b2);
      this.rimLight.intensity = 0.65;
    } else {
      this.hemiLight.intensity = 0.88;
      this.hemiLight.color.setHex(0xfff8ec);
      this.hemiLight.groundColor.setHex(0x6b5344);
      this.sunLight.intensity = 1.72;
      this.sunLight.color.setHex(0xfff1dc);
      this.rimLight.intensity = 0.5;
      this.rimLight.color.setHex(0xffcda0);
    }
  }

  public dispose(): void {
    this.scene.remove(this.hemiLight, this.sunLight, this.rimLight, this.lanternLight);
    this.sunLight.shadow.map?.dispose();
    this.hemiLight.dispose();
    this.sunLight.dispose();
    this.rimLight.dispose();
    this.lanternLight.dispose();
  }
}
