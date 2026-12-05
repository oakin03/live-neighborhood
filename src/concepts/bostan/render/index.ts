import type { SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import { BostanScene } from './BostanScene.js';

/** tools/build-web.ts bu dosyayı otomatik bulur: src/concepts/<id>/render/index.ts */
const factory: SceneFactory = () => new BostanScene();
export default factory;
