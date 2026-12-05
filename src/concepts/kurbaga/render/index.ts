import type { SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import { KurbagaScene } from './KurbagaScene.js';

/** tools/build-web.ts bu dosyayı otomatik bulur: src/concepts/<id>/render/index.ts */
const factory: SceneFactory = () => new KurbagaScene();
export default factory;
