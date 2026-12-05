import type { SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import { HalayScene } from './HalayScene.js';

/** tools/build-web.ts bu dosyayı otomatik bulur: src/concepts/<id>/render/index.ts */
const factory: SceneFactory = () => new HalayScene();
export default factory;
