import type { SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import { CanavarScene } from './CanavarScene.js';

/** tools/build-web.ts bu dosyayı otomatik bulur: src/concepts/<id>/render/index.ts */
const factory: SceneFactory = () => new CanavarScene();
export default factory;
