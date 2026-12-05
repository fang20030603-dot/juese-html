/**
 * 海岛领主 · 变量结构 (Variable Schema) v5.0.0
 * 依赖：mvu_zod.js（提供 registerMvuSchema；z 由酒馆助手 iframe 注入）
 * 说明：每个父级对象都带 prefault 默认值，即使世界书 [InitVar] 缺失也能初始化成功。
 * 与世界书 [InitVar]、panel.js 的 INIT 三处默认值必须完全一致（改一处即同步三处）。
 */
import { registerMvuSchema } from 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';

const 人物 = z.object({
  名字: z.string().prefault('无名'),
  种族: z.string().prefault('人类'),
  性别: z.string().prefault('女'),
  年龄: z.coerce.number().prefault(18),
  等级: z.coerce.number().prefault(1),
  职责: z.string().optional(),
  孕: z.coerce.number().optional(),
  奴性: z.coerce.number().optional(),
}).prefault({});

const 野兽 = z.object({
  名字: z.string().prefault('未知'),
  等级: z.coerce.number().prefault(1),
  血脉强度: z.string().prefault('低级野兽'),
}).prefault({});

const 部落 = z.object({
  种族: z.string().prefault('人类'),
  关系: z.string().prefault('中立'),
}).prefault({});

const 设施 = z.object({
  名字: z.string().prefault('未命名'),
  等级: z.coerce.number().prefault(1),
}).prefault({});

const schema = z.object({
  海岛: z.object({
    范围: z.string().prefault('小型(Lv2)'),
    面积平方米: z.coerce.number().prefault(13333),
    耕地平方米: z.coerce.number().prefault(0),
    当前周数: z.coerce.number().prefault(1),
  }).prefault({ 范围: '小型(Lv2)', 面积平方米: 13333, 耕地平方米: 0, 当前周数: 1 }),

  领主: z.object({
    等级: z.coerce.number().prefault(1),
    境界: z.string().prefault('凡人境'),
    战力: z.coerce.number().prefault(10),
    经验: z.coerce.number().prefault(0),
    性别: z.string().prefault('男'),
    年龄: z.coerce.number().prefault(18),
    威望: z.coerce.number().prefault(0),
  }).prefault({ 等级: 1, 境界: '凡人境', 战力: 10, 经验: 0, 性别: '男', 年龄: 18, 威望: 0 }),

  资源: z.object({
    食物: z.coerce.number().prefault(100),
    木材: z.coerce.number().prefault(80),
    石材: z.coerce.number().prefault(50),
    金币: z.coerce.number().prefault(30),
    魔力: z.coerce.number().prefault(10),
  }).prefault({ 食物: 100, 木材: 80, 石材: 50, 金币: 30, 魔力: 10 }),

  天赋: z.array(z.string()).prefault(['多子多福']),
  血脉特性: z.array(z.string()).prefault([]),

  伴侣: z.array(人物).prefault([]),
  仆人: z.array(人物).prefault([]),
  宠物: z.array(人物).prefault([]),
  后代: z.array(人物).prefault([]),
  俘虏: z.array(人物).prefault([]),
  女奴: z.array(人物).prefault([]),
  奴隶: z.array(人物).prefault([]),

  岛内: z.object({
    野兽: z.array(野兽).prefault([]),
    异族部落: z.array(部落).prefault([]),
    设施: z.array(设施).prefault([]),
  }).prefault({ 野兽: [], 异族部落: [], 设施: [] }),
}).prefault({});

registerMvuSchema(schema);
