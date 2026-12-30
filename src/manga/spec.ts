import { type MangaSettings } from './layoutTypes';
import { resolveLayouts, planningLayouts } from './resolve';
import { buildMangaCatalog } from './catalog';

/**
 * 生成拼进后端规范的漫画协议段。
 *
 * 版式清单从当前设置现算:新增版式、停用版式都立即反映到下一次请求,
 * 不需要改这份文本,也不需要重载插件。
 */
export function buildMangaSpec(manga: MangaSettings, includeCatalog=true): string {
  const lines: string[] = [];
  lines.push('【版式清单与挑选】这一节由插件按当前启用的版式生成，未启用的版式不会出现；坐标由插件按画布查表注入，你不用写。');
  lines.push('- 从本轮清单选择 layout；每项用 slot 引用内框，多格填写 panel（从 1 起的格号或位置代号）。插件按版式填入坐标。');
  lines.push('- 每套版式的画布以该行标注尺寸为准，只选择与实际生成尺寸一致的版式。自定义画布不会自动改变 ComfyUI 工作流或预设尺寸。');
  if (manga.singleImageMode) {
    lines.push('- 每个 images 项独立全页单图。只选当前方向的全页单格，同轮可复用 ID，插件补 canvas 和 panel。');
    lines.push('- F是整图背景，C是完整内区，二者可同时使用但不重复整套背景。按实际需要取用C，不强填；文字项占用矩形C时可上下分泡。E仅在清单列出时存在，本轮不新增跨格或嵌入格。');
    lines.push('- 人物与文字区域允许重叠。先确定人物与关键部位，再在合法字区内写明气泡的具体位置；同侧字区不等于空白。必要时使用半透明气泡底色（semi-transparent bubble fill），字形保持清晰不透明；仍须避开脸、关键手势、接触点和重要道具。拟声贴声源，不固定放B。');
    lines.push('- 矩形字区多泡按实际轮廓上下分区；只有真正的非矩形区域才须分开选区。B与BL/BR的文字避免重复覆盖同一位置。图中标签不进入成品；每张tag独立写齐必要身份与当前状态，不依赖前图提示词。');
    if (includeCatalog) lines.push(buildMangaCatalog({portrait:planningLayouts(manga,'portrait'),landscape:planningLayouts(manga,'landscape')},manga.selectionNotes));
    return lines.join('\n');
  }
  lines.push('- 读取格式:版式 id｜格数｜画布｜用途｜读序；各格以整数格号标识；有语义的位置名括注，内框键即合法槽位，并列实际位置与空间比例。以本轮动态候选目录为准，历史清单不授予权限。');
  lines.push('- 挑法:先按所选事件的时序、信息量、互动关系与文字容量比较版式,再确定格数;不默认选择最少格。内容适合多格推进时选足够的独立格,内容简单时允许少格,不为凑格补编剧情。分配事件与对白严格沿该行给出的读序。');
  lines.push('- 槽位:F 格框 C 完整内区 S 实际主体区域 L/R 左右人物 O 道具音效 T/TL/TR 顶部字区 B 底部字区 BL/BR 左下/右下字区 ML/MR 侧边字区 E 允许小部分越线进格间留白。清单里没列出的槽位在该格不存在,填了会让这次生成失败。');
  lines.push('- 同类内框可有编号，如 S、S_2、O、O_2、TL、TL_2；每个完整键对应独立区域，编号不表示读序、人物数量或自动新增人物。仅使用该格清单中已有的完整键。');
  lines.push('- 连续人物以一个主体框统领；复杂姿势可用已有辅助框定位手、脚、袖口等局部，局部描述写明所属角色、部位与连接方向，保留覆盖该部位的服装，避免在局部框重复完整外貌或生成另一个人。');
  lines.push('- 每个 F 的 G1～G9 及合法矩形合并区均支持 character/object/text，字段按普通项目规则填写；几何与可用性见动态目录，G 不增加分格或读序。');
  lines.push('- 同一角色若有有意安排的巨大脸部特写与小比例身体等多尺度展示，分别绑定已有区域并写明同一身份的两处独立呈现，不将两处画成一具连体身体；普通局部辅助则保持与主体连续。');
  lines.push('- 用途与框内说明中的具体人物、地点、道具和动作属于参考示范,不是必须匹配的剧情条件。选版主要比较格形、时序、主次关系与容量,示范内容按原文替换;仍须遵守独立格与同刻嵌入格的区别。');
  lines.push('- 框用途是用户提供的内容分配说明：F 描述整格用途，其余键只作用于对应内框。结合原文与该说明选择内容，不把说明当作台词、旁白或可见印字，不新增槽位、坐标、剧情事件或参与者。空说明沿用槽位默认用途。');
  lines.push('- 字区按实际发言、说话人位置与读序选择 T/TL/TR/B/BL/BR/ML/MR；只有左侧人物说话时仅用左侧所需字区，右侧同理，不为沉默者、空位或配额创建 text 项与空气泡。字区可覆盖次要身体或衣物，不遮脸、关键手势、接触点或重要道具。');
  lines.push('- 每一格只能引用其清单中实际存在的槽位，删除的槽位不可使用。没有 T 时应从现有 TL/TR 选择上方字区，不要假定每格都有 T；没有任何字区时不要生成 text 项。');
  lines.push('- 左侧两泡优先 TL→BL，右侧两泡优先 TR→BR；更多台词可使用该侧现有 ML/MR 等字区，先规划实际读序，不机械按左右交替。BL/BR 是独立字区，仅在清单列出时使用，不与整块 B 混用覆盖同一区域。');
  lines.push('- O 给道具或音效。E 是有限越线(约 8px,只为贴边):越线时 caption 写明所属格与 limited border overlap into the gutter。');
  lines.push('- 跨格主体使用实际 S（或对应的 L/R、编号主体框），出框范围由已保存的区域决定。caption 写明所属格、跨越边界、连续身体与前后遮挡；描述不能改变槽位坐标，区域不足时调整版式。旧 X 仅保留历史编译兼容，新输出按当前清单选择实际槽位。');
  lines.push('- 嵌入格只呈现所属主格同一时刻的反应或局部,caption 写明 simultaneous inset;后续动作必须放进后续独立格,主格主体用收窄后的 C 或 S 避开嵌入框。');
  lines.push('- 相邻格避免无叙事理由的同机位、同景别与同人物占比。');
  if (includeCatalog) lines.push(buildMangaCatalog({portrait:resolveLayouts(manga,'portrait'),landscape:resolveLayouts(manga,'landscape')},manga.selectionNotes));
  return lines.join('\n');
}
