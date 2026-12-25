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

    this.hemiLight = new THREE.HemisphereLight(0xffe9c8, 0x433229, 0.78);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.02);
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

    // Subtle twilight cool-indigo rim tying the shopfront into the evening alley skyline
    this.rimLight = new THREE.DirectionalLight(0xa7bce0, 0.58);
    this.rimLight.position.set(-4, 6.5, -9);
    scene.add(this.rimLight);

    this.lanternLight = new THREE.PointLight(0xffa63f, 2.85, 15, 1.5);
    this.lanternLight.position.set(0, 2.7, -3.2);
    scene.add(this.lanternLight);
  }

  public setMood(mood: LightingMood): void {
    if (mood === 'fever') {
      this.sunLight.intensity = 2.18;
      this.sunLight.color.setHex(0xffe2ae);
      this.rimLight.intensity = 0.78;
      this.rimLight.color.setHex(0xff9c5e);
    } else if (mood === 'night') {
      this.hemiLight.intensity = 0.58;
      this.hemiLight.color.setHex(0xd0dcf5);
      this.hemiLight.groundColor.setHex(0x32241d);
      this.sunLight.intensity = 1.45;
      this.sunLight.color.setHex(0xffdca8);
      this.rimLight.intensity = 0.72;
      this.rimLight.color.setHex(0x95b2e0);
    } else {
      this.hemiLight.intensity = 0.78;
      this.hemiLight.color.setHex(0xffe9c8);
      this.hemiLight.groundColor.setHex(0x433229);
      this.sunLight.intensity = 2.02;
      this.sunLight.color.setHex(0xfff1d6);
      this.rimLight.intensity = 0.58;
      this.rimLight.color.setHex(0xa7bce0);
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
