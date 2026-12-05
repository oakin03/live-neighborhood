import type { SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import { GuvercinScene } from './GuvercinScene.js';

/** tools/build-web.ts bu dosyayı otomatik bulur: src/concepts/<id>/render/index.ts */
const factory: SceneFactory = () => new GuvercinScene();
export default factory;
