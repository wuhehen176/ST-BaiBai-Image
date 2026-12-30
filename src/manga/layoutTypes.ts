import { type MangaLayoutDef, type MangaPanel } from './table';

/**
 * 漫画 Layout 模式的持久化设置。
 *
 * 设计口径:坐标表不进提示词。模型只写「第几格 / 哪个槽位」这种符号引用,
 * 由插件在组装请求前查表补上整数框——与 MOSS-Image 官方 compile_prompt.py 的分工一致
 * (官方:model 不自己算坐标,工具负责换算)。关闭 enabled 时本模块全部不生效,
 * 插件走原本的生图配置。
 */
export interface MangaSettings {
  /** 漫画模式总开关。关闭后不注入坐标、不追加漫画协议。 */
  enabled: boolean;
  /** 全页单图分支；关闭时沿用多格漫画选版与冷却。 */
  singleImageMode?: boolean;
  /** 最近多少次成功采纳的自动 tag 请求不得重复选版；0 关闭跨轮冷却。 */
  cooldownRounds: number;
  /** Planning geometry presentation; image mode requires a vision-capable API. */
  catalogMode?: 'text' | 'image';
  /** 版式选择说明:整段拼入提示词末尾，用来补充想要选择的版式。 */
  selectionNotes: string;
  /** 出框基准像素:按格数分档,2 格 ×1.25、3 格 ×1、4 格 ×0.8、5 格以上 ×0.6。 */
  bleed: number;
  /** 漫画模式专用规范:非空时取代「自动生成 tag」里的后端规范框。 */
  spec: string;
  /** 漫画模式专用思考清单:非空时取代常规思考清单。 */
  thinking: string;
  /** 列表与图册顺序；未记录的新版式保留原顺序排在后面。 */
  order?: string[];
  /** 被停用的版式 id(内置或自定义)。 */
  disabled: string[];
  /** 已删除的内置版式；保留记录以便恢复，不再进入可选清单。 */
  deleted: string[];
  /** 自定义版式;与内置同 id 时覆盖它的面板,新 id 则追加。 */
  custom: MangaCustomLayout[];
  /** 一次性补齐旧自定义版式的 BL/BR；之后尊重用户删除。 */
  textSlotsVersion?: number;
}

/** 每套版式独立保存的编译说明选项。 */
export interface FrameGuideOptions {
  description?: string;
  promptCaption?: string;
  promptMode?: 'llm'|'manual';
  useBboxCorners?: boolean;
  /** 省略编译器对整页 F 主框追加的框线说明。 */
  omitFullPageFrame?: boolean;
  /** 省略编译器对非整页 F 小格追加的框线说明。 */
  omitSmallFrames?: boolean;
}

/** 设置页可管理的一条版式;两个方向可以各自缺省。 */
export interface MangaCustomLayout extends FrameGuideOptions {
  id: string;
  description?: string;
  promptCaption?: string;
  promptMode?: 'llm'|'manual';
  useBboxCorners?: boolean;
  label?: string;
  /** 选择引导：这套版式适合什么节拍，拼进提示词清单。 */
  usage?: string;
  readingOrder?: string;
  portrait?: MangaPanel[];
  landscape?: MangaPanel[];
  /** 自定义画布尺寸；同时保存横竖版时，另一方向交换宽高。缺省沿用内置画布。 */
  canvas?: { width: number; height: number };
}

export interface ResolvedLayout extends MangaLayoutDef, FrameGuideOptions {
  id: string;
  canvas: { width: number; height: number };
}
