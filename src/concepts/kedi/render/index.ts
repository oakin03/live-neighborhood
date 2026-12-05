import type { SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import { KediScene } from './KediScene.js';

/** tools/build-web.ts bu dosyayı otomatik bulur: src/concepts/<id>/render/index.ts */
const factory: SceneFactory = () => new KediScene();
export default factory;
