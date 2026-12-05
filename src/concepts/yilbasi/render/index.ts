import type { SceneFactory } from '../../../../web/overlay/src/sceneApi.js';
import { YilbasiScene } from './YilbasiScene.js';

/** tools/build-web.ts bu dosyayı otomatik bulur: src/concepts/<id>/render/index.ts */
const factory: SceneFactory = () => new YilbasiScene();
export default factory;
