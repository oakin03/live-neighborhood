import type { SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import { SimitciScene } from './SimitciScene.js';

/** tools/build-web.ts bu dosyayı otomatik bulur: src/concepts/<id>/render/index.ts */
const factory: SceneFactory = () => new SimitciScene();
export default factory;
