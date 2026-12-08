/* ============================================================================

 * 遮天楼层.js —— 《遮天宇宙·卡+重制版》楼层十二类语义标签渲染器（BP-04 / Stage 3）

 * 契约：docs/runtime-interface-contract.md §5

 *   - 正则把 <content> / <UpdateVariable> 换成占位 div，无 <content> 外壳时智能兜底渲染

 *   - 模型 / 玩家文本一律 createElement + textContent，不拼 innerHTML

 *   - 样式只写在 .zt-fl（.zt-floor / .zt-upd / .zt-micro-root）下；随六款圣物皮肤换色

 *   - 图片资源通过 W.__ZT_ART_GET__（监听 zt-art-ready）与 ./art/ 兜底解析，零重复 Base64 嵌入

 *   - 快捷微栏仅调用 fillTavernInput 写入 #send_textarea，绝不代发

 * 对外：W.ZTFloor = { renderFloor(mesEl, rawText, statData), renderAll(), destroy() }

 * ========================================================================== */

(() => {

  'use strict';



  const W = (() => {

    try {

      if (window.parent && window.parent !== window && window.parent.document) return window.parent;

    } catch (_) {}

    return window;

  })();

  const D = W.document;

  // BEGIN DISPLAY LABELS

  function cleanActTitle(value) {

    const text = String(value ?? '').trim();

    const id = /^(?:([ZWS])(\d{2})(?:-(\d{2}))?|(DL|XG|SH|TG|HG|DC)(?:-(\d{2}))?)(?=\s|$)\s*/i.exec(text);

    if (!id) return text;

    if (text.length > id[0].length) return text.slice(id[0].length);

    const books = { Z:'遮天', W:'乱古', S:'圣墟', DL:'帝落', XG:'仙古', SH:'神话', TG:'太古', HG:'荒古', DC:'断层' };

    return books[(id[1] || id[4]).toUpperCase()] + (id[2] ? '·第'+Number(id[2])+'卷' : '') + (id[3] || id[5] ? '·第'+Number(id[3] || id[5])+'幕' : '');

  }

  function formatChapCode(value) {

    const books = { 'Z-C':'遮天', 'W-C':'乱古', 'S-C':'圣墟', 'DL-S':'帝落', 'XG-S':'仙古', 'SH-S':'神话', 'TG-S':'太古', 'HG-S':'荒古', 'DC-S':'断层' };

    const label = (prefix,number) => books[prefix]+'·第'+Number(number)+(prefix.endsWith('C') ? '章' : '节');

    return String(value ?? '').replace(/\b([ZWS]-C|(?:DL|XG|SH|TG|HG|DC)-S)(\d+)(?:\s*(?:\.\.|[–—~～至-])\s*(?:([ZWS]-C|(?:DL|XG|SH|TG|HG|DC)-S))?(\d+))?(?![A-Za-z0-9])/g,

      (_,prefix,first,other,last) => !last ? label(prefix,first) : other && other !== prefix ? label(prefix,first)+'–'+label(other,last) : books[prefix]+'·第'+Number(first)+'–'+Number(last)+(prefix.endsWith('C') ? '章' : '节'));

  }

  function cleanRankLabel(value) {

    const names = ['超脱路尽','路尽仙帝','准仙帝境','无上仙王','红尘真仙','极道至尊','准帝九重','圣道横渡','仙台王者','筑基秘境'];

    return String(value ?? '').replace(/\bR([0-9])\b/gi, (_,n)=>names[n]);

  }

  function formatErasText(value) {

    const names = ['帝落','仙古','乱古','神话','太古','荒古','遮天','断层','圣墟'];

    return String(value ?? '').replace(/\bE0\s*[–—~-]\s*E8\b/g,'九大纪元')

      .replace(/\bE([0-8])\b(?:[ \t]+(?=E[0-8]\b))?/g,(match,n)=>names[n]+(/\s$/.test(match) ? ' · ' : ''));

  }

  function cnLevel(value) {

    return ['零重','一重','二重','三重','四重'][Math.min(4,Math.max(0,Math.trunc(Number(value) || 0)))];

  }

  // 只格式化呈现给读者的字符串。存档值、筛选键、补丁原文和调试标题由各调用处保留。

  function formatSceneText(value, resolveRole) {

    const text = String(value ?? '');

    if (!/[A-Za-z]/.test(text)) return text;

    const volBooks = { Z:'遮天', W:'乱古', S:'圣墟' };

    return cleanRankLabel(formatErasText(formatChapCode(text)))

      .replace(/\b([ZWS])(\d{2})\s*([\/–—~-])\s*(?:(\1)(\d{2})|(\d{2}))\b/g, (m,b,v1,sep,b2,v2a,v2b) => {

        if (!b2 && sep === '-' && !/\s/.test(m)) return m;

        return volBooks[b]+'·第'+Number(v1)+(sep === '/' ? '/' : '–')+Number(v2a || v2b)+'卷';

      })

      .replace(/\b(?:[ZWS]\d{2}(?:-\d{2})?|(?:DL|XG|SH|TG|HG|DC)-\d{2})\b(?![-\w])([ \t]*)/g,

        (full,space,offset,whole) => {

          const code = full.slice(0,full.length-space.length);

          if (offset === 0 && space && !/[，。；]/.test(whole) && /[\u3400-\u9fff]/.test(whole[offset+full.length] || '')) return '';

          return cleanActTitle(code)+space;

        })

      .replace(/(帝落|仙古|乱古|神话|太古|荒古|遮天|断层|圣墟)[ \t]+\1·/g,'$1·')

      .replace(/(?<![#A-Za-z0-9-])C(\d{3,4})(?:\s*(?:\.\.|[–—~～至-])\s*C?(\d{3,4}))?(?![A-Za-z0-9])/g,

        (_,first,last) => last ? '第'+Number(first)+'–'+Number(last)+'章' : '第'+Number(first)+'章')

      .replace(/[ \t]*\bLv\.\s*([0-4])(\+)?[ \t]*/gi,(full,n,plus,offset,whole) =>

        cnLevel(n)+(plus && !whole.slice(offset+full.length).startsWith('以上') ? '以上' : ''))

      .replace(/\b([SAB])\s*档/g,(_,grade)=>({S:'天命主脉',A:'当世名宿',B:'红尘群像'}[grade]))

      .replace(/\bCHAR-[A-Z0-9]+(?:-[A-Z0-9]+)*/gi,id=>resolveRole?.(id) || '未具名人物');

  }

  // END DISPLAY LABELS

  const SELF = window;



  try { if (W.ZTFloor && typeof W.ZTFloor.destroy === 'function') W.ZTFloor.destroy(); } catch (_) {}



  // ─────────────────────────── 1. 小工具 ───────────────────────────

  const SVGNS = 'http://www.w3.org/2000/svg';

  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  const asArr = (v) => (Array.isArray(v) ? v : (v == null || v === '' ? [] : [v]));

  const S = (v) => (v == null ? '' : String(v));

  const cut = (v, n) => { const t = S(v); return t.length > n ? t.slice(0, Math.max(1, n - 1)) + '…' : t; };

  const get = (o, path, d) => {

    let cur = o;

    for (const k of path.split('.')) { if (cur == null || typeof cur !== 'object') return d; cur = cur[k]; }

    return cur == null ? d : cur;

  };

  function hashStr(str) {

    let x = 2166136261 >>> 0;

    for (let i = 0; i < str.length; i++) { x ^= str.charCodeAt(i); x = Math.imul(x, 16777619) >>> 0; }

    return x >>> 0;

  }

  function hexA(hex, a) {

    const m = /^#?([0-9a-f]{6})$/i.exec(S(hex));

    if (!m) return 'rgba(128,128,128,' + a + ')';

    const n = parseInt(m[1], 16);

    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';

  }

  function applyAttrs(el, attrs) {

    if (!attrs) return;

    for (const k of Object.keys(attrs)) {

      const v = attrs[k];

      if (v == null || v === false) continue;

      if (k === 'class') el.setAttribute('class', v);

      else if (k === 'text') el.textContent = S(v);

      else if (k === 'on') { for (const ev of Object.keys(v)) el.addEventListener(ev, v[ev]); }

      else if (k === 'style') { for (const p of Object.keys(v)) el.style.setProperty(p, S(v[p])); }

      else el.setAttribute(k, v === true ? '' : S(v));

    }

  }

  function addKids(el, kids) {

    for (const kid of kids) {

      if (kid == null || kid === false) continue;

      if (Array.isArray(kid)) addKids(el, kid);

      else if (typeof kid === 'string' || typeof kid === 'number') el.appendChild(D.createTextNode(String(kid)));

      else el.appendChild(kid);

    }

  }

  function h(tag, attrs, ...kids) { const el = D.createElement(tag); applyAttrs(el, attrs); addKids(el, kids); return el; }

  function s(tag, attrs, ...kids) { const el = D.createElementNS(SVGNS, tag); applyAttrs(el, attrs); addKids(el, kids); return el; }

  function clear(el) { while (el && el.firstChild) el.removeChild(el.firstChild); return el; }

  function warn(e) { try { console.warn('[遮天楼层]', e); } catch (_) {} }



  // ─────────────────────────── 2. 皮肤、原画索引与样式 ───────────────────────────

  const SKINS = {

    tongguan: { dark: true, bg: '#080C0E', bg2: '#0F1719', bg3: '#172225', ink: '#E6E0D4', ink2: '#98A39B', pri: '#3B7A6C', sec: '#C89B40', line: '#4C5A4E', gold: '#C89B40', warn: '#C8553A' },

    muqi: { dark: true, bg: '#100D09', bg2: '#1A150D', bg3: '#261E12', ink: '#F2EAD8', ink2: '#B3A688', pri: '#D4A24C', sec: '#B83328', line: '#5E4A22', gold: '#D4A24C', warn: '#D0452F' },

    zhuofeng: { dark: false, bg: '#EFE9DC', bg2: '#E6DECC', bg3: '#DBD1BA', ink: '#1C1B18', ink2: '#5E594E', pri: '#3F6246', sec: '#8A5A2B', line: '#B5A98C', gold: '#8A5A2B', warn: '#9E3A26' },

    baiyi: { dark: false, bg: '#F7F6F4', bg2: '#EDECE8', bg3: '#E1E0DB', ink: '#22252A', ink2: '#6B7078', pri: '#9E2B25', sec: '#6A7B8A', line: '#C4C6C8', gold: '#9A8250', warn: '#9E2B25' },

    dahuang: { dark: true, bg: '#130E0A', bg2: '#1D1610', bg3: '#2A1F16', ink: '#EDE3D2', ink2: '#AD9E86', pri: '#D97B29', sec: '#8BC34A', line: '#5A4330', gold: '#D9A441', warn: '#D8502A' },

    shiguan: { dark: true, bg: '#0A1017', bg2: '#111A24', bg3: '#1A2633', ink: '#DCE6F0', ink2: '#8FA0B3', pri: '#4CA6E8', sec: '#2FA87E', line: '#34475C', gold: '#C9B26A', warn: '#D06A5A' },

  };

  const ERA_CODES = ['帝落', '仙古', '乱古', '神话', '太古', '荒古', '遮天', '断层', '圣墟'];

  const ERA_SKIN = ['dahuang', 'dahuang', 'dahuang', 'muqi', 'tongguan', 'baiyi', 'tongguan', 'shiguan', 'shiguan'];

  const TIER_COLOR = { 白: '#D8D6CC', 黄: '#D6B04A', 紫: '#9160D6', 红: '#C9463C', 金: '#F0C24A', 彩: '#D4A853', 厄: '#6E7B45', 绝: '#9E2B25' };

  const TIER_ART = { 白: 'tier-white', 黄: 'tier-yellow', 紫: 'tier-purple', 红: 'tier-red', 金: 'tier-gold', 彩: 'tier-color', 厄: 'tier-bane', 绝: 'tier-doom' };

  const SKILL_ART = { nine: 'emblem-skill-nine', emperor: 'emblem-skill-emperor', fierce: 'emblem-skill-fierce', domain: 'emblem-skill-domain', phenom: 'emblem-skill-phenom' };

  const GAZE_NAMES = ['天机潜隐', '心念微澜', '道痕警告', '帝影阻截', '堤坝对弈'];

  const NINE = '临兵斗者皆数组前行';



  // 177 张秘境地貌与城池原画映射（vol-* 162 [含 E6 48 张] + place-* 12 + atlas-* 2 + plan-* 3 + volume-e6-world）

  const LOCAL_SCENE_PLATES = {

    'SP-ZT-COSMOS': 'volume-e6-world',

    'SP-ZT-SHENGCHENG': 'atlas-shengcheng', 'SP-ZT-TAIXUAN': 'place-taixuan',

    'SP-ZT-YAOCHI': 'place-yaochi', 'SP-ZT-YAOGUANG': 'place-yaoguang',

    'SP-ZT-JIJIA': 'place-jijia', 'SP-ZT-ZISHAN': 'plan-zishan',

    'SP-WM-SHICUN': 'plan-shicun', 'SP-SX-KUNLUN': 'plan-kunlun',

  };

  const LEGACY_PLACE_FALLBACKS = {

    'SP-ZT-JIANGJIA': 'place-jiangjia', 'SP-ZT-LINGXU': 'place-lingxu',

    'SP-ZT-TAICHU': 'place-taichu', 'SP-ZT-HUANGGU': 'place-huanggu',

    'SP-ZT-HUOYU': 'place-huoyu', 'SP-ZT-QINLING': 'place-qinling',

    'SP-ZT-TIANTING': 'place-tianting', 'SP-ZT-XIMO': 'place-ximo',

    'SP-ZT-KUNLUN': 'plan-kunlun',

  };

  const LEGACY_STEM_FALLBACKS = {

    'vol-zt-jiangjia': 'place-jiangjia', 'vol-zt-lingxu': 'place-lingxu',

    'vol-zt-taichu': 'place-taichu', 'vol-zt-huanggu': 'place-huanggu',

    'vol-zt-huoyu': 'place-huoyu', 'vol-zt-qinling': 'place-qinling',

    'vol-zt-tianting': 'place-tianting', 'vol-zt-ximo': 'place-ximo',

    'vol-zt-kunlun': 'plan-kunlun',

  };

  const VOL_PLATE_IDS = [

    'SP-WM-COSMOS', 'SP-WM-8REALMS', 'SP-WM-WUWANGFU', 'SP-WM-BUTIANGE', 'SP-WM-BAIDUAN', 'SP-WM-XUSHEN',

    'SP-WM-BEIHAI', 'SP-WM-BULAOSHAN', 'SP-WM-HUOGUO', 'SP-WM-3000ZHOU', 'SP-WM-YUANTIAN', 'SP-WM-HUOSANG',

    'SP-WM-TIANREN', 'SP-WM-XIANDIAN', 'SP-WM-TIANXIAN-ACAD', 'SP-WM-XIANGU', 'SP-WM-HEIYUAN', 'SP-WM-JIUTIAN',

    'SP-WM-TIANSHEN-ACAD', 'SP-WM-WANGJIA', 'SP-WM-CHITIANG', 'SP-WM-TAICHU', 'SP-WM-BIANGUAN', 'SP-WM-ZANGDI',

    'SP-WM-YIYU', 'SP-WM-XIANYU', 'SP-WM-JIEHAI', 'SP-WM-ZHONGJI', 'SP-WM-MOLINGHU', 'SP-WM-YAODU',

    'SP-WM-ZULUSHUYUAN', 'SP-WM-XILING', 'SP-WM-TIANZHOU', 'SP-WM-MOZHOU', 'SP-WM-MINGTU', 'SP-WM-WUXINGZHOU',

    'SP-WM-QINGWEITIAN', 'SP-WM-SHENGYUAN', 'SP-WM-TIANYUAN', 'SP-WM-LEIDIAN-ABYSS', 'SP-WM-TIANTING', 'SP-WM-TIME-RIVER',

    'SP-SX-COSMOS', 'SP-SX-EARTH', 'SP-SX-TAISHAN', 'SP-SX-LONGHUSHAN', 'SP-SX-PENGLAI', 'SP-SX-SHUNCHANG',

    'SP-SX-XIAOYIN', 'SP-SX-DAMENG', 'SP-SX-XILIN-STAR', 'SP-SX-YAZIAN', 'SP-SX-LUNHUI', 'SP-SX-DAYIN',

    'SP-SX-YANGJIAN', 'SP-SX-FIRSTMT', 'SP-SX-BAIZU-WAR', 'SP-SX-TAIWU-MOUNT', 'SP-SX-TONGTIAN-FALL', 'SP-SX-HUNHE',

    'SP-SX-GUDIFU', 'SP-SX-SIJIFUTU', 'SP-SX-ZANGKENG', 'SP-SX-SHANGCANG', 'SP-SX-GAOYUAN', 'SP-SX-JIANGNING',

    'SP-SX-SHUANGZIFENG', 'SP-SX-MOON-RUIN', 'SP-SX-SHISHEN-MOUNT', 'SP-SX-BIXI-VALLEY', 'SP-SX-YONGZHOU', 'SP-SX-HEZHOU',

    'SP-SX-LONGWO', 'SP-SX-SHIGUAN-SPACE', 'SP-SX-TIME-FORK', 'SP-SX-DUOLUO-ALTAR', 'SP-SX-EARTH-REBORN',

    'SP-DL-GUJIE', 'SP-DL-DIBA', 'SP-DL-JIEHAI', 'SP-DL-BIAN', 'SP-DL-ZHONGJI',

    'SP-XG-9T10D', 'SP-XG-XIANMEN', 'SP-XG-ZAOCHUA', 'SP-XG-WANGCHENG', 'SP-XG-SHIXIONG', 'SP-XG-BIANGUAN',

    'SP-SH-TIANTING', 'SP-SH-JIUZUN', 'SP-SH-KUNLUN', 'SP-SH-ZANGXIAN', 'SP-SH-MINGTU', 'SP-SH-FENGGU',

    'SP-TG-BEIDOU', 'SP-TG-ZIWEI', 'SP-TG-FEIXIAN', 'SP-TG-SHENCAN', 'SP-TG-DOUZHAN', 'SP-TG-BUSI-DARK',

    'SP-HG-BEIDOU', 'SP-HG-YUHUA', 'SP-HG-NANCUN', 'SP-HG-YAOCHI-HENGYU', 'SP-HG-XUKONG-WAR', 'SP-HG-ZISHAN',

    'SP-HG-XIMO', 'SP-HG-GULU',

    'SP-ZT-BEIDOU', 'SP-ZT-EARTH', 'SP-ZT-YINGHUO', 'SP-ZT-ZIWEI', 'SP-ZT-HUOSANG', 'SP-ZT-GOUCHEN',

    'SP-ZT-YONGHENG', 'SP-ZT-FEIXIAN', 'SP-ZT-GULU', 'SP-ZT-DIFU', 'SP-ZT-DH-NAN', 'SP-ZT-DH-BEI',

    'SP-ZT-ZHONGZHOU', 'SP-ZT-XIMO', 'SP-ZT-BEIYUAN', 'SP-ZT-NANLING', 'SP-ZT-TIANTING', 'SP-ZT-HUANGGU',

    'SP-ZT-TAICHU', 'SP-ZT-BUSISHAN', 'SP-ZT-SHENXU', 'SP-ZT-XIANLING', 'SP-ZT-LUNHUIHAI', 'SP-ZT-ZANGTIANDAO',

    'SP-ZT-LINGXU', 'SP-ZT-YAODIFEN', 'SP-ZT-XIANGLONGDIAN', 'SP-ZT-JIANGJIA', 'SP-ZT-SHENGYA', 'SP-ZT-WANLONGCHAO',

    'SP-ZT-TIANXUAN', 'SP-ZT-QINLING', 'SP-ZT-YUAN-CITY', 'SP-ZT-DAKOU-OASIS', 'SP-ZT-HUOYU', 'SP-ZT-LIHUO-CAVE',

    'SP-ZT-KUNLUN', 'SP-ZT-LUSHAN', 'SP-ZT-PENGLAI', 'SP-ZT-SHASHOU-NEST', 'SP-ZT-DAXIA', 'SP-ZT-JIULI',

    'SP-ZT-BAWANGSHAN', 'SP-ZT-HUANGJIN-CAVE', 'SP-ZT-YAOZU-CAMP', 'SP-ZT-FIRST-CITY', 'SP-ZT-MYTH-ROAD', 'SP-ZT-XIANLU-GATE',

    'SP-DC-EARTH', 'SP-DC-LUNHUI', 'SP-DC-YANGJIAN', 'SP-DC-FIRSTMT', 'SP-DC-SHANGCANG-RIFT', 'SP-DC-KUNLUN-SEAL',

  ];

  const PLACE_PLATE_MAP = Object.assign({}, LOCAL_SCENE_PLATES);

  for (const id of VOL_PLATE_IDS) PLACE_PLATE_MAP[id] = 'vol-' + id.slice(3).toLowerCase();



  const LOC_KEYWORD_PLATES = [

    [/圣城|石坊/, 'atlas-shengcheng'], [/太玄|拙峰|星峰/, 'place-taixuan'], [/瑶池/, 'place-yaochi'],

    [/摇光/, 'place-yaoguang'], [/姬家/, 'place-jijia'], [/紫山|古皇山/, 'plan-zishan'],

    [/石村/, 'plan-shicun'], [/北斗五域|东荒五域|北斗总览|北斗域图/, 'atlas-beidou-domains'],

    [/姜家/, 'vol-zt-jiangjia'], [/灵墟洞天|灵墟/, 'vol-zt-lingxu'], [/原始废墟|妖帝坟|妖帝阳坟/, 'vol-zt-yaodifen'],

    [/青铜仙殿|仙殿深渊/, 'vol-zt-xianglongdian'], [/太初古矿|太初/, 'vol-zt-taichu'], [/荒古禁地|九圣山/, 'vol-zt-huanggu'],

    [/不死山/, 'vol-zt-busishan'], [/神墟/, 'vol-zt-shenxu'], [/仙陵/, 'vol-zt-xianling'],

    [/轮回海/, 'vol-zt-lunhuihai'], [/葬天岛/, 'vol-zt-zangtiandao'], [/圣崖/, 'vol-zt-shengya'],

    [/万龙巢|火麟洞|血凰山|神蚕岭|原始湖|太古皇族祖地/, 'vol-zt-wanlongchao'],

    [/天璇遗址|紫府圣地|天璇/, 'vol-zt-tianxuan'], [/秦岭|化仙池|秦门/, 'vol-zt-qinling'],

    [/北域源城|源城/, 'vol-zt-yuan-city'], [/十三大寇|大寇绿洲/, 'vol-zt-dakou-oasis'],

    [/火域|九重焰/, 'vol-zt-huoyu'], [/金霞洞天|离火洞|马云旧窟/, 'vol-zt-lihuo-cave'],

    [/地球·昆仑|昆仑成仙地/, 'vol-zt-kunlun'], [/庐山|函谷关/, 'vol-zt-lushan'],

    [/东海蓬莱|蓬莱|三仙岛/, 'vol-zt-penglai'], [/地狱与人世间|杀手神朝|人世间/, 'vol-zt-shashou-nest'],

    [/叶凡天庭|天庭总坛|北域源阙/, 'vol-zt-tianting'], [/大夏皇都|太皇阁|大夏/, 'vol-zt-daxia'],

    [/九黎神朝|九黎/, 'vol-zt-jiuli'], [/霸体祖星|霸王山/, 'vol-zt-bawangshan'],

    [/黄金窟/, 'vol-zt-huangjin-cave'], [/妖族青莲|青莲驻地|秦瑶孤峰/, 'vol-zt-yaozu-camp'],

    [/古路第一城|接引关/, 'vol-zt-first-city'], [/神话古路|帝关战场/, 'vol-zt-myth-road'],

    [/成仙路|成仙路裂隙/, 'vol-zt-xianlu-gate'], [/须弥|西漠|大雷音/, 'vol-zt-ximo'],

    [/东荒南域/, 'vol-zt-dh-nan'], [/东荒北域|北域赤地/, 'vol-zt-dh-bei'],

    [/中州|奇士府|四大皇朝/, 'vol-zt-zhongzhou'], [/北原|冰川|黄金家族/, 'vol-zt-beiyuan'],

    [/南岭|妖皇殿|天帝山/, 'vol-zt-nanling'], [/人族星空古路|星空古路/, 'vol-zt-gulu'],

    [/冥尊地府|地府/, 'vol-zt-difu'], [/荧惑古星|荧惑/, 'vol-zt-yinghuo'],

    [/紫微古星|紫微星域|紫微/, 'vol-zt-ziwei'], [/火桑古星|火桑/, 'vol-zt-huosang'],

    [/勾陈古星|勾陈/, 'vol-zt-gouchen'], [/永恒星域|永恒古星/, 'vol-zt-yongheng'],

    [/飞仙古星|飞仙星/, 'vol-zt-feixian'], [/北斗葬帝星|北斗古星|北斗/, 'vol-zt-beidou'],

    [/洪荒古星|泰山|地球/, 'vol-zt-earth'], [/后荒古人间宇宙|遮天星海|人间宇宙/, 'volume-e6-world'],

    [/昆仑/, 'plan-kunlun'],

  ];



  // 23 款金手指原画映射

  const GF_SPECS = [

    ['gf-01', '万古未来模拟器', ['未来模拟器', '模拟器'], 'mirror'],

    ['gf-02', '源天寻龙鉴', ['寻龙鉴'], 'mirror'],

    ['gf-03', '天机因果账簿', ['因果账簿'], 'mirror'],

    ['gf-04', '周天星斗推演盘', ['推演盘'], 'plaque'],

    ['gf-05', '大梦万古轮回镜', ['轮回镜'], 'mirror'],

    ['gf-06', '天机轮盘抽奖', ['诸天气运抽奖', '天机轮盘', '轮盘抽奖', '轮盘'], 'coffer'],

    ['gf-07', '大道造化熔炉', ['造化熔炉', '熔炉'], 'coffer'],

    ['gf-08', '昆仑仙珍百草园', ['百草园'], 'plaque'],

    ['gf-09', '万古名场面天道打卡', ['名场面打卡', '天道打卡'], 'plaque'],

    ['gf-10', '诸天奇珍暗拍行', ['奇珍暗拍行', '暗拍行'], 'coffer'],

    ['gf-11', '道果破限加点', ['破限加点'], 'plaque'],

    ['gf-12', '天命词条掠夺与赐福', ['词条掠夺', '掠夺与赐福'], 'plaque'],

    ['gf-13', '万道顿悟菩提台', ['菩提台'], 'plaque'],

    ['gf-14', '斩尸涅槃蜕变炉', ['蜕变炉'], 'coffer'],

    ['gf-15', '诸天法相共鸣碑', ['法相共鸣碑'], 'plaque'],

    ['gf-16', '红尘百炼心魔劫台', ['心魔劫台'], 'plaque'],

    ['gf-17', '诸天岁月映照群', ['岁月映照群', '映照群'], 'stele'],

    ['gf-18', '岁月道果化身', ['道果化身'], 'stele'],

    ['gf-19', '天庭封神敕令榜', ['封神敕令榜'], 'stele'],

    ['gf-20', '护道残魂寄宿戒', ['护道残魂', '寄宿戒'], 'stele'],

    ['gf-21', '纪元信标锚点仪', ['纪元信标', '锚点仪'], 'stele'],

    ['gf-22', '众生愿力香火鼎', ['愿力香火鼎', '香火鼎'], 'stele'],

    ['gf-custom', '无字天书·自定义金手指铸造台', ['无字天书', '自定义金手指', '自定义'], 'plaque'],

  ];



  // 25 件唯一重宝映射

  const TREASURE_SPECS = [

    ['WM-ITEM-01', '原始真解·神引篇骨块', ['神引篇']],

    ['WM-ITEM-02', '原始真解·超脱篇（万灵图）', ['超脱篇', '万灵图', '原始真解']],

    ['WM-ITEM-03', '小塔（荒塔四层残身）', ['小塔', '荒塔']],

    ['WM-ITEM-04', '大罗剑胎', ['剑胎']],

    ['WM-ITEM-05', '雷击烂木箱', ['烂木箱']],

    ['WM-ITEM-06', '北海鲲鹏原始符骨', ['鲲鹏符骨', '鲲鹏原始符骨']],

    ['WM-ITEM-07', '无终仙钟', ['无终钟']],

    ['WM-ITEM-08', '十界图', []],

    ['WM-ITEM-09', '白龟驮仙长生药株', ['白龟驮仙']],

    ['ZT-ITEM-01', '荧惑大雷音寺菩提子', ['菩提子']],

    ['ZT-ITEM-02', '妖帝坟成仙鼎残片（绿铜块）', ['绿铜块', '成仙鼎绿铜块', '成仙鼎残片', '绿铜']],

    ['ZT-ITEM-03', '青铜仙殿玄黄万物母气源根', ['万物母气源根', '万物母气根', '母气源根', '母气根']],

    ['ZT-ITEM-04', '紫山《源天书》银书母本', ['源天书银书', '源天书']],

    ['ZT-ITEM-05', '荒古禁地九妙不死药圣果', ['九妙不死药', '九妙神药果', '九妙圣果']],

    ['ZT-ITEM-06', '圣城麒麟不死神药种子', ['麒麟不死神药种子', '麒麟神药种子']],

    ['ZT-ITEM-07', '不死山悟道古茶树心茶棺', ['悟道古茶树心', '悟道茶棺', '茶棺']],

    ['ZT-ITEM-08', '圣崖无始封神榜', ['封神榜']],

    ['ZT-ITEM-09', '圣崖《行字秘》古玉书载体', ['行字秘古卷', '行字秘玉书']],

    ['ZT-ITEM-10', '吞天魔罐（含罐身与魔盖）', ['吞天魔罐', '魔罐盖']],

    ['ZT-ITEM-11', '紫山无始钟', ['无始钟']],

    ['SX-ITEM-01', '青铜昆仑石罐（石盒）', ['青铜昆仑石罐', '昆仑石罐', '石罐', '石盒']],

    ['SX-ITEM-02', '石罐紫金种子', ['紫金种子']],

    ['SX-ITEM-03', '石罐干瘪种子与第三颗种子', ['干瘪种子', '第三颗种子']],

    ['SX-ITEM-04', '昆仑金刚琢（母金镯）', ['昆仑金刚琢', '金刚琢', '母金镯']],

    ['SX-ITEM-05', '《场域天书》残卷母本', ['场域天书']],

  ];



  function storyEraIndex(tok, ctx) {

    const eid = S(get(ctx?.stat, '时空.当前纪元ID', '')).trim().toUpperCase();

    const m = /^E([0-8])$/.exec(eid);

    if (m) return Number(m[1]);

    const ecode = S(tok?.attrs?.era || get(ctx?.stat, '时空.当前纪元码', '')).trim();

    return ERA_CODES.indexOf(ecode);

  }

  function resolveStoryPlateCandidates(tok, ctx) {

    const out = [];

    const push = (s) => { if (s && !out.includes(s)) out.push(s); };

    const locId = S(get(ctx?.stat, '时空.所在地点ID', '')).trim().toUpperCase();

    if (locId && PLACE_PLATE_MAP[locId]) {

      push(PLACE_PLATE_MAP[locId]);

      if (LEGACY_PLACE_FALLBACKS[locId]) push(LEGACY_PLACE_FALLBACKS[locId]);

    } else {

      const hint = S(tok?.attrs?.loc) + ' ' + S(get(ctx?.stat, '时空.当前大地点', '')) + ' ' + S(tok?.body);

      for (const [re, stem] of LOC_KEYWORD_PLATES) {

        if (re.test(hint)) {

          push(stem);

          if (LEGACY_STEM_FALLBACKS[stem]) push(LEGACY_STEM_FALLBACKS[stem]);

          break;

        }

      }

    }

    const eraIdx = storyEraIndex(tok, ctx);

    if (eraIdx >= 0) push('volume-e' + eraIdx + '-world');

    return out;

  }

  function resolveStoryPlate(tok, ctx) {

    return resolveStoryPlateCandidates(tok, ctx)[0] || '';

  }

  function resolveGfSpec(gfAttr, actionAttr) {

    const q = S(gfAttr).trim();

    const low = q.toLowerCase();

    for (const [id, name, aliases, layout] of GF_SPECS) {

      if (low === id || q === name || aliases.some((a) => q.includes(a))) {

        return { id, name, layout };

      }

    }

    const act = S(actionAttr);

    let layout = 'plaque';

    if (/抽奖|轮盘|熔炼|熔炉|暗拍|竞拍|蜕变炉/.test(q + act)) layout = 'coffer';

    else if (/推演|模拟|分支|寻龙|测算|入梦/.test(q + act)) layout = 'mirror';

    else if (/映照|传音|留痕|化身|敕封|指点|香火|信标/.test(q + act)) layout = 'stele';

    return { id: 'gf-custom', name: q || '无字天书', layout };

  }

  const CO_STUDY_ITEMS = new Set(['WM-ITEM-06', 'ZT-ITEM-04', 'ZT-ITEM-09', 'SX-ITEM-05']);

  function resolveTreasureSpec(idAttr, nameAttr) {

    const idRaw = S(idAttr).trim().toUpperCase();

    const nameQ = S(nameAttr).trim();

    const codeHit = /\b((?:WM|ZT|SX)-ITEM-\d{2})\b/i.exec(idRaw + ' ' + nameQ);

    const idQ = codeHit ? codeHit[1].toUpperCase() : idRaw;

    for (const [itemId, name, aliases] of TREASURE_SPECS) {

      const excl = CO_STUDY_ITEMS.has(itemId) ? '可共参秘术载体' : '唯一实体';

      if (idQ && idQ === itemId) return { itemId, name, excl, stem: 'treasure-' + itemId.toLowerCase() };

      if (nameQ && (nameQ === name || name.includes(nameQ) || aliases.some((a) => nameQ.includes(a)))) {

        return { itemId, name, excl, stem: 'treasure-' + itemId.toLowerCase() };

      }

    }

    return { itemId: idQ || '', name: nameQ || '无名重宝', excl: '', stem: '' };

  }



  function skinTexture(id, k) {

    switch (id) {

      case 'tongguan': return 'radial-gradient(circle at 12% 18%,' + hexA(k.pri, 0.2) + ' 0,transparent 46%),radial-gradient(circle at 88% 86%,' + hexA(k.pri, 0.13) + ' 0,transparent 42%)';

      case 'muqi': return 'linear-gradient(180deg,' + hexA(k.pri, 0.14) + ' 0,transparent 42%),repeating-linear-gradient(90deg,' + hexA(k.pri, 0.08) + ' 0 1px,transparent 1px 11px)';

      case 'zhuofeng': return 'repeating-linear-gradient(94deg,' + hexA(k.sec, 0.05) + ' 0 1px,transparent 1px 7px),linear-gradient(180deg,rgba(255,255,255,.25),transparent 60%)';

      case 'baiyi': return 'linear-gradient(180deg,rgba(255,255,255,.6),transparent 50%),radial-gradient(circle at 97% 8%,' + hexA(k.pri, 0.1) + ' 0,transparent 24%)';

      case 'dahuang': return 'repeating-linear-gradient(115deg,' + hexA(k.pri, 0.06) + ' 0 1px,transparent 1px 23px),repeating-linear-gradient(28deg,' + hexA(k.ink, 0.035) + ' 0 1px,transparent 1px 31px)';

      default: return 'repeating-linear-gradient(0deg,' + hexA(k.pri, 0.05) + ' 0 1px,transparent 1px 28px),repeating-linear-gradient(90deg,' + hexA(k.pri, 0.04) + ' 0 1px,transparent 1px 28px)';

    }

  }

  function skinVars(id) {

    const k = SKINS[id];

    return '--zt-skin-pri:' + k.pri + ';--zt-skin-foil:' + k.gold + ';--zt-bg:' + k.bg + ';--zt-bg2:' + k.bg2 + ';--zt-bg3:' + k.bg3 + ';--zt-ink:' + k.ink + ';--zt-ink2:' + k.ink2

      + ';--zt-pri:' + k.pri + ';--zt-sec:' + k.sec + ';--zt-line:' + k.line + ';--zt-gold:' + k.gold + ';--zt-warn:' + k.warn

      + ';--zt-glow:' + hexA(k.sec, 0.22) + ';--zt-veil:' + hexA(k.ink, 0.06) + ';--zt-tex:' + skinTexture(id, k) + ';';

  }

  function buildCss() {

    const R = '.zt-fl';

    const out = [];

    const add = (sel, body) => out.push(sel.split(',').map((x) => R + (x.startsWith('&') ? x.slice(1) : ' ' + x)).join(',') + '{' + body + '}');

    out.push(R + '{' + skinVars('tongguan') + '--zt-fs:1;--zt-n:6px;display:block;font-family:"Noto Serif SC","Source Han Serif SC","Songti SC","STSong","SimSun",serif;font-size:calc(1em*var(--zt-fs));line-height:1.75;text-align:left;box-sizing:border-box;max-width:100%}');

    for (const id of Object.keys(SKINS)) out.push(R + '[data-zt-skin="' + id + '"]{' + skinVars(id) + '}');

    out.push(`

.zt-fl {

  container-type:inline-size; container-name:zt-floor;

  --zt-base:#12201e; --zt-muted:#ded8c8; --zt-foil:#f4d385;

  --zt-hairline:rgba(200,172,109,.42); --zt-highlight:rgba(255,247,214,.11);

  --zt-glass:rgba(18,32,30,.88); --zt-shade:rgba(12,23,23,.3);

}

.zt-fl[data-zt-host="dark"] {--zt-ink:#f7f3e7}

.zt-fl[data-zt-host="light"] {

  --zt-base:#f6f0e1; --zt-ink:#24211a; --zt-muted:#493f34; --zt-foil:#604318;

  --zt-hairline:rgba(94,72,31,.38); --zt-highlight:rgba(255,255,255,.70);

  --zt-glass:rgba(246,240,225,.89); --zt-shade:rgba(242,232,205,.25);

}

.zt-fl[data-zt-host] {

  --zt-ink2:var(--zt-muted); --zt-gold:var(--zt-foil);

  --zt-bg:var(--zt-base); --zt-bg2:var(--zt-base); --zt-bg3:var(--zt-base); --zt-line:var(--zt-hairline);

  --zt-pri:var(--zt-foil); --zt-sec:var(--zt-foil); --zt-warn:var(--zt-foil);

}

@supports (color:color-mix(in oklch,white,black)) {

  .zt-fl[data-zt-host] {

    --zt-glass:color-mix(in oklch,var(--zt-base) 88%,transparent);

    --zt-gold:color-mix(in oklch,var(--zt-foil) 88%,var(--zt-skin-foil));

    --zt-pri:color-mix(in oklch,var(--zt-ink) 77%,var(--zt-skin-pri));

    --zt-sec:var(--zt-gold);

    --zt-warn:color-mix(in oklch,var(--zt-ink) 74%,#b44432);

    --zt-bg3:color-mix(in oklch,var(--zt-base) 88%,var(--zt-skin-pri));

  }

}

.zt-fl :is(.zt-p,.zt-say-b,.zt-story,.zt-cd,.zt-say-n,.zt-micro-wrap), .zt-fl.zt-upd {

  background-color:var(--zt-glass);

  background-image:linear-gradient(106deg,var(--zt-shade),transparent 68%),radial-gradient(ellipse at 100% 115%,var(--zt-shade),transparent 70%);

  -webkit-backdrop-filter:blur(12px) saturate(135%); backdrop-filter:blur(12px) saturate(135%);

  color:var(--zt-ink);

}

.zt-fl :is(.zt-cd,.zt-say-b,.zt-story), .zt-fl.zt-upd {

  border:1px solid var(--zt-hairline); box-shadow:inset 0 1px 0 var(--zt-highlight);

}

@supports not (backdrop-filter:blur(1px)) {

  .zt-fl :is(.zt-p,.zt-say-b,.zt-story,.zt-cd,.zt-say-n,.zt-micro-wrap), .zt-fl.zt-upd {background-color:var(--zt-base)}

}

`);

    add('[hidden]', 'display:none!important');

    add('*,*::before,*::after', 'box-sizing:border-box');

    add('button', 'font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;text-align:inherit');

    add('button:focus-visible,summary:focus-visible', 'outline:2px solid var(--zt-sec);outline-offset:2px');

    out.push(R + '.zt-floor{margin:.2em 0}');

    add('.zt-p', 'margin:.65em 0;padding:.5em clamp(.7em,2cqi,1.25em);border-radius:2px 10px 10px 2px;line-height:1.9;text-wrap:pretty;white-space:pre-wrap;overflow-wrap:anywhere');

    add('.zt-p strong', 'font-weight:700');

    add('.zt-p em', 'font-style:italic;opacity:.92');

    // 行内 {人名} 首字点金

    add('.zt-inline-quote', 'color:var(--zt-gold);font-weight:500');

    add('.zt-inline-name', 'display:inline;font-weight:600;color:var(--zt-ink);padding-inline:.05em');

    add('.zt-name-lead', 'position:relative;display:inline-block;color:var(--zt-gold);font-weight:700');

    add('.zt-name-lead::after', 'content:"";position:absolute;left:50%;bottom:-.08em;width:2px;height:2px;border-radius:50%;background:var(--zt-gold);transform:translateX(-50%)');

    // 通用卡片

    add('.zt-cd', 'position:relative;display:flex;gap:clamp(.65em,2cqi,1.2em);align-items:flex-start;margin:.85em 0;padding:.85em 1em;border-radius:4px 14px 6px 4px;overflow-wrap:anywhere;min-width:0;max-width:100%');

    add('.zt-cd-m', 'position:relative;z-index:1;flex:1 1 auto;min-width:0');

    add('.zt-cd-h', 'display:flex;flex-wrap:wrap;gap:.25em .5em;align-items:center;margin-bottom:.25em');

    add('.zt-cd-h b', 'font-size:1.05em;font-weight:700');

    add('.zt-cd-b', 'white-space:pre-wrap;overflow-wrap:anywhere;text-wrap:pretty');

    add('.zt-cd.zt-pending', 'opacity:.82;border-style:dashed');

    add('.zt-sub', 'font-size:.86em;color:var(--zt-ink2)');

    add('.zt-chip', 'display:inline-block;border:1px solid var(--zt-line);padding:0 .5em;font-size:.82em;line-height:1.6;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;vertical-align:middle;color:var(--zt-ink)');

    add('.zt-chip--gold', 'border-color:var(--zt-gold);color:var(--zt-gold)');

    add('.zt-chip--pri', 'border-color:var(--zt-pri);color:var(--zt-pri)');

    add('.zt-chip--warn', 'border-color:var(--zt-warn);color:var(--zt-warn)');

    add('.zt-chip--fill', 'background:var(--zt-gold);border-color:var(--zt-gold);color:var(--zt-bg)');

    add('.zt-badge', 'position:relative;z-index:1;flex:none;width:2.5em;height:2.5em;display:grid;place-items:center;font-size:1.22em;font-weight:700;line-height:1;color:var(--zt-gold);background:var(--zt-bg);border:1px solid var(--zt-gold);box-shadow:inset 0 0 0 2px var(--zt-bg),inset 0 0 0 3px var(--zt-gold)');

    add('.zt-badge--v', 'writing-mode:vertical-rl;font-size:.95em;letter-spacing:.12em;width:2.3em;height:3.1em');

    // ① 幕签：六款圣物皮肤边框 + 右侧暗透地貌衬底

    add('.zt-story', 'position:relative;isolation:isolate;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:clamp(.65em,2cqi,1.35em);margin:.45em 0 1em;padding:clamp(.85em,2.4cqi,1.4em);border-radius:4px 16px 4px 4px;min-width:0;overflow:hidden');

    add('.zt-story::after', 'content:"";position:absolute;inset:.36em;pointer-events:none;border-block-start:1px solid var(--zt-hairline);opacity:.65');

    add('.zt-story-plate', 'position:absolute;right:2px;top:2px;bottom:2px;width:46%;z-index:-1;pointer-events:none;overflow:hidden;opacity:.34;-webkit-mask-image:linear-gradient(90deg,transparent 0%,rgba(0,0,0,.45) 42%,rgba(0,0,0,.9) 100%);mask-image:linear-gradient(90deg,transparent 0%,rgba(0,0,0,.45) 42%,rgba(0,0,0,.9) 100%)');

    add('&[data-zt-host="light"] .zt-story-plate', 'opacity:.28');

    add('.zt-story-plate img', 'width:100%;height:100%;object-fit:cover;display:block;filter:contrast(1.06) saturate(.82)');

    add('.zt-era-seal', 'position:relative;z-index:1;flex:none;writing-mode:vertical-rl;padding:.25em .15em;font-weight:700;letter-spacing:.15em;line-height:1.1;color:var(--zt-bg);background:var(--zt-gold)');

    add('.zt-story-m', 'position:relative;z-index:1;flex:1 1 auto;min-width:0');

    add('.zt-story-act', 'display:block;font-size:.82em;color:var(--zt-gold);letter-spacing:.2em');

    add('.zt-story-t', 'display:block;font-size:clamp(1.12em,1em + .8cqi,1.52em);font-weight:700;letter-spacing:.06em;text-wrap:balance;overflow-wrap:anywhere');

    add('.zt-story-s', 'position:relative;z-index:1;flex:0 1 auto;min-width:0;text-align:right;font-size:.84em;color:var(--zt-ink2);overflow-wrap:anywhere;text-shadow:0 1px 2px var(--zt-bg)');

    // ② 对话帖：58px 苦海/境界神环头像 + 同人连续发言合并气泡

    add('.zt-say', 'display:flex;gap:.7em;align-items:flex-start;margin:1.05em 0;min-width:0');

    add('.zt-say--me', 'flex-direction:row-reverse');

    add('.zt-fava', 'flex:none;display:grid;place-items:center;width:58px;height:58px;border-radius:50%;overflow:hidden;border:2px solid var(--zt-ring-a,var(--zt-gold));background:var(--zt-bg3);color:var(--zt-gold);font-size:1.1em;font-weight:700;line-height:1;box-shadow:0 0 0 2px var(--zt-bg),0 0 0 4px var(--zt-ring-b,var(--zt-pri))');

    add('.zt-fava--me', 'border-radius:6px;box-shadow:0 0 0 2px var(--zt-bg),0 0 0 4px var(--zt-ring-a,var(--zt-gold))');

    add('.zt-fava img', 'width:100%;height:100%;max-width:none;object-fit:cover;display:block;margin:0;border:0;border-radius:0');

    add('.zt-say-c', 'min-width:0;max-width:min(72ch,calc(100% - 4.4em));display:flex;flex-direction:column;align-items:flex-start;gap:.3em');

    add('.zt-say--me .zt-say-c', 'align-items:flex-end');

    add('.zt-say-n', 'max-width:100%;min-height:30px;display:flex;align-items:center;gap:.42em;flex-wrap:wrap;padding:.08em .66em;border-radius:20px;font-size:.88em;font-weight:700;letter-spacing:.04em;overflow-wrap:anywhere');

    add('.zt-say--me .zt-say-n', 'justify-content:flex-end');

    add('.zt-say-style', 'min-height:28px;min-width:42px;display:inline-grid;place-items:center;padding:0 .55em;border:1px solid var(--zt-hairline);border-radius:99px;color:var(--zt-ink2);font:inherit;font-size:.86em;line-height:1;cursor:pointer');

    add('.zt-say-style:hover,.zt-say-style:focus-visible', 'color:var(--zt-gold);border-color:var(--zt-gold)');

    add('.zt-say-seal', 'display:inline-block;padding:0 .35em;border-radius:2px;font-size:.83em;color:var(--zt-base);background:var(--zt-gold)');

    add('.zt-say-realm', 'font-size:.86em;font-weight:400;color:var(--zt-ink2)');

    add('.zt-say-b', 'padding:.59em clamp(.8em,2cqi,1.25em);border-radius:3px 14px 12px 12px;white-space:pre-wrap;overflow-wrap:anywhere;min-width:2.4em;max-width:100%;line-height:1.78;text-wrap:pretty');

    add('.zt-say--me .zt-say-b', 'border-radius:14px 3px 12px 12px');

    add('.zt-say-translation', 'display:block;margin-top:.3em;color:var(--zt-ink2);font-size:.91em;line-height:1.62;text-wrap:pretty');

    add('.zt-code', 'white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%');

    // ③ 转场

    add('.zt-scene', 'display:flex;align-items:center;gap:.8em;margin:1.2em 0;color:inherit');

    add('.zt-scene::before,.zt-scene::after', 'content:"";flex:1 1 1em;height:1px;opacity:.5');

    add('.zt-scene::before', 'background:linear-gradient(90deg,transparent,currentColor)');

    add('.zt-scene::after', 'background:linear-gradient(270deg,transparent,currentColor)');

    add('.zt-scene-c', 'flex:0 1 auto;min-width:0;max-width:78%;text-align:center');

    add('.zt-yun', 'display:block;width:1.9em;height:.55em;margin:0 auto .1em;border:1px solid currentColor;border-bottom:0;border-radius:1.2em 1.2em 0 0;opacity:.55;position:relative');

    add('.zt-yun::after', 'content:"";position:absolute;left:55%;top:20%;width:.95em;height:.4em;border:1px solid currentColor;border-bottom:0;border-radius:1em 1em 0 0');

    add('.zt-scene-loc', 'display:block;font-size:.86em;letter-spacing:.14em;opacity:.85');

    add('.zt-scene-t', 'display:block;font-size:.92em;opacity:.78;overflow-wrap:anywhere');

    // ④ 秘术法阵：无框古器原画 + 扫光动效（未就绪时回退几何道纹法阵 SVG）

    add('.zt-relic', 'position:relative;z-index:1;flex:none;width:4.2em;height:4.2em;border:1px solid var(--zt-gold);background:#080C0E;padding:2px;overflow:hidden;display:grid;place-items:center;box-shadow:inset 0 0 0 1px rgba(200,155,64,.22)');

    add('.zt-relic img', 'width:100%;height:100%;object-fit:cover;display:block');

    add('.zt-relic svg', 'width:70%;height:70%;color:var(--zt-gold);display:block');

    add('.zt-skill', 'overflow:hidden;');

    add('.zt-skill-crest', 'position:relative;flex:none;width:4.8em;height:4.8em;display:grid;place-items:center;background:#080C0E;border:1px solid var(--zt-gold);padding:2px;overflow:hidden');

    add('.zt-skill-crest img', 'width:100%;height:100%;object-fit:cover;display:block');

    add('.zt-skill-crest svg', 'width:82%;height:82%;display:block;color:var(--zt-gold)');

    add('.zt-skill-crest::after', 'content:"";position:absolute;inset:-40%;background:linear-gradient(115deg,transparent 35%,rgba(240,194,74,.28) 50%,transparent 65%);transform:translateX(-120%);pointer-events:none');

    add('&[data-zt-motion="full"] .zt-enter .zt-skill-crest::after', 'animation:zt-fl-sweep 1.2s ease-out 1');

    // ⑤ 气运四套异构版式 + 天书命格古玉印实图（取消旧 CSS 彩虹圆圈）

    add('.zt-luck', 'position:relative;overflow:hidden;flex-direction:column;gap:.45em');

    add('.zt-luck-row', 'position:relative;z-index:1;display:flex;gap:.75em;align-items:center;width:100%;min-width:0');

    add('.zt-luck--trigger', 'padding:.52em .82em;gap:.35em');

    add('.zt-luck-seal', 'flex:none;width:3.8em;height:3.8em;border:1px solid var(--zt-tier);background:#080C0E;padding:2px;overflow:hidden;display:grid;place-items:center;box-shadow:inset 0 0 0 1px rgba(200,155,64,.28)');

    add('.zt-luck-seal img', 'width:100%;height:100%;object-fit:cover;display:block');

    add('.zt-luck-seal svg', 'width:68%;height:68%;color:var(--zt-tier);display:block');

    add('.zt-luck-evo', 'position:relative;z-index:1;display:flex;align-items:center;gap:.55em;flex-wrap:wrap;padding:.4em .55em;background:var(--zt-bg);border:1px solid var(--zt-line);width:100%');

    add('.zt-luck-old', 'padding:.15em .5em;border:1px dashed var(--zt-line);color:var(--zt-ink2);text-decoration:line-through;font-size:.86em');

    add('.zt-luck-pillar', 'display:inline-flex;align-items:center;gap:.25em;color:var(--zt-gold);font-size:.84em;font-weight:700');

    add('.zt-luck-new', 'padding:.15em .6em;border:1px solid var(--zt-tier);color:var(--zt-ink);background:var(--zt-bg3);font-weight:700;font-size:.9em');

    add('.zt-luck-chain', 'position:relative;z-index:1;display:flex;align-items:center;gap:.65em;padding:.35em .55em;background:var(--zt-bg);border:1px solid var(--zt-pri);width:100%');

    add('.zt-luck-chain svg', 'flex:none;width:4.2em;height:1.8em;color:var(--zt-gold)');

    add('.zt-luck-omen', 'position:relative;z-index:1;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.35em;width:100%');

    add('.zt-omen-step', 'padding:.24em .4em;text-align:center;font-size:.82em;border:1px solid var(--zt-line);background:var(--zt-bg);color:var(--zt-ink2)');

    add('.zt-omen-step.zt-on', 'border-color:var(--zt-warn);color:var(--zt-ink);font-weight:700;background:rgba(200,85,58,.18)');

    // ⑥ 注视（含遮天宝物或岁月眸光古镜小图）

    add('.zt-gaze', '--zt-gz:#C89B40;flex-direction:column;gap:.35em;padding-top:1.35em;border-color:var(--zt-gz)');

    add('.zt-gaze[data-mode="敌意"]', '--zt-gz:#E0622E');

    add('.zt-gaze[data-mode="护道"]', '--zt-gz:#F0C56A');

    add('.zt-gaze[data-mode="敌意"][data-lv="1"],.zt-gaze[data-mode="警示"][data-lv="1"]', '--zt-gz:#7FA8D0');

    add('.zt-gaze-rift', 'position:absolute;left:0;right:0;top:0;height:1.15em;color:var(--zt-gz);pointer-events:none');

    add('.zt-gaze-rift svg', 'display:block;width:100%;height:100%');

    add('.zt-gaze .zt-cd-h b', 'color:var(--zt-ink);color:color-mix(in oklch,var(--zt-ink) 82%,var(--zt-gz))');

    add('.zt-pips', 'display:inline-flex;gap:3px;vertical-align:middle');

    add('.zt-pip', 'width:.55em;height:.55em;border:1px solid var(--zt-gz)');

    add('.zt-pip.zt-on', 'background:var(--zt-gz)');

    add('.zt-gaze-body-row', 'display:flex;gap:.65em;align-items:flex-start;width:100%;min-width:0');

    add('.zt-gaze-shield-thumb', 'flex:none;width:48px;height:48px;border:1px solid var(--zt-gold);background:#080C0E;padding:2px;overflow:hidden;display:grid;place-items:center');

    add('.zt-gaze-shield-thumb img', 'width:100%;height:100%;object-fit:cover;display:block');

    // ⑦⑧⑨ 法旨 / 血脉 / 体质

    add('.zt-blood .zt-relic', 'border-color:var(--zt-warn)');

    add('.zt-phys .zt-relic', 'border-color:var(--zt-pri)');

    add('.zt-phen', 'font-weight:700;color:var(--zt-gold);letter-spacing:.08em');

    // ⑩ 编年（配纪元因果卷首底画）

    add('.zt-annals', 'position:relative;isolation:isolate;display:block;overflow:hidden');

    add('.zt-annals-plate', 'position:absolute;right:2px;top:2px;height:4.2em;width:48%;z-index:-1;pointer-events:none;overflow:hidden;opacity:.42;-webkit-mask-image:linear-gradient(90deg,transparent 0%,rgba(0,0,0,.55) 45%,rgba(0,0,0,.92) 100%);mask-image:linear-gradient(90deg,transparent 0%,rgba(0,0,0,.55) 45%,rgba(0,0,0,.92) 100%)');

    add('.zt-annals-plate img', 'width:100%;height:100%;object-fit:cover;display:block');

    add('.zt-annals-l', 'list-style:none;margin:.45em 0 0;padding:0;counter-reset:zt-an');

    add('.zt-annals-l li', 'counter-increment:zt-an;margin:0;padding:.22em .4em;border-top:1px dashed var(--zt-line);break-inside:avoid');

    add('.zt-annals-l li::before', 'content:counter(zt-an,cjk-ideographic) "　";color:var(--zt-gold);font-weight:700');

    out.push('@container zt-floor (min-width:641px){'

      + R + ' .zt-annals[data-mode="自封仙源"] .zt-annals-l{columns:2;column-gap:1.6em;column-rule:1px solid var(--zt-line)}'

      + R + ' .zt-annals[data-mode="薪火换代"] .zt-annals-l{writing-mode:vertical-rl;height:15em;overflow-x:auto;overflow-y:hidden;padding-bottom:.4em;scrollbar-width:thin}'

      + R + ' .zt-annals[data-mode="薪火换代"] .zt-annals-l li{border-top:0;border-left:1px solid var(--zt-line);padding:.2em .45em;margin-left:.15em;background:linear-gradient(90deg,var(--zt-veil),transparent)}'

      + '}');

    // ⑪ <天机> 金手指异构卡（金匣 / 铜镜三分支 / 跨界铜碑楼中楼）

    add('.zt-tianji--coffer', 'border-block-end-color:var(--zt-gold)');

    add('.zt-tianji--mirror', 'border-color:var(--zt-sec)');

    add('.zt-tj-art', 'flex:none;width:4.1em;height:4.1em;border:1px solid var(--zt-gold);background:var(--zt-bg);padding:2px;overflow:hidden;display:grid;place-items:center');

    add('.zt-tj-art img', 'width:100%;height:100%;object-fit:cover;display:block');

    add('.zt-tj-art svg', 'width:70%;height:70%;color:var(--zt-gold)');

    add('.zt-tj-branches', 'display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:.45em;margin-top:.4em');

    add('.zt-tj-branch', 'padding:.4em .55em;background:var(--zt-bg);border:1px solid var(--zt-line);border-top:2px solid var(--zt-gold);font-size:.92em');

    add('.zt-tj-branch-t', 'font-weight:700;color:var(--zt-gold);margin-bottom:.15em;font-size:.88em');

    add('.zt-tj-replies', 'display:flex;flex-direction:column;gap:.35em;margin-top:.4em;padding-left:.65em;border-left:2px solid var(--zt-line)');

    add('.zt-tj-reply', 'padding:.35em .55em;background:var(--zt-bg);border:1px solid var(--zt-line);font-size:.93em');

    add('.zt-tj-reply-who', 'font-weight:700;color:var(--zt-gold);margin-right:.35em');

    // ⑫ <仙珍> 唯一重宝特写卡

    add('.zt-treasure', 'border-block-end-color:var(--zt-gold)');

    add('.zt-tr-art', 'flex:none;width:4.6em;height:4.6em;border:1px solid var(--zt-gold);background:var(--zt-bg);padding:2px;overflow:hidden;display:grid;place-items:center');

    add('.zt-tr-art img', 'width:100%;height:100%;object-fit:cover;display:block');

    add('.zt-tr-art svg', 'width:68%;height:68%;color:var(--zt-gold)');

    // 天机道痕快照（中文人话变动算筹条 + 双视图切换）

    out.push(R + '.zt-upd{border-radius:4px 10px 4px 4px;margin:.5em 0 .2em;font-size:calc(.9em*var(--zt-fs))}');



    add('.zt-upd-seal', 'display:flex;align-items:center;flex-wrap:wrap;gap:.5em;cursor:pointer;list-style:none;padding:.55em .85em;min-height:44px;color:var(--zt-ink)');

    add('.zt-upd-seal:hover', 'border-color:var(--zt-gold)');

    add('.zt-upd-ico', 'display:grid;place-items:center;width:1.7em;height:1.7em;font-weight:700;color:var(--zt-bg);background:var(--zt-gold);border-radius:2px');

    add('.zt-upd-n', 'color:var(--zt-ink2)');

    add('.zt-upd-tally', 'display:inline-flex;flex-wrap:wrap;gap:.25em;align-items:center');

    add('.zt-upd-body', 'margin-inline:.85em;padding:.55em .1em;color:var(--zt-ink);border-block-start:1px solid var(--zt-hairline);max-height:24em;overflow-x:hidden;overflow-y:auto;overflow-wrap:anywhere');

    add('.zt-upd-body[hidden]', 'display:none');

    add('.zt-upd-head', 'display:flex;align-items:center;justify-content:space-between;gap:.5em;flex-wrap:wrap;margin-bottom:.3em');

    add('.zt-upd-mode', 'padding:.12em .55em;border:1px solid var(--zt-gold);color:var(--zt-gold);font-size:.86em;background:var(--zt-bg)');

    add('.zt-upd-t', 'margin:.35em 0 .18em;font-weight:700;color:var(--zt-gold)');

    add('.zt-upd-body ol', 'margin:0;padding-left:1.6em');

    add('.zt-upd-ledger', 'display:flex;flex-direction:column;gap:.22em');

    add('.zt-upd-lrow', 'display:flex;align-items:baseline;gap:.45em;padding:.18em .35em;border-top:1px dotted var(--zt-line);font-size:.94em');

    add('.zt-upd-lrow .zt-chip', 'flex:none');

    add('.zt-upd-op', 'display:grid;grid-template-columns:auto minmax(0,1fr);gap:0 .55em;padding:.12em 0;border-top:1px dotted var(--zt-line);font-family:Consolas,"Courier New",monospace;font-size:.92em');

    add('.zt-upd-op b', 'color:var(--zt-sec);font-weight:700');

    add('.zt-upd-raw', 'white-space:pre-wrap;font-family:Consolas,"Courier New",monospace;font-size:.9em;color:var(--zt-ink2)');

    // 最新 AI 楼层快捷微栏

    out.push(R + '.zt-micro-root{margin:.55em 0 .1em;font-size:calc(.88em*var(--zt-fs))}');

    add('.zt-micro-wrap', 'display:flex;flex-wrap:wrap;align-items:center;gap:.4em;padding:.35em .55em;border:1px solid var(--zt-line);border-radius:4px 9px 4px 4px;color:var(--zt-ink)');

    add('.zt-micro-toggle', 'padding:.15em .55em;border:1px solid var(--zt-line);color:var(--zt-ink2);font-size:.9em;background:var(--zt-bg)');

    add('.zt-micro-btn', 'padding:.2em .68em;border:1px solid var(--zt-gold);color:var(--zt-gold);background:var(--zt-bg);font-size:.92em');

    add('.zt-micro-btn:hover', 'background:var(--zt-bg3)');

    add('.zt-micro-note', 'font-size:.84em;color:var(--zt-ink2);margin-left:auto');

    // 动效

    out.push('@keyframes zt-fl-sweep{from{transform:translateX(-120%)}to{transform:translateX(140%)}}');

    out.push('@keyframes zt-fl-pulse{0%,100%{opacity:.55}50%{opacity:1}}');

    add('&[data-zt-motion="full"] .zt-gaze.zt-enter[data-lv="3"] .zt-gaze-rift,&[data-zt-motion="full"] .zt-gaze.zt-enter[data-lv="4"] .zt-gaze-rift', 'animation:zt-fl-pulse 2.4s ease-in-out 4');

    add('&[data-zt-motion="reduced"] .zt-skill-crest::after,&[data-zt-motion="off"] *', 'animation:none!important;transition:none!important');

    const compact = `

.zt-fl .zt-story{grid-template-columns:auto minmax(0,1fr);gap:.3em .65em}

.zt-fl .zt-story-s{grid-column:2;text-align:start;display:flex;flex-wrap:wrap;gap:.1em .6em}

.zt-fl .zt-era-seal{grid-row:span 2}

.zt-fl .zt-story-plate{width:58%;opacity:.30}

.zt-fl .zt-cd{padding:.65em .75em;gap:.55em}

.zt-fl .zt-skill-crest{width:3.7em;height:3.7em}

.zt-fl :is(.zt-relic,.zt-luck-seal,.zt-tj-art,.zt-tr-art){width:3.4em;height:3.4em}

.zt-fl .zt-fava{width:46px;height:46px}

.zt-fl .zt-say-c{max-width:calc(100% - 46px - .7em)}

.zt-fl .zt-say-n{column-gap:.3em}

.zt-fl .zt-tj-branches{grid-template-columns:1fr}

.zt-fl .zt-micro-note{flex-basis:100%;margin-left:0}

`;

    out.push(`

@container zt-floor (max-width:640px){${compact}}

@supports not (container-type:inline-size){@media (max-width:640px){${compact}}}

@container zt-floor (min-width:641px) {

  .zt-fl .zt-story:has(.zt-story-plate img:not([hidden])){grid-template-columns:auto minmax(0,1.6fr) minmax(9em,.65fr)}

  .zt-fl .zt-annals:has(.zt-annals-plate img:not([hidden])){display:grid;grid-template-columns:minmax(0,1fr) minmax(7em,24%)}

  .zt-fl .zt-annals:has(.zt-annals-plate img:not([hidden])) .zt-cd-h{grid-column:1}

  .zt-fl .zt-annals:has(.zt-annals-plate img:not([hidden])) .zt-annals-l{grid-column:1 / -1}

}

@container zt-floor (max-width:420px) {

  .zt-fl .zt-say{gap:.55em}.zt-fl .zt-fava{width:40px;height:40px}

  .zt-fl .zt-say-c{max-width:calc(100% - 40px - .55em)}.zt-fl .zt-say-n{letter-spacing:normal}

}

@media (hover:hover) {

  .zt-fl .zt-say-style{border-color:transparent}

  .zt-fl .zt-say:hover .zt-say-style,.zt-fl .zt-say:focus-within .zt-say-style{border-color:var(--zt-hairline)}

}

.zt-fl summary::-webkit-details-marker{display:none}

.zt-fl .zt-upd-seal::after{content:"";margin-inline-start:auto;border-inline-start:.4em solid currentColor;border-block:.28em solid transparent;color:var(--zt-gold);transition:transform .18s ease}

.zt-fl.zt-upd[open] .zt-upd-seal::after{transform:rotate(90deg)}

@supports (interpolate-size:allow-keywords) and selector(details::details-content) {

  details.zt-fl.zt-upd{interpolate-size:allow-keywords}

  details.zt-fl.zt-upd::details-content{block-size:0;overflow:hidden;transition:block-size .2s ease,content-visibility .2s;transition-behavior:allow-discrete}

  details.zt-fl.zt-upd[open]::details-content{block-size:auto}

}

.zt-fl[data-zt-motion="full"] .zt-enter{transition:opacity .18s ease-out,translate .18s ease-out}

@starting-style{.zt-fl[data-zt-motion="full"] .zt-enter{opacity:.78;translate:0 3px}}

.zt-fl:not([data-zt-motion="full"])::details-content,.zt-fl:not([data-zt-motion="full"]) .zt-upd-seal::after{transition:none}

@media (prefers-reduced-motion:reduce) {

  .zt-fl::details-content,.zt-fl *::before,.zt-fl *::after,.zt-fl *{animation:none!important;transition:none!important;translate:none!important}

}

`);

    return out.join('\n');

  }



  // ─────────────────────────── 3. 运行状态、图片桥与宿主适配 ───────────────────────────

  const disposers = [];

  const timers = new Set();

  const memo = new WeakMap(); // 楼层的折叠与微栏状态

  const contentCache = new WeakMap(); // 每个正文挂载点单独保留节点、说话人与流式位置

  let styleEl = null;

  let observer = null;

  let avatarEpoch = 0;

  let artEpoch = 0;

  let theme = { skin: 'tongguan', motion: 'full', fontScale: 1 };

  let statCache = { at: 0, val: null };

  let dead = false;



  function later(fn, ms) {

    const id = W.setTimeout(() => { timers.delete(id); if (!dead) { try { fn(); } catch (e) { warn(e); } } }, ms);

    timers.add(id);

    return id;

  }

  function listen(target, type, fn, opt) {

    if (!target || !target.addEventListener) return;

    target.addEventListener(type, fn, opt);

    disposers.push(() => { try { target.removeEventListener(type, fn, opt); } catch (_) {} });

  }

  function hostCtx() {

    try { return W.SillyTavern && typeof W.SillyTavern.getContext === 'function' ? W.SillyTavern.getContext() : null; } catch (_) { return null; }

  }

  function hostChat() { const c = hostCtx(); return c && Array.isArray(c.chat) ? c.chat : []; }

  function statOfChatMsg(m) {

    if (!m) return null;

    const vars = m.variables;

    const sw = m.swipe_id || 0;

    const v = Array.isArray(vars) ? vars[sw] : (isObj(vars) ? (isObj(vars[sw]) ? vars[sw] : vars) : null);

    return v && isObj(v.stat_data) && Object.keys(v.stat_data).length ? v.stat_data : null;

  }

  function latestStat() {

    const now = Date.now();

    if (now - statCache.at < 400) return statCache.val;

    let val = null;

    try {

      let M = null;

      try { if (typeof Mvu !== 'undefined' && Mvu) M = Mvu; } catch (_) {}

      if (!M) M = W.Mvu || null;

      if (M && typeof M.getMvuData === 'function') {

        const d = M.getMvuData({ type: 'message', message_id: 'latest' });

        if (d && isObj(d.stat_data) && Object.keys(d.stat_data).length) val = d.stat_data;

      }

    } catch (_) {}

    if (!val) { const chat = hostChat(); for (let i = chat.length - 1; i >= 0 && !val; i--) val = statOfChatMsg(chat[i]); }

    statCache = { at: now, val };

    return val;

  }

  function mesIndexOf(mesEl) {

    const raw = mesEl && mesEl.getAttribute ? mesEl.getAttribute('mesid') : null;

    const n = raw == null ? NaN : parseInt(raw, 10);

    return Number.isFinite(n) ? n : -1;

  }

  const agentMode = () => !!(D.body && D.body.dataset && D.body.dataset.agentMode === 'true');

  const isApiError = (raw) => /^\s*\[API (?:Error|错误)\]/i.test(S(raw));

  const safeImgSrc = (src) => {

    const t = S(src).trim();

    if (!t || t === 'data:,') return '';

    return /^(?:data:image\/|blob:|https?:\/\/|\/|\.\/art\/[a-z0-9-]+\.webp$)/i.test(t) ? t : '';

  };



  function ztArt(stem) {

    const clean = S(stem).trim().toLowerCase().replace(/[^a-z0-9-]/g, '');

    if (!clean) return '';

    try {

      if (typeof W.__ZT_ART_GET__ === 'function') {

        const u = safeImgSrc(W.__ZT_ART_GET__(clean));

        if (u) return u;

      }

    } catch (_) {}

    if (W.__ZT_ART_BASE__) return safeImgSrc(S(W.__ZT_ART_BASE__) + clean + '.webp');

    if (isObj(W.__ZT_MOCK_STAT__) || Array.isArray(W.__MOCK_MESSAGES__) || (D.getElementById && D.getElementById('st-harness-bar'))) {

      return ['.', 'art', clean + '.webp'].join('/');

    }

    return '';

  }



  function makeArtImg(stem, onFallback, fallbackStems) {

    const clean = S(stem).trim().toLowerCase().replace(/[^a-z0-9-]/g, '');

    if (!clean) return null;

    const queue = Array.isArray(fallbackStems)

      ? fallbackStems.map((x) => S(x).trim().toLowerCase().replace(/[^a-z0-9-]/g, '')).filter((x) => x && x !== clean)

      : [];

    const attrs = { alt: '', draggable: 'false', decoding: 'async', 'data-zt-art-stem': clean };

    if (queue.length) attrs['data-zt-art-fb'] = queue.join(',');

    const img = h('img', attrs);

    const tryFallback = () => {

      while (queue.length) {

        const fb = queue.shift();

        const fbSrc = ztArt(fb);

        if (fbSrc) {

          img.setAttribute('data-zt-art-stem', fb);

          img.hidden = false;

          img.src = fbSrc;

          return true;

        }

      }

      img.hidden = true;

      if (typeof onFallback === 'function') onFallback();

      return false;

    };

    const src = ztArt(clean);

    if (src) img.src = src;

    else if (!tryFallback()) img.hidden = true;

    img.addEventListener('error', () => {

      if (!tryFallback()) img.hidden = true;

    });

    img.addEventListener('load', () => { img.hidden = false; });

    return img;

  }



  function hydratePendingArt() {

    if (!D.querySelectorAll) return;

    for (const img of Array.from(D.querySelectorAll('.zt-fl img[data-zt-art-stem]'))) {

      const stem = img.getAttribute('data-zt-art-stem');

      let next = ztArt(stem);

      let resolvedStem = stem;

      if (!next) {

        const fbs = S(img.getAttribute('data-zt-art-fb')).split(',').filter(Boolean);

        for (const fb of fbs) {

          const cand = ztArt(fb);

          if (cand) { next = cand; resolvedStem = fb; break; }

        }

      }

      if (next && (!img.getAttribute('src') || img.hidden || resolvedStem !== stem)) {

        img.setAttribute('data-zt-art-stem', resolvedStem);

        img.hidden = false;

        img.src = next;

      }

    }

  }



  function fillTavernInput(text, { append = false } = {}) {

    const ta = D.querySelector('#send_textarea');

    if (!ta) return false;

    const clean = S(text).trim();

    if (!clean) return false;

    ta.value = append && ta.value && ta.value.trim() ? (ta.value.trim() + '\n' + clean) : clean;

    try {

      ta.dispatchEvent(new W.Event('input', { bubbles: true }));

      ta.dispatchEvent(new W.Event('change', { bubbles: true }));

    } catch (_) {}

    try { ta.focus(); } catch (_) {}

    return true;

  }



  function readTheme(detail) {

    let p = null;

    if (isObj(detail)) p = detail;

    else { try { p = JSON.parse(W.localStorage.getItem('zt_ui_prefs_v1') || 'null'); } catch (_) {} }

    p = isObj(p) ? p : {};

    let skin = SKINS[p.skin] ? p.skin : 'tongguan';

    if (SKINS[p.effectiveSkin]) skin = p.effectiveSkin;

    else if (p.autoByEra === true) {

      const st = latestStat();

      let i = ['E0', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8'].indexOf(S(get(st, '时空.当前纪元ID', '')));

      if (i < 0) i = ERA_CODES.indexOf(S(get(st, '时空.当前纪元码', '')));

      if (i >= 0) skin = ERA_SKIN[i];

    }

    const fs = Number(p.fontScale);

    theme = { skin, motion: ['full', 'reduced', 'off'].includes(p.motion) ? p.motion : 'full', fontScale: Number.isFinite(fs) ? Math.max(0.8, Math.min(1.4, fs)) : 1 };

    return theme;

  }

  function paintRoot(root, tone) {

    root.setAttribute('data-zt-skin', theme.skin);

    root.setAttribute('data-zt-motion', theme.motion);

    if (tone) root.setAttribute('data-zt-host', tone);

    root.style.setProperty('--zt-fs', String(theme.fontScale));

  }

  function hostTone(el) {

    const lum = (r, g, b) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

    const rgb = (t) => /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?/.exec(S(t));

    try {

      let node = el;

      for (let i = 0; node && node.nodeType === 1 && i < 8; i++, node = node.parentElement) {

        const m = rgb(W.getComputedStyle(node).backgroundColor);

        if (!m) continue;

        const a = m[4] === undefined ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]));

        if (a >= 0.35) return lum(+m[1], +m[2], +m[3]) < 0.5 ? 'dark' : 'light';

      }

      const fg = rgb(W.getComputedStyle(el).color);

      if (fg) return lum(+fg[1], +fg[2], +fg[3]) > 0.55 ? 'dark' : 'light';

    } catch (_) {}

    return 'dark';

  }



  // ─────────────────────────── 4. 解析：<content> 与兜底、十二类标签、{角色} 全标点 ───────────────────────────

  const BLOCK_TAGS = ['story', 'scene', 'skill', '气运', '注视', '道统', '血脉', '体质', '编年', '天机', '仙珍'];

  const BLOCK_RE = new RegExp('<(' + BLOCK_TAGS.join('|') + ')(\\s[^<>]*)?>([\\s\\S]*?)<\\/\\1\\s*>', 'gi');

  const OPEN_RE = new RegExp('<(' + BLOCK_TAGS.join('|') + ')(\\s[^<>]*)?>([\\s\\S]*)$', 'i');

  const SPEAKER = /(?<!\{)\{([^{}\n「」『』“”"‘’`：:]{1,24})\}(?!\})/.source;

  const QUOTED = /(?:「[^」\n]*」|『[^』\n]*』|“[^”\n]*”|"[^"\n]*"|‘[^’\n]*’|(?<!`)`(?!`)[^`\n]*`(?!`))/.source;

  const OPEN_QUOTE = /(?:「[^」\n]*|『[^』\n]*|“[^”\n]*|"[^"\n]*|‘[^’\n]*|(?<!`)`(?!`)[^`\n]*)/.source;

  const PAREN_NOTE = /(?:（[^（）\n]+）|\([^()\n]+\))/.source;

  const SAY_RE = new RegExp(SPEAKER + '[ \\t]*(?:[：:][ \\t]*)?(' + QUOTED + ')([ \\t]*' + PAREN_NOTE + ')?|' +

    SPEAKER + '[ \\t]*[：:][ \\t]*([^\\s{「『“"‘`][^\\n{「『“"‘`]*)', 'g');

  const SAY_OPEN_RE = new RegExp(SPEAKER + '[ \\t]*(?:[：:][ \\t]*)?(' + OPEN_QUOTE + ')$');

  const endQuote = new RegExp('[：:][ \\t]*(' + QUOTED + ')([ \\t]*' + PAREN_NOTE + ')?[ \\t]*$');

  const endOpenQuote = new RegExp('[：:][ \\t]*(' + OPEN_QUOTE + ')$');

  const THINK_RE = /<(think|thinking|thought|reasoning|Interleaving)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

  const THINK_OPEN_RE = /<(think|thinking|thought|reasoning|Interleaving)\b[^>]*>[\s\S]*$/i;

  const AUDIT_CLOSED_RE = /(?:`{3,}[a-z0-9_-]*\s*)?<核心审查(?:\s[^<>]*)?>[\s\S]*?<\/核心审查\s*>(?:\s*`{3,}(?![a-z0-9_-]))?\s*/gi;

  const AUDIT_STRIP_RE = /(?:`{3,}[a-z0-9_-]*\s*)?<核心审查(?:\s[^<>]*)?>(?:[\s\S]*?<\/核心审查\s*>(?:\s*`{3,}(?![a-z0-9_-]))?|[\s\S]*?(?=<content\b|<UpdateVariable\b|$))\s*/gi;

  const UPD_STRIP_RE = /<UpdateVariable(?:\s[^<>]*)?>[\s\S]*?(?:<\/UpdateVariable\s*>|$)\s*/gi;



  function stripThink(raw) {

    // 已闭合的审查里可能引用协议标签，先整体去掉，再处理流式未闭合的审查。

    const text = S(raw).replace(THINK_RE, '').replace(THINK_OPEN_RE, '')

      .replace(AUDIT_CLOSED_RE, '').replace(AUDIT_STRIP_RE, '');

    return text.replace(/^[ \t]*(`{3,})[a-z0-9_-]*[ \t]*\r?\n([ \t]*<(?:content|UpdateVariable)\b[\s\S]*?)(?:\r?\n[ \t]*\1[ \t]*(?=\r?$)|$(?![\s\S]))/gim, '$2');

  }

  function parseAttrs(text) {

    const out = {};

    const re = /([^\s=<>"'“”]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|“([^”]*)”|([^\s>]+))/g;

    let m;

    while ((m = re.exec(S(text)))) {

      const v = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : m[5]));

      out[m[1].toLowerCase()] = S(v).trim();

    }

    return out;

  }

  function contentBlocks(raw, opts) {

    const text = stripThink(raw);

    const out = [];

    // 优先从独立的开始标签起读，省略换行的相邻协议标签也可识别。

    const start = /(?:^|\n|>)[ \t]*(?=<content(?:\s[^<>]*)?>)/i.exec(text);

    const bodyText = start ? text.slice(start.index+start[0].length) : text;

    const re = /<content(?:\s[^<>]*)?>([\s\S]*?)(?:(<\/content\s*>)|(?=<UpdateVariable\b)|$)/gi;

    let m;

    while ((m = re.exec(bodyText))) out.push({ text:m[1], closed:!!m[2], fallback:false });

    if (out.length) return out;

    if (isApiError(raw) || /<五色祭坛开局>/.test(text)) return out;

    const body = text.replace(UPD_STRIP_RE, '').trim();

    if (!body) return out;

    const isClosed = opts && opts.streaming ? /<UpdateVariable/i.test(text) : true;

    out.push({ text: body, closed: isClosed, fallback: true });

    return out;

  }

  const NOUN_END_RE = /(?:大道|天道|极道|皇道|帝道|圣道|神道|仙道|魔道|妖道|鬼道|人道|地道|剑道|刀道|拳道|阵道|源道|丹道|器道|音道|力道|劲道|气道|霸道|王道|正道|邪道|左道|外道|古道|通道|甬道|密道|山道|石道|小道|老道|贫道|味道|门道|世道|公道|厚道|横道|当道|挡道|同道|顺道|借道|绕道|护道|证道|悟道|得道|合道|化道|讲道|论道|传道|演道|祭道|斩道|载道|(?:寻仙|求仙|修真|参禅|太玄|登仙)问道|天机道|轮回道|阴阳道|混沌道|传说|假说|学说|小说|邪说|众说|胡说|乱说|分说|评说|解说|游说|言说|成说|定说|异说|妄说)\s*$/;

  const NON_SPEECH_LEAD_END_RE = /(?:大道|天道|极道|皇道|帝道|圣道|神道|仙道|魔道|妖道|鬼道|人道|地道|剑道|刀道|拳道|阵道|源道|丹道|器道|音道|力道|劲道|气道|霸道|王道|正道|邪道|左道|外道|古道|通道|甬道|密道|山道|石道|小道|老道|贫道|味道|门道|世道|公道|厚道|横道|当道|挡道|同道|顺道|借道|绕道|护道|证道|悟道|得道|合道|化道|讲道|论道|传道|演道|祭道|斩道|载道|(?:寻仙|求仙|修真|参禅|太玄|登仙)问道|天机道|轮回道|阴阳道|混沌道|传说|假说|学说|小说|邪说|众说|胡说|乱说|分说|评说|解说|成说|定说|异说|妄说|古字|大字|小字|血字|金字|字迹|字样|碑文|铭文|道纹|古语|谶语|箴言|遗言|留字|批语|告示|横幅|牌匾|石碑|铜匾|玉简|古卷|经文|口诀|真言)\s*$/;

  const SPEECH_ADV_RE = /(沉声|低声|轻声|高声|小声|缓声|冷声|厉声|颤声|柔声|哑声|失声|齐声|朗声|正色|淡淡|缓缓|平静|冷冷|急忙|连忙|压低声音)(?:开口|出声)?(?:说道|道|说)$/;

  const SPEECH_COMPOUND_RE = /(冷笑|苦笑|轻笑|怪笑|大笑|微笑|惨笑|狞笑|嗤笑|讪笑|赔笑|一笑|狂笑|淡笑|浅笑|含笑|失笑|冷哼|闷哼|轻哼|重哼|沉吟|叹息|长叹|低叹|轻叹|暗叹|哀叹|惊叹|喃喃自语|喃喃|低语|耳语|轻语|絮语|自语|神念传音|暗中传音|传音|低喝|厉喝|断喝|暴喝|怒喝|叱喝|娇喝|轻喝|大喝|高喝|高喊|大喊|呼喊|嘶喊|呐喊|哭喊|尖叫|惊呼|痛呼|高呼|低呼|追问|质问|反问|喝问|询问|盘问|试探|发问|责问|诘问|回答|应答|回应|对答|催促|安抚|劝慰|叮嘱|吩咐|下令|传令|感叹|感慨|讥讽|嘲讽|揶揄|调侃|怒骂|笑骂|痛骂|大骂|斥责|呵斥|痛斥|怒斥|咆哮|低吼|怒吼|狂吼|暴吼|嘶吼)(?:说道|道|说)?$/;

  const BARE_SPEECH_VERB_RE = /^(?:(?:沉声|低声|轻声|高声|小声|缓声|冷声|厉声|颤声|柔声|哑声|失声|齐声|朗声|正色|淡淡|缓缓|平静|冷冷|急忙|连忙|压低声音)\s*)?(?:(?:开口|出声)?(?:喃喃(?:自语)?|说道|说|道|低语|安抚|喝问|喝|问|回答|答|开口|出声)(?:说道|道|说)?)$/;

  const OBJ_PREP_RE = /(?:看向|望向|瞥向|转向|盯着|凝视|注视|望着|看着|瞅着|睨着|斜睨|扫视|指着|指向|对着|朝着|迎着|冲着|向着|背对|面对|拦住|挡住|扶住|扶起|扶着|搀扶|揽住|抱住|抓住|扣住|按住|拍了拍|拍着|护住|护在|逼视|打量|上下打量|审视|询问|质问|喝问|追问|盘问|反问|传音给|告诉|告知|提醒|警告|安抚|劝慰|叮嘱|吩咐|喝止|喝退|呵斥|怒斥|斥责|嘲讽|讥讽|调侃|揶揄|大骂|怒骂|笑骂|关于|至于|提及|说起|谈及|议论|围住|围着|随着|跟着|陪着|伴着|(?:看|望|瞥|瞪|盯|扫|瞅|睨|推|拉|拽|扶|拍|抓|抱|揽|拦|护|问|叫|喊|骂|打量|审视|端详|凝视|注视|刺|劈|轰|震|退|逼|救|帮|瞪视|斜睨)了|向|对|朝|冲|往|给|替|帮|扶|揽|拉|抓|拽|推|让|叫|请|派|命|被|把|将|令|使|由|距|离|比|如|似|像)\s*$/;

  const OBJ_MOD_RE = /(?:看向|望向|瞥向|转向|盯着|凝视|注视|望着|看着|指着|对着|朝着|冲着|向着|拦住|抓住|逼视|打量|询问|质问|喝问|追问|传音给|告诉|提醒|警告|呵斥|嘲讽|讥讽|关于|提及|说起|把|将|对|向|朝|给)[^，,。；;！？!?]{1,12}的\s*$/;

  const OTHER_AFTER_RE = /^(?:的(?:师尊|师父|师傅|师兄|师姐|师弟|师妹|长辈|老祖|护道者|父亲|母亲|兄长|哥哥|姐姐|弟弟|妹妹|友人|好友|同伴|故人|对手|敌手|大敌|仇敌|追随者|战仆|坐骑|后人|弟子|门徒)|(?:身旁|身边|身后|身前|面前|对面|眼前|头顶|肩头|怀中|袖中|近前|不远处|一旁)的)/;

  const NEW_SUBJ_CLAUSE_RE = /^\s*(?:他|她|它|他们|她们|它们|对方|众人|群雄|诸圣|世人|旁人|有人|来人|此人|一人|二人|两人|老者|老人|老妪|老道|老僧|少女|少妇|少年|幼童|青年|中年|男子|女子|大汉|壮汉|道人|道士|僧人|老魔|圣主|教主|皇主|家主|族长|长老|太上长老|护法|执事|弟子|圣子|圣女|神子|神女|帝子|皇子|大能|王者|半步大能|圣人|大圣|准帝|至尊|古皇|大帝|(?:黑|白|紫|青|灰|金|血|麻)(?:衣|袍|衫|裙)(?:老者|老人|老妪|少女|青年|男子|女子|少年|道人|修士|大汉|中年|圣主|大能|生灵|人影|身影)|那(?![^，,：:]{0,6}(?:眸|眼|目光|眼神|神色|脸色|面色|嘴角|眉头|眉心|指尖|手指|手掌|拳|掌|躯|身躯|肌体|苦海|神桥|道宫|仙台|血气|气血|神力|圣力|法力|杀气|剑气|气机|道痕|声音|嗓音|语气|语调|话音|心头|心中|心神|脑海|识海|元神|道心|衣|袍|袖|发))[^，,：:]{1,8}|对面的|身旁的|身边的|身后的|面前的|眼前的|不远处的|一旁的|远处的|暗中的|半空中的|虚空中的|天穹上的|人群中的|殿内的|殿外的|(?:耳畔|耳边|虚空|半空|天际|远处|暗处|殿内|殿外|人群|四周|背后|身后)[^，,：:]{0,6}(?:传来|响起|炸响))/;

  const SPEECH_COLON_TAIL_RE = /(?:道|说|问|答|喊|喝|笑|哼|叹|语|喃|音|抚|慰|嘱|咐|斥|骂|吼|叫|言|云)$/;



  function finishSpeechLead(toks, speaker) {

    const prev = toks[toks.length - 1];

    if (prev?.type !== 'para' || !/[：:]\s*$/.test(prev.body)) return;

    const text = prev.body.replace(/[：:]+\s*$/, '').trimEnd();

    if (!text) { toks.pop(); return; }

    const sentenceTail = text.match(/[^。！？!?…\n]*$/)[0].trim();

    let body;

    if (NOUN_END_RE.test(sentenceTail)) {

      body = /[。！？!?…—]$/.test(text) ? text : text + '。';

    } else {

      const clauseRaw = text.match(/[^。！？!?…\n，,；;]*$/)[0];

      const clauseTrim = clauseRaw.trim();

      let verb = clauseTrim;

      for (const subject of ['{' + speaker + '}', speaker, '她', '他', '它', '我']) {

        if (subject && verb.startsWith(subject)) { verb = verb.slice(subject.length).trim(); break; }

      }

      if (verb && verb.length <= 12 && BARE_SPEECH_VERB_RE.test(verb)) {

        const prefix = text.slice(0, text.length - clauseRaw.length).replace(/[，,；;、\s]+$/, '');

        body = prefix ? (/[。！？!?…—]$/.test(prefix) ? prefix : prefix + '。') : '';

      } else if (SPEECH_COMPOUND_RE.test(sentenceTail)) {

        body = text.replace(SPEECH_COMPOUND_RE, '$1') + '。';

      } else if (SPEECH_ADV_RE.test(sentenceTail)) {

        body = text.replace(SPEECH_ADV_RE, '$1开口') + '。';

      } else if (/(开口|出声)(?:说道|道|说)$/.test(sentenceTail)) {

        body = text.replace(/(开口|出声)(?:说道|道|说)$/, '$1') + '。';

      } else if (!/(?:一番|什么|颇有|另有)说道$/.test(sentenceTail) && /说道$/.test(sentenceTail)) {

        body = text.replace(/说道$/, '开口') + '。';

      } else if (/(笑道|叹道|喝道|问道|答道|喊道|骂道|吼道|哼道)$/.test(sentenceTail)) {

        body = text

          .replace(/笑道$/, '轻笑')

          .replace(/叹道$/, '轻叹')

          .replace(/喝道$/, '低喝')

          .replace(/问道$/, '发问')

          .replace(/答道$/, '应答')

          .replace(/喊道$/, '高喊')

          .replace(/骂道$/, '怒骂')

          .replace(/吼道$/, '低吼')

          .replace(/哼道$/, '冷哼') + '。';

      } else {

        body = /[。！？!?…—]$/.test(text) ? text : text + '。';

      }

    }

    if (!body) toks.pop();

    else { prev.body = body; prev.raw = body; }

  }

  function isSubjectSpeaker(lead, nameMatch) {

    if (!nameMatch || NON_SPEECH_LEAD_END_RE.test(lead)) return false;

    const before = lead.slice(0, nameMatch.index);

    const after = lead.slice(nameMatch.index + nameMatch[0].length);

    if (/[。！？!?]/.test(after)) return false;

    const clauseBefore = before.split(/[，,。；;！？!?…]/).pop() || '';

    if (OBJ_PREP_RE.test(clauseBefore) || OBJ_MOD_RE.test(clauseBefore)) return false;

    if (OTHER_AFTER_RE.test(after.trim())) return false;

    const subClauses = after.split(/[，,；;]+/).slice(1);

    for (const sub of subClauses) {

      if (NEW_SUBJ_CLAUSE_RE.test(sub)) return false;

    }

    return true;

  }

  function pushSay(toks, name, body, raw, pending = false) {

    finishSpeechLead(toks, name);

    toks.push({ type: 'say', name, body: body.trim(), raw, pending });

  }

  function pushText(toks, seg, open = false) {

    const para = (line) => {

      const body = line.trim().replace(/([^\s：:]+)[：:]+\s*(?=[「『“"‘`])/g, (m, pre) => (

        SPEECH_COLON_TAIL_RE.test(pre) && !NOUN_END_RE.test(pre) ? pre + '，' : m

      ));

      if (body) toks.push({ type: 'para', body, raw: body });

    };

    const lines = seg.replace(/<br\s*\/?>/gi, '\n').split('\n');

    for (const [i, line] of lines.entries()) {

      const streaming = open && i === lines.length - 1;

      const closed = endQuote.exec(line);

      const quote = closed || (streaming && endOpenQuote.exec(line));

      if (quote) {

        const lead = line.slice(0, quote.index);

        // 前一句即使出现别的人名，也不能影响眼下是谁开口。

        const sentence = lead.match(/[^。！？!?…]*$/)[0];

        const before = lead.slice(0, lead.length - sentence.length);

        const names = [...sentence.matchAll(new RegExp(SPEAKER, 'g'))];

        const prose = !/[」』”"’`]/.test(lead) && !/^\s*\{[^{}]+\}\s*$/.test(lead);

        if (prose) {

          const candidates = names.filter(m => isSubjectSpeaker(sentence, m));

          // 只有一个长句时，继续保留并列人物引语；“向某人解释”有明确的受话人。

          const clearRecipient = names.some(m => /(?:向|对|给|朝)\s*$/.test(sentence.slice(0, m.index)));

          if (candidates.length === 1 && (names.length === 1 || before || clearRecipient)) {

            para(before);

            para(sentence + '：');

            const spoken = closed ? quote[1].slice(1, -1) + (quote[2] || '') : quote[1].slice(1);

            pushSay(toks, candidates[0][1].trim(), spoken, quote[0], !closed);

          } else para(line);

          continue;

        }

      }

      let last = 0, m;

      SAY_RE.lastIndex = 0;

      while ((m = SAY_RE.exec(line))) {

        const pre = line.slice(last, m.index);

        const clauseBefore = pre.split(/[，,。；;！？!?…：:]/).pop() || '';

        if (OBJ_PREP_RE.test(clauseBefore) || OBJ_MOD_RE.test(clauseBefore)) continue;

        para(pre);

        const spoken = m[2] === undefined ? m[5] : m[2].slice(1, -1) + (m[3] || '');

        pushSay(toks, (m[1] ?? m[4]).trim(), spoken, m[0]);

        last = m.index + m[0].length;

      }

      let rest = line.slice(last);

      if (streaming) {

        const sm = SAY_OPEN_RE.exec(rest);

        const prefix = sm ? rest.slice(0, sm.index) : '';

        const clause = prefix.split(/[，,。；;！？!?…：:]/).pop() || '';

        if (sm && !OBJ_PREP_RE.test(clause) && !OBJ_MOD_RE.test(clause)) {

          para(prefix);

          pushSay(toks, sm[1].trim(), sm[2].slice(1), sm[0], true);

          continue;

        }

        rest = rest.replace(/\{[^{}\n「」『』“”"‘’`：:]{0,24}$/, '');

      }

      para(rest);

    }

  }

  function tokenize(text, open) {

    const src = S(text).replace(/\r\n?/g, '\n');

    const toks = [];

    // 模型偶尔在正文中展示代码示例。围栏内部的角色标记和协议标签均作原文展示。

    const fences = /(?<!`)(`{3,})(?!`)[\s\S]*?(?:\1(?!`)|$)/g;

    let start = 0;

    for (const fence of src.matchAll(fences)) {

      tokenizeProse(toks, src.slice(start, fence.index), false);

      toks.push({ type: 'code', raw: fence[0], body: fence[0] });

      start = fence.index + fence[0].length;

    }

    tokenizeProse(toks, src.slice(start), open);

    return toks;

  }

  function tokenizeProse(toks, src, open) {

    let last = 0, m;

    BLOCK_RE.lastIndex = 0;

    while ((m = BLOCK_RE.exec(src))) {

      if (m.index > last) pushText(toks, src.slice(last, m.index));

      toks.push({ type: m[1].toLowerCase(), attrs: parseAttrs(m[2]), body: m[3].trim(), raw: m[0] });

      last = m.index + m[0].length;

    }

    let tail = src.slice(last);

    if (open && tail) {

      const pm = OPEN_RE.exec(tail);

      if (pm) {

        pushText(toks, tail.slice(0, pm.index));

        toks.push({ type: pm[1].toLowerCase(), attrs: parseAttrs(pm[2]), body: pm[3].replace(/<[^<>]*$/, '').trim(), raw: pm[0], pending: true });

        tail = '';

      } else {

        tail = tail.replace(/<[^<>\n]{0,120}$/, '');

      }

    }

    if (tail) pushText(toks, tail, open);

  }

  function mergeConsecutiveSay(toks, ctx) {

    const norm = (name) => (/^(<user>|\{\{user\}\}|user)$/i.test(name) ? (ctx.playerName || name) : name);

    const out = [];

    for (const tok of toks) {

      if (tok.type === 'say' && out.length && out[out.length - 1].type === 'say' && norm(out[out.length - 1].name) === norm(tok.name)) {

        const prev = out[out.length - 1];

        if (!prev.bodies) prev.bodies = [prev.body];

        prev.bodies.push(tok.body);

        prev.body = prev.bodies.join('\n');

        prev.raw = prev.raw + '\n' + tok.raw;

        prev.pending = !!(prev.pending || tok.pending);

      } else {

        out.push(tok.type === 'say' ? Object.assign({}, tok, { bodies: [tok.body] }) : tok);

      }

    }

    return out;

  }



  const VALID_PATCH_OPS = new Set(['add', 'replace', 'remove', 'move', 'test', 'insert', 'delta']);

  function parseUpdate(raw) {

    const text = stripThink(raw);

    const re = /<UpdateVariable(?:\s[^<>]*)?>([\s\S]*?)(<\/UpdateVariable\s*>|$)/gi;

    let m;

    const blocks = [];

    while ((m = re.exec(text))) { blocks.push(m); if (!m[2]) break; }

    if (!blocks.length) return null;

    const analysis = [];

    const mergedOps = [];

    let anyPatchTag = false, anyValidJson = false, lastPatchText = '';

    const closed = blocks.every((b) => !!b[2]);

    for (const b of blocks) {

      const body = b[1];

      const bClosed = !!b[2];

      const am = /<analy(?:sis|ze)>([\s\S]*?)(?:<\/analy(?:sis|ze)>|$)/i.exec(body);

      if (am) {

        for (const line of am[1].split(/\n+/).map((x) => x.trim()).filter(Boolean)) analysis.push(line);

      }

      const pm = bClosed

        ? /<json_?patch>([\s\S]*?)<\/json_?patch>/i.exec(body)

        : /<json_?patch>([\s\S]*?)(?:<\/json_?patch>|$)/i.exec(body);

      if (pm) {

        anyPatchTag = true;

        const patchText = pm[1].replace(/```(?:json)?/gi, '').trim();

        lastPatchText = patchText;

        try {

          const v = JSON.parse(patchText);

          if (Array.isArray(v)) {

            anyValidJson = true;

            for (const op of v) if (isObj(op) && VALID_PATCH_OPS.has(op.op)) mergedOps.push(op);

          }

        } catch (_) {}

      }

    }

    return { analysis, ops: (anyPatchTag && anyValidJson) ? mergedOps : null, patchText: lastPatchText, closed };

  }



  // ─────────────────────────── 5. 十二类异构卡片构造（纯安全 DOM） ───────────────────────────

  const fmtScene = (v) => formatSceneText(v, (id) => W.ZTAvatars?.canon?.(id));

  const INLINE_TOKEN_RE = new RegExp('(' + QUOTED + '|\\*\\*[^*\\n]+\\*\\*|\\*[^*\\n]+\\*|' +

    SPEAKER.replace('([^', '(?:[^') + ')', 'g');

  function inline(el, text) {

    const parts = fmtScene(text).split(INLINE_TOKEN_RE);

    for (const part of parts) {

      if (!part) continue;

      if (/^\*\*[^*\n]+\*\*$/.test(part)) el.appendChild(h('strong', { text: part.slice(2, -2) }));

      else if (/^\*[^*\n]+\*$/.test(part)) el.appendChild(h('em', { text: part.slice(1, -1) }));

      else if (/^[「『“"‘`]/.test(part)) el.appendChild(h('span', { class:'zt-inline-quote', text:part }));

      else if (/^\{[^{}\n]+\}$/.test(part)) {

        const inner = part.slice(1, -1).trim();

        if (inner) {

          const lead = Array.from(inner)[0] || '';

          const rest = inner.slice(lead.length);

          el.appendChild(h('span', { class: 'zt-inline-name' }, h('span', { class: 'zt-name-lead', text: lead }), rest));

        }

      } else el.appendChild(D.createTextNode(part));

    }

    return el;

  }

  function speechBubble(body) {

    const el = h('div', { class: 'zt-say-b' });

    const note = /[ \t]*(（[^（）\n]+）|\([^()\n]+\))$/.exec(body);

    const original = note ? body.slice(0, note.index) : body;

    // 中文括号里的停顿、动作照常行内排。外文之后的中文译注保留原标点，另起一行。

    const letters = original.match(/\p{L}/gu) || [];

    const han = original.match(/\p{Script=Han}/gu) || [];

    if (note && /\p{Script=Han}/u.test(note[1]) && letters.length > han.length * 2) {

      inline(el, original);

      el.appendChild(inline(h('span', { class: 'zt-say-translation', lang: 'zh' }), note[0]));

      return el;

    }

    return inline(el, body);

  }

  function chip(text, kind) { return h('span', { class: 'zt-chip' + (kind ? ' zt-chip--' + kind : ''), text: S(text), title: S(text) }); }

  function card(cls, tok, badge, headKids, bodyText) {

    return h('div', { class: 'zt-cd ' + cls + (tok.pending ? ' zt-pending' : '') }, badge,

      h('div', { class: 'zt-cd-m' }, h('div', { class: 'zt-cd-h' }, headKids), bodyText ? inline(h('div', { class: 'zt-cd-b' }), bodyText) : null));

  }



  function buildPara(tok) { return inline(h('p', { class: 'zt-p' }), tok.body); }



  function buildStory(tok, ctx) {

    const a = tok.attrs;

    const era = cut(formatErasText(a.era || '遮天'), 4);

    const loc = a.loc ? fmtScene(a.loc) : '';

    const time = a.time ? fmtScene(a.time) : '';

    const candidates = resolveStoryPlateCandidates(tok, ctx || { stat: null });

    const plateImg = candidates.length ? makeArtImg(candidates[0], null, candidates.slice(1)) : null;

    const plate = plateImg ? h('div', { class: 'zt-story-plate', 'aria-hidden': 'true' }, plateImg) : null;

    return h('div', { class: 'zt-story', role: 'heading', 'aria-level': '3' },

      plate,

      h('span', { class: 'zt-era-seal', title: '纪元印 · ' + era, text: era }),

      h('div', { class: 'zt-story-m' }, a.act ? h('span', { class: 'zt-story-act', text: fmtScene(cleanActTitle(a.act)) }) : null, h('span', { class: 'zt-story-t', text: fmtScene(cleanActTitle(tok.body)) || '（幕题书写中）' })),

      (loc || time) ? h('div', { class: 'zt-story-s' }, loc ? h('div', { text: loc }) : null, time ? h('div', { text: time }) : null) : null);

  }



  function resolveRingColors(name, isMe, ctx) {

    if (isMe) {

      const raw = S(get(ctx.stat, '主角.苦海或神环色泽', '')).trim();

      const cols = raw.match(/#[0-9a-f]{6}/gi) || [];

      if (cols.length >= 2) return [cols[0], cols[1]];

      if (cols.length === 1) return [cols[0], cols[0]];

      return ['#D4A24C', '#3B7A6C'];

    }

    let realm = '';

    const active = get(ctx.stat, '人物.活跃档案.' + name, null);

    if (isObj(active)) realm = S(active.修为境界 || active.常态战力档);

    if (!realm && Array.isArray(W.ROSTER)) {

      const r = W.ROSTER.find((x) => x && (x.name === name || (Array.isArray(x.aliases) && x.aliases.includes(name))));

      if (r) realm = S(r.initialRealm || r.combatRank);

    }

    if (/仙帝|路尽|祭道/.test(realm)) return ['#6EC8B5', '#F0C24A'];

    if (/仙王|准仙帝|真仙|大帝|古皇|至尊/.test(realm)) return ['#F0C24A', '#C9463C'];

    if (/准帝|圣人王|大圣|圣人/.test(realm)) return ['#D6B04A', '#9160D6'];

    if (/斩道|王者|教主|化龙|尊者/.test(realm)) return ['#9160D6', '#3B7A6C'];

    const palette = [['#3B7A6C', '#C89B40'], ['#8A5A2B', '#C89B40'], ['#4CA6E8', '#2FA87E'], ['#9E2B25', '#D4A24C']];

    return palette[hashStr(name) % palette.length];

  }



  function buildSay(tok, ctx) {

    const name = tok.name;

    const isMe = ctx.players.has(name) || /^(<user>|\{\{user\}\}|user)$/i.test(name);

    const shown = /^(<user>|\{\{user\}\}|user)$/i.test(name) ? (ctx.playerName || name) : name;

    const player = ctx.stat?.主角;

    const customPlayer = player?.扮演模式 === '自定义角色' || player?.扮演模式 === '天机随机';

    const playerRole = player?.接管原著角色ID || (customPlayer ? 'PLAYER' : player?.roleId);

    const avatarCtx = { eraId: ctx.eraId, eraCode: ctx.eraCode, chatId: ctx.chatId, isPlayer: isMe,

      roleId: isMe ? playerRole || undefined : undefined };

    let pick = null;

    try {

      pick = W.ZTAvatars?.pick?.(shown, avatarCtx);

    } catch (_) {}

    const seal = S(pick && pick.sealChar) || shown.charAt(0) || '？';

    const [ringA, ringB] = resolveRingColors(shown, isMe, ctx);

    const ava = h('button', {

      type: 'button',

      class: 'zt-fava' + (isMe ? ' zt-fava--me' : ''),

      style: { '--zt-ring-a': ringA, '--zt-ring-b': ringB },

      title: '点击或右键：更换「' + shown + '」的头像',

      'aria-label': '更换' + shown + '的头像',

    });

    const src = pick ? safeImgSrc(pick.src) : '';

    if (src) {

      const img = h('img', { alt: '', draggable: 'false' });

      img.addEventListener('error', () => { if (img.parentNode === ava) { ava.removeChild(img); ava.appendChild(D.createTextNode(seal)); } });

      if (W.ZTAvatars?.applyImg) W.ZTAvatars.applyImg(img, pick, 'avatar');

      else img.src = src;

      ava.appendChild(img);

    } else ava.textContent = seal;

    const open = (e) => {

      if (e) { e.preventDefault(); e.stopPropagation(); }

      const A = W.ZTAvatars;

      if (!A || typeof A.openCropModal !== 'function') return;

      try {

        A.openCropModal({ ...avatarCtx, roleId: pick?.roleId || avatarCtx.roleId, name: shown, variant: pick?.variant, scope: 'global' });

      } catch (err) { warn(err); }

    };

    ava.addEventListener('click', open);

    ava.addEventListener('contextmenu', open);

    const npcRealm = !isMe ? S(get(ctx.stat, '人物.活跃档案.' + shown + '.修为境界', '')) : '';

    const bodies = Array.isArray(tok.bodies) && tok.bodies.length ? tok.bodies : [tok.body];

    return h('div', { class: 'zt-say' + (isMe ? ' zt-say--me' : '') }, ava,

      h('div', { class: 'zt-say-c' },

        h('div', { class: 'zt-say-n' }, shown,

          isMe ? h('span', { class: 'zt-say-seal', title: '主角', text: '主' }) : null,

          npcRealm ? h('span', { class: 'zt-say-realm', text: npcRealm }) : null,

          pick?.roleId && !pick.isCustom && W.ZTAvatars?.toggleRoleStyle ? h('button', { type: 'button', class: 'zt-say-style',

            title: '单独切换' + shown + '的内置画风', text: pick.style === 'C' ? '工笔' : '精绘',

            on: { click: () => W.ZTAvatars.toggleRoleStyle(pick.roleId, { ...avatarCtx, scope: 'global' }) } }) : null),

        bodies.map(b => speechBubble(b || '……'))));

  }



  function buildScene(tok) {

    const a = tok.attrs;

    const head = [a.loc, a.time].filter(Boolean).map(fmtScene).join(' · ');

    return h('div', { class: 'zt-scene', role: 'separator', 'aria-label': '转场' + (head ? '：' + head : '') },

      h('div', { class: 'zt-scene-c' }, h('span', { class: 'zt-yun', 'aria-hidden': 'true' }), head ? h('span', { class: 'zt-scene-loc', text: head }) : null, tok.body ? inline(h('span', { class: 'zt-scene-t' }), tok.body) : null));

  }



  function skillGlyph(type, name) {

    const t = S(type), nm = S(name);

    if (/九秘/.test(t) || /字秘/.test(nm)) { const m = new RegExp('([' + NINE + '])字').exec(nm); return m ? m[1] : '秘'; }

    if (/帝/.test(t)) return '帝';

    if (/宝|凶/.test(t)) return '凶';

    if (/场域|源|阵/.test(t)) return '域';

    if (/异象/.test(t)) return '象';

    return t.charAt(0) || '术';

  }

  function skillLineage(type, name) {

    const t = S(type), nm = S(name);

    if (/九秘/.test(t) || /字秘/.test(nm)) return 'nine';

    if (/帝/.test(t)) return 'emperor';

    if (/宝|凶/.test(t)) return 'fierce';

    if (/场域|源|阵/.test(t)) return 'domain';

    return 'phenom';

  }

  function skillFormationSvg(type, name) {

    const kind = skillLineage(type, name);

    const glyph = skillGlyph(type, name);

    const svg = s('svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false' });

    const stroke = (el, w = '1.2', op = '.85', dash) => {

      el.setAttribute('fill', 'none');

      el.setAttribute('stroke', 'currentColor');

      el.setAttribute('stroke-width', w);

      el.setAttribute('opacity', op);

      if (dash) el.setAttribute('stroke-dasharray', dash);

      return el;

    };

    if (kind === 'nine') {

      // 九秘古篆阵盘：八角外框 + 九星刻位 + 中心篆印

      const oct = [];

      for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; oct.push((50 + Math.cos(a) * 43).toFixed(1) + ',' + (50 + Math.sin(a) * 43).toFixed(1)); }

      svg.appendChild(stroke(s('polygon', { points: oct.join(' ') }), '1.4', '.9'));

      svg.appendChild(stroke(s('circle', { cx: '50', cy: '50', r: '31' }), '1', '.55', '3 3'));

      for (let i = 0; i < 9; i++) {

        const a = -Math.PI / 2 + (i * Math.PI * 2) / 9;

        svg.appendChild(stroke(s('line', { x1: (50 + Math.cos(a) * 33).toFixed(1), y1: (50 + Math.sin(a) * 33).toFixed(1), x2: (50 + Math.cos(a) * 40).toFixed(1), y2: (50 + Math.sin(a) * 40).toFixed(1) }), '1.4', '.8'));

      }

      svg.appendChild(stroke(s('rect', { x: '35', y: '35', width: '30', height: '30' }), '1.3', '.9'));

    } else if (kind === 'emperor') {

      // 帝术同心道环：三重皇道同心圆 + 四象弧刃

      for (const [r, w, o, d] of [[44, '1.5', '.95', ''], [35, '1', '.6', '4 3'], [24, '1.3', '.85', '']]) {

        svg.appendChild(stroke(s('circle', { cx: '50', cy: '50', r: String(r) }), w, o, d || null));

      }

      svg.appendChild(stroke(s('path', { d: 'M50 4 V22 M50 78 V96 M4 50 H22 M78 50 H96 M18 18 L30 30 M82 18 L70 30 M18 82 L30 70 M82 82 L70 70' }), '1.2', '.75'));

    } else if (kind === 'fierce') {

      // 十凶骨文图腾：菱形凶兽骨刻 + 十字交叉骨纹

      svg.appendChild(stroke(s('polygon', { points: '50,6 92,50 50,94 8,50' }), '1.5', '.92'));

      svg.appendChild(stroke(s('polygon', { points: '50,18 80,50 50,82 20,50' }), '1', '.6'));

      svg.appendChild(stroke(s('path', { d: 'M24 24 L36 36 M76 24 L64 36 M24 76 L36 64 M76 76 L64 64 M50 10 L56 26 L50 32 L44 26 Z' }), '1.3', '.85'));

    } else if (kind === 'domain') {

      // 场域寻龙盘：八卦方圆盘 + 寻龙旋线

      svg.appendChild(stroke(s('circle', { cx: '50', cy: '50', r: '43' }), '1.4', '.9'));

      svg.appendChild(stroke(s('rect', { x: '20', y: '20', width: '60', height: '60' }), '1', '.55'));

      svg.appendChild(stroke(s('path', { d: 'M50 7 V93 M7 50 H93' }), '.9', '.45', '2 3'));

      svg.appendChild(stroke(s('path', { d: 'M50 50 m-14,0 a14,14 0 1,1 28,0 a18,18 0 1,1 -34,0' }), '1.3', '.85'));

    } else {

      // 异象星海图：星环轨道 + 四角星芒

      svg.appendChild(stroke(s('ellipse', { cx: '50', cy: '50', rx: '44', ry: '18', transform: 'rotate(-28 50 50)' }), '1.2', '.8'));

      svg.appendChild(stroke(s('ellipse', { cx: '50', cy: '50', rx: '44', ry: '18', transform: 'rotate(28 50 50)' }), '1.2', '.8'));

      svg.appendChild(stroke(s('circle', { cx: '50', cy: '50', r: '26' }), '1', '.5', '2 4'));

      for (const [cx, cy] of [[22, 26], [78, 26], [22, 74], [78, 74], [50, 12], [50, 88]]) {

        svg.appendChild(s('circle', { cx: String(cx), cy: String(cy), r: '2.2', fill: 'currentColor', opacity: '.9' }));

      }

    }

    const txt = s('text', {

      x: '50', y: '51', 'text-anchor': 'middle', 'dominant-baseline': 'central',

      fill: 'currentColor', 'font-size': '21', 'font-weight': '700',

      'font-family': '"Noto Serif SC","Songti SC",serif',

    });

    txt.textContent = glyph;

    svg.appendChild(txt);

    return h('div', { class: 'zt-skill-crest', 'data-lineage': kind, 'aria-hidden': 'true' }, svg);

  }

  function makeRelicBox(stem, fallbackSvgFn, title, boxClass) {

    const box = h('div', { class: boxClass || 'zt-relic', title: title || '' });

    const fb = () => { if (!box.querySelector('svg')) box.appendChild(fallbackSvgFn()); };

    const img = stem ? makeArtImg(stem, fb) : null;

    if (img) box.appendChild(img);

    if (!img || img.hidden) fb();

    if (img) img.addEventListener('load', () => { const sv = box.querySelector('svg'); if (sv) sv.remove(); });

    return box;

  }



  function buildSkill(tok) {

    const a = tok.attrs;

    const nm = fmtScene(a.name) || '无名之术';

    const tp = a.type ? fmtScene(a.type) : '';

    const rk = a.rank ? fmtScene(a.rank) : '';

    const usr = a.user ? fmtScene(a.user) : '';

    const kind = skillLineage(a.type, a.name);

    const crest = makeRelicBox(

      SKILL_ART[kind] || 'emblem-skill-phenom',

      () => skillFormationSvg(a.type, a.name).firstChild,

      nm,

      'zt-skill-crest'

    );

    crest.setAttribute('data-lineage', kind);

    crest.setAttribute('aria-hidden', 'true');

    return card('zt-skill', tok, crest,

      [h('b', { text: nm }), tp ? chip(tp, 'gold') : null, rk ? chip('威能 · ' + rk, 'pri') : null, usr ? h('span', { class: 'zt-sub', text: '施术 · ' + usr }) : null], tok.body);

  }



  function brokenChainSvg() {

    const svg = s('svg', { viewBox: '0 0 120 36', 'aria-hidden': 'true', focusable: 'false' });

    const ln = (attrs) => s('rect', Object.assign({ fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', rx: '5' }, attrs));

    svg.appendChild(ln({ x: '4', y: '11', width: '20', height: '14' }));

    svg.appendChild(ln({ x: '20', y: '13', width: '20', height: '10' }));

    svg.appendChild(ln({ x: '80', y: '13', width: '20', height: '10' }));

    svg.appendChild(ln({ x: '96', y: '11', width: '20', height: '14' }));

    // 中央崩断火花与裂口

    svg.appendChild(s('path', {

      d: 'M46 18 L54 11 M48 24 L57 22 M74 18 L66 11 M72 24 L63 22 M60 4 L60 12 M60 24 L60 32',

      fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round',

    }));

    return svg;

  }



  function buildLuck(tok) {

    const a = tok.attrs;

    const tier = TIER_COLOR[a.tier] ? a.tier : '白';

    const act = S(a.action || '触发').trim();

    const layout = /晋阶|蜕变|升阶/.test(act) ? 'evo' : (/化解|压制|破劫/.test(act) ? 'break' : (/劫兆|预警|死劫/.test(act) ? 'omen' : 'trigger'));

    const tierStem = TIER_ART[tier] || 'tier-white';

    const badge = makeRelicBox(tierStem, () => sealFallbackSvg(tier), tier + '阶命格玉印', 'zt-luck-seal');

    const chips = [

      h('b', { text: a.name || '无名命格' }),

      chip(tier + '阶', /厄|绝/.test(tier) ? 'warn' : 'gold'),

      act ? chip(act, layout === 'omen' ? 'warn' : (layout === 'evo' || layout === 'break' ? 'fill' : 'pri')) : null,

    ];



    const root = h('div', {

      class: 'zt-cd zt-luck zt-luck--' + layout + (tok.pending ? ' zt-pending' : ''),

      'data-tier': tier,

      'data-luck-layout': layout,

      style: { '--zt-tier': TIER_COLOR[tier] },

    });



    if (layout === 'trigger') {

      // 版式 1：古玉印铭章 + 紧凑单行玉简条

      root.appendChild(h('div', { class: 'zt-luck-row' },

        badge,

        h('div', { class: 'zt-cd-m' },

          h('div', { class: 'zt-cd-h' }, chips, tok.body ? h('span', { class: 'zt-sub', text: ' · ' }) : null, tok.body ? inline(h('span', { class: 'zt-cd-b' }), tok.body) : null))));

      return root;

    }



    root.appendChild(h('div', { class: 'zt-luck-row' }, badge, h('div', { class: 'zt-cd-m' }, h('div', { class: 'zt-cd-h' }, chips))));



    if (layout === 'evo') {

      // 版式 2：旧印碎裂 ▸ 道柱冲霄 ▸ 新玉印翻转升阶碑

      const splitArrow = /(?:→|->|▸|蜕变为|晋阶为)/.exec(S(a.name) + ' ' + S(tok.body));

      const oldName = S(a.from) || (splitArrow ? cut(S(a.name).split(/→|->|▸/)[0] || '旧命印', 16) : '旧印碎裂');

      const newName = S(a.to || a.name) || '新玉印';

      root.appendChild(h('div', { class: 'zt-luck-evo' },

        h('span', { class: 'zt-luck-old', text: oldName }),

        h('span', { class: 'zt-luck-pillar', 'aria-hidden': 'true' }, '▸ 道柱冲霄 ▸'),

        h('span', { class: 'zt-luck-new', text: newName })));

    } else if (layout === 'break') {

      // 版式 3：SVG 折仙锁链崩断图

      root.appendChild(h('div', { class: 'zt-luck-chain' },

        brokenChainSvg(),

        h('div', { class: 'zt-cd-m' },

          chip(/压制/.test(act) ? '凶煞镇压' : '折仙锁链崩断', 'gold'),

          tok.body ? inline(h('div', { class: 'zt-cd-b' }), tok.body) : null)));

      return root;

    } else if (layout === 'omen') {

      // 版式 4：未显 ▸ 将至 ▸ 临头 三段刻度血色裂碑

      const stageHint = S(a.stage || a.level) + ' ' + S(tok.body);

      const activeStep = /临头|爆发|降临|迫在眉睫/.test(stageHint) ? 2 : (/未显|潜伏|萌芽/.test(stageHint) ? 0 : 1);

      const steps = ['未显 · 因果暗生', '将至 · 劫云压顶', '临头 · 死劫爆发'];

      root.appendChild(h('div', { class: 'zt-luck-omen', role: 'group', 'aria-label': '死劫刻度' },

        steps.map((label, idx) => h('div', { class: 'zt-omen-step' + (idx <= activeStep ? ' zt-on' : ''), text: label }))));

    }



    if (tok.body) root.appendChild(inline(h('div', { class: 'zt-cd-b' }), tok.body));

    return root;

  }



  function gazeDecor(mode) {

    const svg = s('svg', { viewBox: '0 0 200 14', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' });

    const line = (d, w, o) => s('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': w, opacity: o, 'vector-effect': 'non-scaling-stroke' });

    if (mode === '敌意') {

      const d = 'M0 7 L28 6 L36 2 L47 11 L60 5 L74 9 L88 3 L100 8 L112 4 L126 10 L139 5 L151 9 L163 3 L172 8 L200 7';

      svg.appendChild(line(d, '5', '.28')); svg.appendChild(line(d, '1.6', '1'));

    } else if (mode === '护道') {

      svg.appendChild(line('M0 7 H200', '1', '.5'));

      svg.appendChild(line('M100 1 V13 M84 3 L92 7 L84 11 M116 3 L108 7 L116 11 M64 5 L72 7 L64 9 M136 5 L128 7 L136 9', '1.3', '.95'));

    } else {

      svg.appendChild(line('M70 14 A30 11 0 0 1 130 14', '1.5', '1'));

      svg.appendChild(line('M48 14 A52 13 0 0 1 152 14', '1.2', '.65'));

      svg.appendChild(line('M22 14 A78 14 0 0 1 178 14', '1', '.35'));

    }

    return h('div', { class: 'zt-gaze-rift' }, svg);

  }

  function buildGaze(tok) {

    const a = tok.attrs;

    const lv = Math.max(0, Math.min(4, parseInt(a.level, 10) || 1));

    const mode = /护道|善/.test(S(a.mode)) ? '护道' : (/敌/.test(S(a.mode)) ? '敌意' : '警示');

    const sourceLabel = fmtScene(a.source) || '不可名状';

    const rawShield = S(a.shield).trim();

    const hasShield = rawShield && !/^无/.test(rawShield);

    const shieldSpec = hasShield ? resolveTreasureSpec(rawShield, rawShield) : null;

    const shieldReplaced = (hasShield && shieldSpec && shieldSpec.itemId && shieldSpec.stem)

      ? rawShield.replace(/\b(?:WM|ZT|SX)-ITEM-\d{2}\b/gi, shieldSpec.name)

      : rawShield;

    const shieldLabel = hasShield ? fmtScene(shieldReplaced) : '';

    const gazeStem = (shieldSpec && shieldSpec.stem) ? shieldSpec.stem : 'emblem-gaze';

    const gazeTitle = (shieldSpec && shieldSpec.stem) ? ('遮天重宝：' + shieldLabel) : ('岁月长河注视 · ' + sourceLabel);

    const gazeThumb = makeRelicBox(gazeStem, () => sealFallbackSvg('眸'), gazeTitle, 'zt-gaze-shield-thumb');

    const pips = h('span', { class: 'zt-pips', role: 'img', 'aria-label': '注视等级 ' + lv + ' / 4' });

    for (let i = 1; i <= 4; i++) pips.appendChild(h('span', { class: 'zt-pip' + (i <= lv ? ' zt-on' : '') }));

    const bodyRow = h('div', { class: 'zt-gaze-body-row' },

      gazeThumb,

      tok.body ? inline(h('div', { class: 'zt-cd-b zt-cd-m' }), tok.body) : null);

    return h('div', { class: 'zt-cd zt-gaze' + (tok.pending ? ' zt-pending' : ''), 'data-mode': mode, 'data-lv': String(lv) },

      gazeDecor(mode),

      h('div', { class: 'zt-cd-h' }, h('b', { text: (mode === '护道' ? '护道回眸 · ' : '岁月注视 · ') + sourceLabel }), pips,

        chip(cnLevel(lv) + ' · ' + GAZE_NAMES[lv]), chip(mode === '敌意' ? '敌意 · 赤金裂隙' : (mode === '护道' ? '护道 · 暖金帝韵' : '警示 · 暗金钟波')),

        hasShield ? chip('遮蔽 · ' + shieldLabel, 'fill') : null),

      bodyRow);

  }



  function buildEdict(tok) {

    const a = tok.attrs;

    const delta = S(a.delta).trim();

    const badge = makeRelicBox('emblem-edict', () => sealFallbackSvg('旨'), a.action || '道统法旨');

    return card('zt-edict', tok, badge,

      [h('b', { text: a.action || '道统法旨' }), delta ? chip('源石 ' + delta, /^[-−－]/.test(delta) ? 'warn' : 'gold') : null, h('span', { class: 'zt-sub', text: '金印结算' })], tok.body);

  }

  function buildBlood(tok) {

    const a = tok.attrs;

    const badge = makeRelicBox('emblem-blood', () => sealFallbackSvg('血'), a.name || '血脉复苏');

    return card('zt-blood', tok, badge,

      [h('b', { text: a.name || '无名血脉' }), a.state ? chip(a.state, /护主/.test(a.state) ? 'gold' : (/褪/.test(a.state) ? '' : 'warn')) : null, a.concentration ? chip('浓度 ' + a.concentration) : null], tok.body);

  }

  function buildPhys(tok) {

    const a = tok.attrs;

    const badge = makeRelicBox('emblem-physique', () => sealFallbackSvg('骨'), a.name || '道骨显威');

    return card('zt-phys', tok, badge,

      [h('b', { text: a.name || '无名体质' }), a.phenomenon ? h('span', { class: 'zt-phen', text: '异象「' + a.phenomenon + '」' }) : null, a.state ? chip(a.state, /破咒/.test(a.state) ? 'gold' : 'pri') : null], tok.body);

  }

  function buildAnnals(tok, ctx) {

    const a = tok.attrs;

    const mode = /薪火|换代/.test(S(a.mode)) ? '薪火换代' : '自封仙源';

    const eraNum = /^E([0-8])$/.exec(S(ctx && ctx.eraId));

    const karmaStem = 'karma-e' + (eraNum ? eraNum[1] : '6');

    const plateImg = makeArtImg(karmaStem);

    const plate = plateImg ? h('div', { class: 'zt-annals-plate', 'aria-hidden': 'true' }, plateImg) : null;

    const lines = S(tok.body).split(/\n+/).map((x) => x.replace(/^\s*(?:\d+|[一二三四五六七八九十]+)[.、．)）]\s*/, '').trim()).filter(Boolean);

    const list = h('ol', { class: 'zt-annals-l', tabindex: '0', 'aria-label': (mode === '薪火换代' ? '家族传薪竹简' : '封源沧桑碑刻') + '，共 ' + lines.length + ' 行' }, lines.map((x) => inline(h('li'), x)));

    return h('div', { class: 'zt-cd zt-annals' + (tok.pending ? ' zt-pending' : ''), 'data-mode': mode },

      plate,

      h('div', { class: 'zt-cd-h' }, h('b', { text: a.title || '纪元更迭' }), chip(mode === '薪火换代' ? '薪火换代 · 竹简' : '自封仙源 · 碑刻', 'gold'), a.span ? chip('跨越 ' + a.span) : null), list);

  }



  function sealFallbackSvg(char) {

    const svg = s('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true', focusable: 'false' });

    svg.appendChild(s('rect', { x: '4', y: '4', width: '40', height: '40', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6' }));

    const t = s('text', { x: '24', y: '25', 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: 'currentColor', 'font-size': '18', 'font-weight': '700' });

    t.textContent = char;

    svg.appendChild(t);

    return svg;

  }



  // ⑪ <天机 gf="..." action="...">

  function buildTianji(tok) {

    const a = tok.attrs;

    const spec = resolveGfSpec(a.gf, a.action);

    const artBox = h('div', { class: 'zt-tj-art', title: spec.name });

    const img = makeArtImg(spec.id, () => {

      if (!artBox.querySelector('svg')) artBox.appendChild(sealFallbackSvg('机'));

    });

    if (img) artBox.appendChild(img);

    if (!img || img.hidden) artBox.appendChild(sealFallbackSvg('机'));

    if (img) img.addEventListener('load', () => { const sv = artBox.querySelector('svg'); if (sv) sv.remove(); });



    const lines = S(tok.body).split(/\n+|；/).map((x) => x.trim()).filter(Boolean);

    let contentNode = null;

    if (spec.layout === 'mirror' && lines.length >= 2) {

      contentNode = h('div', { class: 'zt-tj-branches' }, lines.slice(0, 3).map((line, i) => {

        const m = /^([^：:]{1,12})[：:]([\s\S]+)$/.exec(line);

        const title = m ? fmtScene(m[1].trim()) : ('推演分支 · ' + ['一', '二', '三'][i]);

        const desc = m ? m[2].trim() : line;

        return h('div', { class: 'zt-tj-branch' }, h('div', { class: 'zt-tj-branch-t', text: title }), inline(h('div'), desc));

      }));

    } else if (spec.layout === 'stele' && lines.length >= 1) {

      contentNode = h('div', { class: 'zt-tj-replies' }, lines.map((line) => {

        const m = /^(\[[^\]]+\]\s*)?([^：:\n]{1,18})[：:]([\s\S]+)$/.exec(line);

        if (m) {

          return h('div', { class: 'zt-tj-reply' },

            m[1] ? chip(fmtScene(m[1].trim()), 'pri') : null,

            h('span', { class: 'zt-tj-reply-who', text: (m[1] ? ' ' : '') + fmtScene(m[2].trim()) + '：' }),

            inline(h('span'), m[3].trim()));

        }

        return inline(h('div', { class: 'zt-tj-reply' }), line);

      }));

    } else if (tok.body) {

      contentNode = inline(h('div', { class: 'zt-cd-b' }), tok.body);

    }



    const layoutLabel = spec.layout === 'coffer' ? '造化金匣' : (spec.layout === 'mirror' ? '铜镜推演' : (spec.layout === 'stele' ? '跨界铜碑' : '天机法器'));

    return h('div', { class: 'zt-cd zt-tianji zt-tianji--' + spec.layout + (tok.pending ? ' zt-pending' : ''), 'data-gf': spec.id },

      artBox,

      h('div', { class: 'zt-cd-m' },

        h('div', { class: 'zt-cd-h' }, h('b', { text: fmtScene(spec.name) }), a.action ? chip(fmtScene(a.action), 'gold') : null, chip(layoutLabel, 'pri')),

        contentNode));

  }



  // ⑫ <仙珍 id="..." tier="..." status="..." name="...">

  function buildTreasure(tok) {

    const a = tok.attrs;

    const spec = resolveTreasureSpec(a.id, a.name || tok.body);

    const title = fmtScene((a.name && a.name.trim().toUpperCase() !== spec.itemId) ? a.name : (spec.name || a.name || '无名仙珍'));

    const excl = fmtScene(a.excl || spec.excl || '');

    const trStem = spec.stem || 'emblem-treasure';

    const artBox = makeRelicBox(trStem, () => sealFallbackSvg('宝'), title, 'zt-tr-art');



    const headKids = [

      h('b', { text: title }),

      excl ? chip(excl, 'gold') : null,

      a.tier ? chip(fmtScene(a.tier), /极道|仙王|准仙帝|仙帝/.test(a.tier) ? 'gold' : 'pri') : null,

      a.status ? chip(fmtScene(a.status), /易主|镇压|损毁/.test(a.status) ? 'warn' : 'fill') : null,

    ];

    return card('zt-treasure', tok, artBox, headKids, tok.body);

  }



  const BUILDERS = {

    code: tok => h('pre', { class: 'zt-code', text: tok.body }),

    para: buildPara, say: buildSay, story: buildStory, scene: buildScene, skill: buildSkill,

    气运: buildLuck, 注视: buildGaze, 道统: buildEdict, 血脉: buildBlood, 体质: buildPhys,

    编年: buildAnnals, 天机: buildTianji, 仙珍: buildTreasure,

  };



  // ─────────────────────────── 6. 楼层渲染与中文账单 / 快捷微栏 ───────────────────────────

  function makeCtx(mesEl, stat) {

    const st = isObj(stat) ? stat : null;

    const hc = hostCtx();

    const playerName = S(get(st, '主角.姓名', ''));

    const players = new Set([playerName].concat(asArr(get(st, '主角.道号或化名', [])).map(S), [S(hc && hc.name1)]).filter(Boolean));

    let ei = ['E0', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8'].indexOf(S(get(st, '时空.当前纪元ID', '')));

    if (ei < 0) ei = ERA_CODES.indexOf(S(get(st, '时空.当前纪元码', '')));

    if (ei < 0) ei = 6;

    let box = memo.get(mesEl);

    if (!box) { box = { updOpen: false, updRaw: false, microOpen: true, tone: '', replyIdx: 0 }; memo.set(mesEl, box); }

    box.tone = hostTone(mesEl);

    let chatId = '';

    try { chatId = S(hc && (hc.chatId || (typeof hc.getCurrentChatId === 'function' ? hc.getCurrentChatId() : ''))); } catch (_) {}

    return { stat: st, players, playerName, eraId: 'E' + ei, eraCode: ERA_CODES[ei], chatId, box, epoch: avatarEpoch + ':' + artEpoch + ':' + Array.from(players).join('|'), speakers: [] };

  }

  function fillContent(holder, block, ctx) {

    const sig = hashStr(block.text) + ':' + block.text.length + ':' + (block.closed ? 1 : 0) + ':' + hashStr(ctx.epoch) + ':' + ctx.eraCode + ':' + S(get(ctx.stat, '时空.所在地点ID', ''));

    const previous = contentCache.get(holder);

    const mounted = previous && previous.root === holder.firstChild;

    if (mounted && holder.getAttribute('data-zt-sig') === sig) {

      paintRoot(previous.root, ctx.box.tone);

      ctx.speakers.push(...previous.speakers);

      ctx.eraCode = previous.eraCode;

      ctx.eraId = previous.eraId;

      return;

    }

    const root = mounted ? previous.root : h('div', { class: 'zt-fl zt-floor' });

    paintRoot(root, ctx.box.tone);

    const tokens = mergeConsecutiveSay(tokenize(block.text, !block.closed), ctx);

    const slots = [], speakers = [];

    for (const [index, tok] of tokens.entries()) {

      if (tok.type === 'story' && ERA_CODES.includes(S(tok.attrs.era))) {

        ctx.eraCode = tok.attrs.era;

        ctx.eraId = 'E' + ERA_CODES.indexOf(ctx.eraCode);

      }

      if (tok.type === 'say' && tok.name && !ctx.players.has(tok.name)) speakers.push(tok.name);

      const prior = mounted && previous.slots[index];

      const contextKey = tok.type === 'say' ? ctx.epoch + ':' + ctx.eraCode :

        tok.type === 'para' || tok.type === 'code' ? '' : artEpoch + ':' + ctx.eraId + ':' + S(get(ctx.stat, '时空.所在地点ID', ''));

      const sameCard = prior && prior.tok.type === tok.type && prior.tok.name === tok.name;

      let node;

      if (sameCard && prior.contextKey === contextKey && prior.tok.raw === tok.raw && !!prior.tok.pending === !!tok.pending) {

        node = prior.node;

      } else if (sameCard && tok.type === 'say' && prior.contextKey === contextKey) {

        // 同一位说话人还在吐字时保留头像、按钮、焦点和已经写定的气泡。

        node = prior.node;

        const column = node.querySelector('.zt-say-c');

        const bubbles = Array.from(column.querySelectorAll('.zt-say-b'));

        tok.bodies.forEach((body, i) => {

          if (prior.tok.bodies[i] === body) return;

          const bubble = speechBubble(body || '……');

          if (bubbles[i]) {

            column.insertBefore(bubble, bubbles[i]);

            column.removeChild(bubbles[i]);

          } else column.appendChild(bubble);

        });

        for (const extra of bubbles.slice(tok.bodies.length)) column.removeChild(extra);

      } else {

        try { node = (BUILDERS[tok.type] || buildPara)(tok, ctx); }

        catch (e) { warn(e); node = h('p', { class: 'zt-p', text: tok.raw }); }

        // 正在增长的同一张异象卡即使需要重建内部结构，也只在首次插入时运行入场动效。

        if (!sameCard && tok.type !== 'para' && tok.type !== 'code') node.classList.add('zt-enter');

        if (prior) {

          root.insertBefore(node, prior.node);

          root.removeChild(prior.node);

        } else root.appendChild(node);

      }

      slots.push({ node, tok, contextKey });

    }

    if (mounted) {

      for (const old of previous.slots.slice(slots.length)) root.removeChild(old.node);

    } else {

      clear(holder);

      holder.appendChild(root);

    }

    ctx.speakers.push(...speakers);

    contentCache.set(holder, { root, slots, speakers, eraCode: ctx.eraCode, eraId: ctx.eraId });

    holder.setAttribute('data-zt-sig', sig);

  }



  function opText(op) {

    const names = { replace: '改', add: '增', remove: '删', move: '移', copy: '抄', test: '验', delta: '增减', insert: '插' };

    let val = '';

    if (op && Object.prototype.hasOwnProperty.call(op, 'value')) { try { val = typeof op.value === 'string' ? op.value : JSON.stringify(op.value); } catch (_) { val = S(op.value); } }

    return { tag: names[S(op && op.op)] || S(op && op.op) || '？', line: S(op && op.path) + (op && op.from ? ' ← ' + S(op.from) : '') + (val !== '' ? ' → ' + cut(val, 90) : '') };

  }

  function fmtOpVal(v) {

    if (v === undefined) return '';

    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return cut(String(v), 48);

    if (isObj(v)) {

      const hint = v.姓名 || v.标准真名 || v.名称 || v.物品 || v.标题 || v.修为境界 || v.实际改写 || v.效果摘要;

      if (hint) return cut(S(hint), 48);

    }

    try { return cut(JSON.stringify(v), 48); } catch (_) { return ''; }

  }

  function summarizeOpsChinese(ops) {

    if (!Array.isArray(ops) || !ops.length) return [];

    const rows = [];

    for (const op of ops) {

      const p = S(op && op.path).replace(/~1/g, '/').replace(/~0/g, '~');

      const segs = p.split('/').filter(Boolean);

      const act = S(op && op.op);

      const val = op && op.value;

      if (segs[0] === '人物' && segs[1] === '活跃档案' && segs[2]) {

        const sub = segs[3] || '';

        rows.push({

          cat: act === 'add' && !sub ? '新增人物' : (sub === '在场' ? (val === false ? '人物离场' : '人物登场') : '人物动态'),

          kind: act === 'add' ? 'gold' : 'pri',

          text: segs[2] + (sub ? ' · ' + sub + '：' + fmtOpVal(val) : (isObj(val) && val.修为境界 ? '（' + val.修为境界 + '）' : ' 入场记录')),

        });

      } else if (segs[0] === '人物' && segs[1] === '永久名册' && segs[2]) {

        const sub = segs[3] || '';

        const isFavor = sub.includes('好感') || (isObj(val) && val.好感度 !== undefined);

        rows.push({

          cat: isFavor ? '好感变动' : '名册记载',

          kind: isFavor ? 'gold' : 'pri',

          text: (isObj(val) && val.标准真名 ? val.标准真名 : segs[2]) + (sub ? ' · ' + sub + '：' + fmtOpVal(val) : ''),

        });

      } else if (segs[0] === '主角' && segs[1] === '修行') {

        const sub = segs[2] || '修行';

        rows.push({ cat: /境界/.test(sub) ? '境界跃迁' : '修行精进', kind: 'gold', text: sub + ' → ' + fmtOpVal(val) });

      } else if (p.includes('纯净源')) {

        rows.push({ cat: '源石增减', kind: 'gold', text: (segs[0] === '势力与大世' ? '道统源库' : '随身纯净源') + ' → ' + fmtOpVal(val) + (typeof val === 'number' ? ' 斤' : '') });

      } else if (segs[0] === '主角' && segs[1] === '气运') {

        const tName = segs[3] || segs[2] || '命格';

        rows.push({ cat: '命盘演化', kind: act === 'remove' ? 'warn' : 'gold', text: tName + (segs[4] ? ' · ' + segs[4] : '') + (val !== undefined ? ' → ' + fmtOpVal(val) : '（移除）') });

      } else if (segs[0] === '主角' && segs[1] === '行囊重宝') {

        rows.push({ cat: '重宝出入', kind: 'pri', text: (segs[2] || '重宝') + (segs[3] ? ' · ' + segs[3] : '') + (val !== undefined ? ' → ' + fmtOpVal(val) : '（消耗）') });

      } else if (segs[0] === '主角' && (segs[1] === '主修经文' || segs[1] === '掌握秘术与宝术')) {

        rows.push({ cat: '经术增修', kind: 'gold', text: segs[1] + '：' + fmtOpVal(val) });

      } else if (segs[0] === '主角' && segs[1] === '资源状态') {

        rows.push({ cat: /道伤/.test(S(segs[2])) ? '道伤变化' : '神力状态', kind: 'warn', text: (segs[2] || '状态') + ' → ' + fmtOpVal(val) });

      } else if (segs[0] === '因果') {

        rows.push({ cat: '因果改命', kind: 'gold', text: (segs[1] || '因果') + (segs[2] ? ' · ' + segs[2] : '') + (val !== undefined ? '：' + fmtOpVal(val) : '') });

      } else if (segs[0] === '时空') {

        rows.push({ cat: '时空推进', kind: 'pri', text: (segs[1] || '时空') + (segs[2] ? ' · ' + segs[2] : '') + ' → ' + fmtOpVal(val) });

      } else if (segs[0] === '金手指') {

        rows.push({ cat: '天机核销', kind: 'gold', text: segs.slice(1).join('·') + (val !== undefined ? ' → ' + fmtOpVal(val) : '') });

      } else {

        rows.push({ cat: '道痕调整', kind: '', text: segs.join('·') + (val !== undefined ? ' → ' + fmtOpVal(val) : '') });

      }

    }

    return rows;

  }



  function fillUpdate(holder, upd, ctx) {

    const sig = 'u' + hashStr(upd.patchText + '\u0001' + upd.analysis.join('\n')) + ':' + (upd.closed ? 1 : 0);

    if (holder.getAttribute('data-zt-sig') === sig && holder.firstChild) { paintRoot(holder.firstChild, ctx.box.tone); return; }

    const count = upd.ops ? upd.ops.length : 0;

    const ledgerRows = upd.ops ? summarizeOpsChinese(upd.ops) : [];

    const label = value=>formatSceneText(value,id=>ctx.stat?.人物?.永久名册?.[id]?.标准真名 || W.ZTAvatars?.canon?.(id));

    const catSet = Array.from(new Set(ledgerRows.map((r) => r.cat))).slice(0, 5);



    const body = h('div', { class: 'zt-upd-body' });



    const renderBodyContent = () => {

      clear(body);

      const modeBtn = h('button', {

        type: 'button',

        class: 'zt-upd-mode',

        text: ctx.box.updRaw ? '切换：中文账单' : '切换：原始补丁',

        on: {

          click: (e) => {

            e.preventDefault(); e.stopPropagation();

            ctx.box.updRaw = !ctx.box.updRaw;

            renderBodyContent();

          },

        },

      });

      body.appendChild(h('div', { class: 'zt-upd-head' }, h('div', { class: 'zt-upd-t', text: '本层推演' }), modeBtn));

      body.appendChild(upd.analysis.length ? h('ol', null, upd.analysis.map((x) => h('li', { text: label(x.replace(/^\s*\d+[.、．)）]\s*/, '')) }))) : h('div', { class: 'zt-upd-raw', text: '本层没有推演记录。' }));

      body.appendChild(h('div', { class: 'zt-upd-t', text: ctx.box.updRaw ? '原始补丁' : '中文人话变动账单' }));



      if (upd.ops) {

        if (!count) {

          body.appendChild(h('div', { class: 'zt-upd-raw', text: '全部保持，本层没有改动变量。' }));

        } else if (!ctx.box.updRaw) {

          const list = h('div', { class: 'zt-upd-ledger' });

          ledgerRows.slice(0, 60).forEach((r) => {

            list.appendChild(h('div', { class: 'zt-upd-lrow' }, chip(r.cat, r.kind), h('span', { text: label(r.text) })));

          });

          body.appendChild(list);

          if (count > 60) body.appendChild(h('div', { class: 'zt-upd-raw', text: '……其余 ' + (count - 60) + ' 处从略' }));

        } else {

          upd.ops.slice(0, 60).forEach((op) => { const t = opText(op); body.appendChild(h('div', { class: 'zt-upd-op' }, h('b', { text: t.tag }), h('span', { text: t.line }))); });

          if (count > 60) body.appendChild(h('div', { class: 'zt-upd-raw', text: '……其余 ' + (count - 60) + ' 处从略' }));

        }

      } else {

        body.appendChild(h('div', { class: 'zt-upd-raw', text: upd.patchText ? '补丁未能解析，原文：\n' + cut(upd.patchText, 800) : (upd.closed ? '本层没有补丁。' : '补丁书写中……') }));

      }

    };

    renderBodyContent();



    const summary = h('summary', { class: 'zt-upd-seal', 'aria-expanded': ctx.box.updOpen ? 'true' : 'false', title: '展开核对中文变动账单与原始补丁' },

      h('span', { class: 'zt-upd-ico', 'aria-hidden': 'true', text: '机' }), h('span', { text: '天机道痕账单' }),

      h('span', { class: 'zt-upd-n', text: upd.ops ? (count ? count + ' 项' : '无变动') : (upd.closed ? '待核对' : '书写中') }));

    const tally = catSet.length

      ? h('span', { class: 'zt-upd-tally' }, catSet.map((c) => chip(c, /新增|跃迁|源石|命盘|天机|经术/.test(c) ? 'gold' : (/道伤/.test(c) ? 'warn' : 'pri'))))

      : null;

    if (tally) summary.appendChild(tally);

    const existing = holder.firstChild;

    const root = existing || h('details', { class: 'zt-fl zt-upd', open: ctx.box.updOpen });

    if (existing) clear(root);

    else {

      root.addEventListener('toggle', () => {

        ctx.box.updOpen = root.open;

        root.querySelector('summary')?.setAttribute('aria-expanded', String(root.open));

      });

    }

    summary.setAttribute('aria-expanded', String(!!root.open));

    root.appendChild(summary);

    root.appendChild(body);

    paintRoot(root, ctx.box.tone);

    if (!existing) holder.appendChild(root);

    holder.setAttribute('data-zt-sig', sig);

  }



  const FLOOR_REPLIES = [

    (me, who) => me + '神色如常，目光在' + who + '身上略停一息，缓缓开口：「把话说透。」',

    (me, who) => me + '未作多余寒暄，只向' + who + '抬手示意：「规矩按当场来，先说你的条件。」',

    (me, who) => me + '收拢周身气机，看向' + who + '：「此事我记下了。接下来怎么走，你看清楚再定。」',

  ];

  const NEXT_ROUND_NOTE = '（下轮叮嘱：严禁代写 <user> 的台词、动作、心理与决定；只写 NPC 与环境的真实反馈，停在需要我抉择之处。去油去八股：不用排比三连，不写总结升华句，不堆形容词，高位者沉静寡言。按当前章号与在场人物知情边界推进，严禁剧透后续。）';



  function syncMicroBar(mesEl, ctx, show) {

    const textEl = (mesEl && mesEl.querySelector && mesEl.querySelector('.mes_text')) || mesEl;

    if (!textEl) return;

    const existing = textEl.querySelector('.zt-micro-root');

    if (!show) {

      if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

      return;

    }

    const me = ctx.playerName || S(get(ctx.stat, '主角.姓名', '')) || '我';

    const present = Object.entries(get(ctx.stat, '人物.活跃档案', {}) || {}).filter(([, p]) => p && p.在场).map(([k]) => k);

    const who = (ctx.speakers && ctx.speakers[0]) || present[0] || '对方';

    const root = existing || h('div', { class: 'zt-fl zt-micro-root' });

    paintRoot(root, ctx.box.tone);

    clear(root);



    const status = h('span', { class: 'zt-micro-note', text: '仅填输入框 · 绝不代发' });

    const draftBtn = h('button', {

      type: 'button',

      class: 'zt-micro-btn',

      text: '拟回复草稿',

      title: '把一句克制不油腻的回复草稿填入输入框，可反复点按换句，绝不自动发送',

      on: {

        click: (e) => {

          e.preventDefault(); e.stopPropagation();

          const fn = FLOOR_REPLIES[ctx.box.replyIdx % FLOOR_REPLIES.length];

          ctx.box.replyIdx++;

          const ok = fillTavernInput(fn(me, who));

          status.textContent = ok ? '已填入回复草稿（第 ' + ((ctx.box.replyIdx - 1) % FLOOR_REPLIES.length + 1) + ' 式）' : '未找到输入框（#send_textarea）';

        },

      },

    });

    const noteBtn = h('button', {

      type: 'button',

      class: 'zt-micro-btn',

      text: '下轮叮嘱（去油去八股）',

      title: '追加去八股、禁代写叮嘱到输入框末尾，绝不自动发送',

      on: {

        click: (e) => {

          e.preventDefault(); e.stopPropagation();

          const ok = fillTavernInput(NEXT_ROUND_NOTE, { append: true });

          status.textContent = ok ? '已追加下轮叮嘱到输入框' : '未找到输入框（#send_textarea）';

        },

      },

    });

    const toggleBtn = h('button', {

      type: 'button',

      class: 'zt-micro-toggle',

      'aria-expanded': ctx.box.microOpen ? 'true' : 'false',

      text: ctx.box.microOpen ? '收起微栏' : '展开快捷微栏',

      on: {

        click: (e) => {

          e.preventDefault(); e.stopPropagation();

          ctx.box.microOpen = !ctx.box.microOpen;

          syncMicroBar(mesEl, ctx, true);

        },

      },

    });

    const wrap = h('div', { class: 'zt-micro-wrap' }, toggleBtn);

    if (ctx.box.microOpen) {

      wrap.appendChild(draftBtn);

      wrap.appendChild(noteBtn);

      wrap.appendChild(status);

    }

    root.appendChild(wrap);

    if (!existing) textEl.appendChild(root);

  }



  function isAiFloorMes(mesEl, raw) {

    if (!mesEl || isApiError(raw) || /<五色祭坛开局>/.test(S(raw))) return false;

    if (mesEl.getAttribute && mesEl.getAttribute('is_user') === 'true') return false;

    if (mesEl.querySelector && mesEl.querySelector('[data-zt-opening="1"]')) return false;

    const idx = mesIndexOf(mesEl);

    if (idx >= 0) {

      const msg = hostChat()[idx];

      if (msg && (msg.is_user || msg.is_system)) return false;

    }

    return true;

  }



  function hasDirtyRawSiblings(textEl) {

    const keep = '.mes_reasoning,.mes_reasoning_details,[data-zt-content],[data-zt-upd],[data-zt-opening],.zt-micro-root,.TH-render,pre';

    for (const child of Array.from(textEl.childNodes)) {

      if (child.nodeType === 3) {

        if (S(child.nodeValue).trim()) return true;

        continue;

      }

      if (child.nodeType === 1) {

        if (child.matches(keep)) continue;

        if (child.querySelector(keep)) {

          if (hasDirtyRawSiblings(child)) return true;

          continue;

        }

        return true;

      }

    }

    return false;

  }



  function clearFallbackRawSiblings(textEl) {

    const keep = '.mes_reasoning,.mes_reasoning_details,[data-zt-content],[data-zt-upd],[data-zt-opening],.zt-micro-root,.TH-render,pre';

    for (const child of Array.from(textEl.childNodes)) {

      if (child.nodeType === 1) {

        if (child.matches(keep)) continue;

        if (child.querySelector(keep)) { clearFallbackRawSiblings(child); continue; }

      }

      textEl.removeChild(child);

    }

  }



  /** 渲染一层。makeHolders=true 时（预览页直接调用）若没有正则占位就现造一个 */

  function renderInto(mesEl, raw, stat, makeHolders, opts) {

    if (!mesEl || agentMode() || isApiError(raw)) return false;

    const textEl = mesEl.querySelector?.('.mes_text') || (mesEl.matches?.('.mes_text') || (makeHolders && !mesEl.matches?.('.mes')) ? mesEl : null);

    if (!textEl) return false; // 宿主刚插入外壳时，等消息正文容器就位，保留头像和操作栏。

    const inReasoning = (el) => !!(el.closest && el.closest('.mes_reasoning,.mes_reasoning_details,.TH-render,pre'));

    let holders = Array.from(textEl.querySelectorAll('[data-zt-content="1"]')).filter((el) => !inReasoning(el));

    let updHolders = Array.from(textEl.querySelectorAll('[data-zt-upd="1"]')).filter((el) => !inReasoning(el));

    const blocks = contentBlocks(raw, opts);

    const upd = parseUpdate(raw);

    const isAiMes = isAiFloorMes(mesEl, raw);

    const allowAutoMount = makeHolders || isAiMes;

    // 编辑、重抽或流式更新可能沿用同一块 DOM，及时撤下上一版本多出来的内容。

    for (const holder of holders.slice(blocks.length)) {

      if (holder.hasAttribute('data-zt-auto')) holder.remove();

      else if (holder.firstChild) clear(holder);

    }

    holders = holders.slice(0,blocks.length);

    if (!upd) {

      for (const holder of updHolders) {

        if (holder.hasAttribute('data-zt-auto')) holder.remove();

        else if (holder.firstChild) clear(holder);

      }

      updHolders = [];

    }

    if (allowAutoMount && !blocks.length && !upd && /<(?:核心审查|think|thinking|thought|reasoning|Interleaving)(?:\s|>)/i.test(raw)) {

      clearFallbackRawSiblings(textEl);

      return false;

    }

    if (allowAutoMount && (blocks.length > holders.length || (upd && !updHolders.length))) {

      clearFallbackRawSiblings(textEl);

      const tailAnchor = Array.from(textEl.children || []).find((el) => el.matches?.('.TH-render,pre,.zt-micro-root')) || null;

      let anchor = updHolders[0];

      while (anchor && anchor.parentNode !== textEl) anchor = anchor.parentNode;

      if (!anchor) anchor = tailAnchor;

      while (holders.length < blocks.length) {

        const block = blocks[holders.length];

        const holder = h('div', { 'data-zt-content':'1', 'data-zt-auto':'1', ...(block.fallback ? {'data-zt-fallback':'1'} : {}) });

        if (anchor) textEl.insertBefore(holder,anchor); else textEl.appendChild(holder);

        holders.push(holder);

      }

      if (upd && !updHolders.length) {

        const holder = h('div', { 'data-zt-upd':'1', 'data-zt-auto':'1' });

        if (tailAnchor) textEl.insertBefore(holder, tailAnchor); else textEl.appendChild(holder);

        updHolders.push(holder);

      }

    } else if (isAiMes && (holders.length || updHolders.length) && hasDirtyRawSiblings(textEl)) {

      clearFallbackRawSiblings(textEl);

    }

    if (!holders.length && !updHolders.length) return false;

    const ctx = makeCtx(mesEl, stat);

    for (let i = 1; i <= holders.length; i++) {

      const holder = holders[holders.length - i], block = blocks[blocks.length - i];

      if (block) fillContent(holder, block, ctx);

    }

    if (updHolders.length && upd) fillUpdate(updHolders[updHolders.length - 1], upd, ctx);

    if (opts && typeof opts.isLatestAi === 'boolean') syncMicroBar(mesEl, ctx, opts.isLatestAi);

    else if (makeHolders && isAiFloorMes(mesEl, raw)) syncMicroBar(mesEl, ctx, true);

    return true;

  }



  function findLatestAiMes() {

    const chatEl = D.querySelector('#chat');

    if (!chatEl) return null;

    const list = Array.from(chatEl.querySelectorAll('.mes'));

    for (let i = list.length - 1; i >= 0; i--) {

      const m = list[i];

      const idx = mesIndexOf(m);

      const msg = idx >= 0 ? hostChat()[idx] : null;

      const raw = msg && typeof msg.mes === 'string' ? msg.mes : '';

      if (isAiFloorMes(m, raw) && (m.querySelector('[data-zt-content="1"],[data-zt-upd="1"]') || (raw && contentBlocks(raw).length))) return m;

    }

    return null;

  }



  function renderMes(mesEl, opts) {

    if (!mesEl || dead) return false;

    const idx = mesIndexOf(mesEl);

    const msg = idx >= 0 ? hostChat()[idx] : null;

    if (!msg || typeof msg.mes !== 'string') return false;

    if (msg.is_user || msg.is_system) return false;

    try {

      const latest = findLatestAiMes();

      const mergedOpts = Object.assign({ isLatestAi: latest === mesEl }, opts);

      return renderInto(mesEl, msg.mes, statOfChatMsg(msg) || latestStat(), false, mergedOpts);

    } catch (e) { warn(e); return false; }

  }

  function renderFloor(mesEl, rawText, statData) {

    if (!mesEl) return false;

    if (rawText == null) return renderMes(mesEl);

    try { return renderInto(mesEl, S(rawText), isObj(statData) ? statData : latestStat(), true, null); } catch (e) { warn(e); return false; }

  }

  function renderAll() {

    if (dead || agentMode()) return 0;

    const chatEl = D.querySelector('#chat');

    if (!chatEl) return 0;

    const list = Array.from(chatEl.querySelectorAll('.mes'));

    const latest = findLatestAiMes();

    let n = 0;

    for (const mes of list) {

      if (mes !== latest) {

        const stale = mes.querySelector('.zt-micro-root');

        if (stale && stale.parentNode) stale.parentNode.removeChild(stale);

      }

      if (renderMes(mes, { isLatestAi: mes === latest })) n++;

    }

    return n;

  }

  let allTimer = 0;

  function scheduleAll() {

    if (allTimer) return;

    allTimer = later(() => { allTimer = 0; statCache.at = 0; renderAll(); }, 60);

  }

  function repaintAll() {

    for (const root of Array.from(D.querySelectorAll('.zt-fl'))) paintRoot(root, hostTone(root.parentElement));

  }



  // ─────────────────────────── 7. 发送前历史裁剪（只动发送副本） ───────────────────────────

  const UPD_STRIP = UPD_STRIP_RE;

  const CORE_STRIP = AUDIT_STRIP_RE;

  function trimPromptCopy(data) {

    try {

      if (W.__ZT_FLOOR_NO_TRIM__) return;

      const list = data && Array.isArray(data.chat) ? data.chat : null;

      if (!list) return;

      let floors = 0;

      for (let i = list.length - 1; i >= 0; i--) {

        const m = list[i];

        if (!m || m.role !== 'assistant') continue;

        const parts = typeof m.content === 'string' ? null : (Array.isArray(m.content) ? m.content.filter((p) => p && typeof p.text === 'string') : []);

        const text = parts ? parts.map((p) => p.text).join('\n') : m.content;

        if (!/<(?:content|UpdateVariable|核心审查)(?:\s|>)/i.test(text)) continue;

        floors++;

        if (floors <= 3) continue; // 最近 3 个 AI 楼层原样保留

        const strip = (t) => t.replace(UPD_STRIP, '').replace(CORE_STRIP, '').replace(/\n{3,}/g, '\n\n');

        if (parts) parts.forEach((p) => { p.text = strip(p.text); }); else m.content = strip(m.content);

      }

    } catch (e) { warn(e); }

  }



  // ─────────────────────────── 8. 监听：渲染、流式、编辑、换页、换肤、头像/原画就绪 ───────────────────────────

  const FALLBACK_EVENTS = {

    CHARACTER_MESSAGE_RENDERED: 'character_message_rendered', USER_MESSAGE_RENDERED: 'user_message_rendered',

    MESSAGE_UPDATED: 'message_updated', MESSAGE_EDITED: 'message_edited', MESSAGE_SWIPED: 'message_swiped', MESSAGE_DELETED: 'message_deleted',

    CHAT_CHANGED: 'chat_id_changed', MORE_MESSAGES_LOADED: 'more_messages_loaded', STREAM_TOKEN_RECEIVED: 'stream_token_received',

    GENERATION_ENDED: 'generation_ended', CHAT_COMPLETION_PROMPT_READY: 'chat_completion_prompt_ready',

    VARIABLE_UPDATE_ENDED: 'mag_variable_update_ended',

  };

  function hostOn(keys, fn) {

    const ctx = hostCtx();

    const types = Object.assign({}, FALLBACK_EVENTS,

      (typeof tavern_events !== 'undefined' && isObj(tavern_events)) ? tavern_events : null,

      ctx && isObj(ctx.eventTypes) ? ctx.eventTypes : null);

    for (const key of keys) {

      const ev = types[key];

      if (!ev) continue;

      try {

        if (ctx && ctx.eventSource && typeof ctx.eventSource.on === 'function') {

          ctx.eventSource.on(ev, fn);

          disposers.push(() => { try { ctx.eventSource.removeListener(ev, fn); } catch (_) {} });

        } else if (typeof eventOn === 'function') {

          eventOn(ev, fn);

          disposers.push(() => { try { if (typeof eventRemoveListener === 'function') eventRemoveListener(ev, fn); } catch (_) {} });

        }

      } catch (e) { warn(e); }

    }

  }

  function isHostGenerating() {

    try {

      return !!(D.body && ((D.body.classList && D.body.classList.contains('generating')) || (D.body.dataset && D.body.dataset.generating === 'true')));

    } catch (_) { return false; }

  }

  function isRawUnclosedStream(raw) {

    const t = S(raw);

    if (!t) return false;

    if (/<content(?:\s[^<>]*)?>/i.test(t) && !/<\/content\s*>/i.test(t) && !/<UpdateVariable\b/i.test(t)) return true;

    if (/<UpdateVariable(?:\s[^<>]*)?>/i.test(t) && !/<\/UpdateVariable\s*>/i.test(t)) return true;

    if (/<核心审查(?:\s[^<>]*)?>/i.test(t) && !/<\/核心审查\s*>/i.test(t)) return true;

    return false;

  }

  const mutDirty = new Set();

  let mutRaf = 0;

  let mutUsingRaf = false;

  function flushMutations() {

    mutRaf = 0;

    mutUsingRaf = false;

    if (dead || !mutDirty.size) { mutDirty.clear(); return; }

    const batch = Array.from(mutDirty);

    mutDirty.clear();

    const latest = findLatestAiMes();

    const hostGen = isHostGenerating();

    for (const mes of batch) {

      if (mes.isConnected === false) continue;

      const idx = mesIndexOf(mes);

      const msg = idx >= 0 ? hostChat()[idx] : null;

      const raw = msg && typeof msg.mes === 'string' ? msg.mes : '';

      const isLatest = mes === latest;

      const isGenerating = isLatest && (hostGen || isRawUnclosedStream(raw));

      renderMes(mes, { isLatestAi: isLatest, streaming: isGenerating });

    }

  }

  function onMutations(records) {

    if (dead) return;

    for (const rec of records) {

      let t = rec.target;

      if (t && t.nodeType !== 1) t = t.parentElement;

      if (!t || !t.closest) continue;

      if (t.hasAttribute('data-zt-content') || t.hasAttribute('data-zt-upd') || t.closest('.zt-fl')) continue;

      const mes = t.closest('.mes');

      if (mes) { mutDirty.add(mes); continue; }

      for (const node of Array.from(rec.addedNodes || [])) {

        if (!node || node.nodeType !== 1) continue;

        if (node.classList && node.classList.contains('mes')) mutDirty.add(node);

        else if (node.querySelectorAll) for (const m of Array.from(node.querySelectorAll('.mes'))) mutDirty.add(m);

      }

    }

    if (mutDirty.size && !mutRaf) {

      if (typeof W.requestAnimationFrame === 'function') {

        mutUsingRaf = true;

        mutRaf = W.requestAnimationFrame(flushMutations);

      } else {

        mutUsingRaf = false;

        mutRaf = later(flushMutations, 16);

      }

    }

  }

  function watchChat() {

    const chatEl = D.querySelector('#chat');

    if (!chatEl || !W.MutationObserver) return false;

    if (observer) { try { observer.disconnect(); } catch (_) {} }

    observer = new W.MutationObserver(onMutations);

    observer.observe(chatEl, { childList: true, subtree: true });

    return true;

  }

  function boot() {

    styleEl = D.getElementById('zt-floor-style');

    if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);

    styleEl = h('style', { id: 'zt-floor-style' });

    styleEl.textContent = buildCss();

    (D.head || D.documentElement).appendChild(styleEl);

    readTheme(null);

    listen(W, 'zt-theme-changed', (e) => { readTheme(e && e.detail); repaintAll(); });

    function onAvatarsChanged() { avatarEpoch++; scheduleAll(); }

    listen(W, 'zt-avatars-ready', onAvatarsChanged);

    listen(W, 'zt-avatars-changed', onAvatarsChanged);

    listen(W, 'zt-art-ready', () => { artEpoch++; hydratePendingArt(); scheduleAll(); });

    hostOn(['CHARACTER_MESSAGE_RENDERED', 'USER_MESSAGE_RENDERED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED', 'MESSAGE_DELETED', 'CHAT_CHANGED', 'MORE_MESSAGES_LOADED', 'GENERATION_ENDED', 'VARIABLE_UPDATE_ENDED'], () => scheduleAll());

    let streamAt = 0;

    hostOn(['STREAM_TOKEN_RECEIVED'], () => {

      const now = Date.now();

      if (now - streamAt < 90) return;

      streamAt = now;

      const chatEl = D.querySelector('#chat');

      const list = chatEl ? chatEl.querySelectorAll('.mes') : [];

      if (list.length) renderMes(list[list.length - 1], { streaming: true, isLatestAi: true });

    });

    hostOn(['CHAT_COMPLETION_PROMPT_READY'], trimPromptCopy);

    let tries = 0;

    const attach = () => {

      if (dead) return;

      if (watchChat()) { renderAll(); return; }

      if (++tries < 120) later(attach, 500);

    };

    attach();

  }

  function destroy() {

    dead = true;

    if (observer) { try { observer.disconnect(); } catch (_) {} observer = null; }

    if (mutRaf && mutUsingRaf && typeof W.cancelAnimationFrame === 'function') {

      try { W.cancelAnimationFrame(mutRaf); } catch (_) {}

    }

    mutRaf = 0;

    mutUsingRaf = false;

    mutDirty.clear();

    for (const fn of disposers.splice(0)) { try { fn(); } catch (_) {} }

    for (const id of Array.from(timers)) W.clearTimeout(id);

    timers.clear();

    allTimer = 0;

    try {

      for (const root of Array.from(D.querySelectorAll('.zt-fl'))) {

        const holder = root.parentNode;

        if (!holder) continue;

        holder.removeChild(root);

        if (holder.removeAttribute) holder.removeAttribute('data-zt-sig');

      }

    } catch (_) {}

    if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);

    styleEl = null;

    try { if (W.ZTFloor === api) delete W.ZTFloor; } catch (_) {}

  }



  const api = {

    renderFloor, renderAll, destroy,

    _parse: (raw, opts) => ({ blocks: contentBlocks(raw, opts).map((b) => ({ closed: b.closed, fallback: !!b.fallback, tokens: tokenize(b.text, !b.closed) })), update: parseUpdate(raw) }),

    _trimPromptCopy: trimPromptCopy,

  };

  W.ZTFloor = api;

  SELF.addEventListener('pagehide', destroy, { once: true });

  boot();

})();

