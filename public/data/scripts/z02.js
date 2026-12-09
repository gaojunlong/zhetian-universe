const ERA_CN_NAMES={E0:'帝落纪元',E1:'仙古纪元',E2:'乱古纪元',E3:'神话纪元',E4:'太古纪元',E5:'荒古纪元',E6:'遮天纪元',E7:'断层纪元',E8:'圣墟纪元'};
const GAZE_CN_LEVELS=['零重','一重','二重','三重','四重'];
const CORE_REALM_HINTS=[
[/极尽升华|祭道|超脱/,19],[/路尽|(?<!准)仙帝/,18],[/准仙帝|道祖/,17],[/仙王|不朽之王/,16],
[/红尘仙|真仙|不朽者/,15],[/大帝|古皇|圣皇|人皇|天帝|天尊|至尊|大宇|究极/,14],[/另类成道|大成圣体|大成霸体/,13],
[/准帝|准皇|遁一|混元/,12],[/大圣|斩我/,11],[/圣人王|虚道|教主|神王|准天尊/,10],
[/远古圣人|圣人|天神|映照|神级/,9],[/半圣/,8],[/斩道|仙台三|仙三|真一|真神|圣祭|圣者/,7],
[/圣主|大能|仙台二|仙二|神火|神灵|亚圣/,6],[/半步大能|仙台一|仙一|尊者|金身/,5],
[/化龙|列阵|塑形|餐霞/,4],[/四极|铭纹|观想/,3],[/道宫|化灵|逍遥/,2],[/苦海|轮海|命泉|神桥|彼岸|搬血|洞天|觉醒|枷锁/,1]
];
function approxHeroTier(s){
const txt=String(s?.主角?.修行?.常态战力档||'')+' '+String(s?.主角?.修行?.当前境界||'');
if(!txt.trim()||/凡俗未入道|^凡人$/.test(txt.trim()))return 0;
for(const[re,t]of CORE_REALM_HINTS)if(re.test(txt))return t;
return 0;
}
function uniqTail(arr,limit=24){
const out=[],seen=new Set();
for(const raw of arr){
const t=typeof raw==='string'||typeof raw==='number'?String(raw).trim():'';
if(!t||seen.has(t))continue;
seen.add(t);
out.push(t);
}
return out.slice(-limit);
}
function clampPct(n){
const v=Number(n);
return Number.isFinite(v)?Math.min(100,Math.max(0,Math.round(v))):0;
}
function maxInt(a,b){
return Math.max(Math.trunc(numVal(a,0)),Math.trunc(numVal(b,0)));
}
function settledEntries(s){
return Object.values(s?.时空?.最近章节结算||{}).filter(f=>f&&f.状态&&f.状态!=='进行中');
}
function rosterEntries(s){
return Object.values(s?.人物?.永久名册||{}).filter(r=>r&&typeof r==='object');
}
function rewriteTexts(s){
const yg=s?.因果||{};
const rw=Object.entries(yg.已改写定数||{}).map(([k,v])=>k+' '+String(v?.实际改写||''));
const laws=Array.isArray(yg.万古定数铁律)?yg.万古定数铁律.map(String):[];
return[...rw,...laws];
}
export const cores=[
['红尘争渡',{争渡锋芒:0,道心圆满度:0},(v,s)=>{
const tier=approxHeroTier(s);
const rivals=Array.isArray(s?.人物?.交锋名册)?s.人物.交锋名册.length:0;
const settled=settledEntries(s).length;
const traits=Object.values(s?.主角?.气运?.词条||{});
const resolved=traits.filter(t=>t&&['已化解','已蜕变升阶'].includes(t.状态)).length;
const steles=maxInt(s?.因果?.改命碑数,Object.keys(s?.因果?.已改写定数||{}).length+(s?.因果?.万古定数铁律?.length||0));
return{
...v,
争渡锋芒:maxInt(v.争渡锋芒,tier*6+rivals*5+settled*2),
道心圆满度:maxInt(v.道心圆满度,clampPct((tier>0?10:0)+tier*4+resolved*12+steles*5)),
};
}],
['诸天万道',{自创母经卷数:0,万道共鸣率:0},(v,s)=>{
const sc=Array.isArray(s?.主角?.主修经文)?s.主角.主修经文:[];
const arts=Array.isArray(s?.主角?.掌握秘术与宝术)?s.主角.掌握秘术与宝术:[];
const sysCount=Object.keys(s?.主角?.修行?.各体系境界记录||{}).length;
const selfCreated=sc.filter(x=>/自创|母经|己道|天帝经|总纲/.test(String(x))).length;
const deduced=s?.金手指?.['周天星斗推演盘']?.在研母经?1:0;
const derivedVols=selfCreated+deduced+Math.floor((sc.length+arts.length)/4);
return{
...v,
自创母经卷数:maxInt(v.自创母经卷数,derivedVols),
万道共鸣率:maxInt(v.万道共鸣率,clampPct(sc.length*12+arts.length*7+sysCount*12+(s?.主角?.修行?.场域或源术品阶?10:0))),
};
}],
['黑暗动乱',{苍生薪火值:0,禁区威慑度:0},(v,s)=>{
const rTexts=rewriteTexts(s);
const rescues=rTexts.filter(t=>/救|护|保住|生还|免死|平定|阻击|庇护/.test(t)).length;
const marks=Array.isArray(s?.因果?.禁忌注视?.善意护道印记)?s.因果.禁忌注视.善意护道印记.length:0;
const prestige=numVal(s?.势力与大世?.玩家道统?.气运威名值,0);
const quellActs=settledEntries(s).filter(f=>/动乱|禁区|帝关|黑祸|诡异|护佑|血战|平定/.test(String(f.标题||'')+' '+String(f.结算摘要||''))).length;
const zoneStrikes=rTexts.filter(t=>/禁区|至尊|古皇|不死山|太初|仙陵|神墟|轮回海|葬天岛|异域|魂河|诡异|斩/.test(t)).length;
const tier=approxHeroTier(s);
return{
...v,
苍生薪火值:maxInt(v.苍生薪火值,rescues*15+marks*15+Math.floor(prestige*0.5)+quellActs*10),
禁区威慑度:maxInt(v.禁区威慑度,clampPct(zoneStrikes*18+quellActs*10+Math.max(0,tier-8)*10)),
};
}],
['逆活证道',{当前蜕变世数:1,生机枯荣态:''},(v,s)=>{
const nirvana=numVal(s?.金手指?.['斩尸涅槃蜕变炉']?.蜕变世数,0);
const crossCount=(Array.isArray(s?.因果?.跨纪元遗泽)?s.因果.跨纪元遗泽:[]).filter(x=>/自封仙源|逆活|蜕变|红尘/.test(String(x))).length;
return{
...v,
当前蜕变世数:Math.max(1,maxInt(v.当前蜕变世数,1+nirvana+crossCount)),
生机枯荣态:s.主角.气血枯荣态,
};
}],
['凡尘微光',{红尘羁绊缕:[],遗憾消解度:0},(v,s)=>{
const roster=rosterEntries(s);
const bonds=roster
.filter(r=>r.标准真名&&(numVal(r.好感度,0)>=45||r.羁绊档位))
.map(r=>r.标准真名+'·'+(r.羁绊档位||r.好感阶段||'挚友'));
const aliveFriends=roster.filter(r=>!['已陨落','形神俱灭'].includes(r.存亡状态)&&numVal(r.好感度,0)>=15).length;
const rescues=rewriteTexts(s).filter(t=>/救|脱困|免死|生还|保住|获救|化解/.test(t)).length;
return{
...v,
红尘羁绊缕:uniqTail([...(Array.isArray(v.红尘羁绊缕)?v.红尘羁绊缕:[]),...bonds],24),
遗憾消解度:maxInt(v.遗憾消解度,clampPct(rescues*20+aliveFriends*8)),
};
}],
['万古孤旅',{跨世沧桑印:[],故人遗愿表:[]},(v,s)=>{
const legacy=Array.isArray(s?.因果?.跨纪元遗泽)?s.因果.跨纪元遗泽:[];
const annals=Array.isArray(s?.势力与大世?.玩家道统?.历代编年摘要)?s.势力与大世.玩家道统.历代编年摘要:[];
const fallen=rosterEntries(s)
.filter(r=>r.标准真名&&['已陨落','形神俱灭'].includes(r.存亡状态)&&(numVal(r.好感度,0)>=15||r.关键宿命改写摘要))
.map(r=>r.标准真名+'（'+(cutStr(r.关键宿命改写摘要,28)||'故人已逝·薪火留痕')+'）');
return{
...v,
跨世沧桑印:uniqTail([...(Array.isArray(v.跨世沧桑印)?v.跨世沧桑印:[]),...legacy,...annals],24),
故人遗愿表:uniqTail([...(Array.isArray(v.故人遗愿表)?v.故人遗愿表:[]),...fallen],24),
};
}],
['道统传薪',{道统品阶:'',气运昌隆度:0},(v,s)=>({
...v,
道统品阶:s.势力与大世.玩家道统.兴衰档位,
气运昌隆度:maxInt(v.气运昌隆度,s.势力与大世.玩家道统.气运威名值),
})],
['岁月棋局',{天机遮蔽率:0,暗棋落子数:0},(v,s)=>{
const steles=maxInt(s?.因果?.改命碑数,Object.keys(s?.因果?.已改写定数||{}).length+(s?.因果?.万古定数铁律?.length||0));
const secretWaves=(Array.isArray(s?.因果?.酝酿余波)?s.因果.酝酿余波:[]).filter(w=>w?.visibility==='secret').length;
const crossRec=s?.金手指?.跨世传音与分身记录||{};
const anchors=Object.keys(crossRec.遗泽锚点||{}).length+Object.keys(crossRec.化身记录||{}).length;
return{
...v,
天机遮蔽率:s.因果.禁忌注视.最高遮蔽等级*25,
暗棋落子数:maxInt(v.暗棋落子数,steles+secretWaves+anchors),
};
}],
['源天寻龙',{源术品阶:'',切涨奇珍数:0},(v,s)=>{
const stoneCuts=maxInt(s?.因果?.切涨源石数,0);
const gfFinds=numVal(s?.金手指?.['源天寻龙鉴']?.勘脉次数,0);
const chapCuts=settledEntries(s).filter(f=>/切涨|切出|赌石|石坊|奇石|源眼/.test(String(f.标题||'')+' '+String(f.结算摘要||''))).length;
return{
...v,
源术品阶:s.主角.修行.场域或源术品阶,
切涨奇珍数:maxInt(v.切涨奇珍数,Math.max(stoneCuts,gfFinds+chapCuts)),
};
}],
['红尘逍遥',{红尘阅历度:0,佳酿奇闻录:[]},(v,s)=>{
const visited=Array.isArray(s?.时空?.已踏足地点)?s.时空.已踏足地点:[];
const footCount=Math.max(visited.length,numVal(s?.时空?.星图踏足数,0));
const metCount=rosterEntries(s).filter(r=>numVal(r.好感度,0)>=15).length;
const rumors=(Array.isArray(s?.势力与大世?.近期星空与平台传闻)?s.势力与大世.近期星空与平台传闻:[]).slice(-6).map(x=>cutStr(x,42));
const spots=visited.slice(-6).map(p=>'踏足·'+cutStr(p,24));
return{
...v,
红尘阅历度:maxInt(v.红尘阅历度,clampPct(footCount*8+numVal(s?.时空?.累计幕次,0)*3+metCount*5)),
佳酿奇闻录:uniqTail([...(Array.isArray(v.佳酿奇闻录)?v.佳酿奇闻录:[]),...spots,...rumors],20),
};
}],
['禁区弈天',{禁区暗契数:0,破局筹码值:0},(v,s)=>{
const rels=Object.keys(s?.势力与大世?.势力关系||{}).filter(k=>/禁区|古矿|不死山|荒古|仙陵|神墟|轮回海|葬天岛|地府|魂河|古地府|葬坑|浮土|异域|仙殿/.test(k)).length;
const gazes=Object.keys(s?.因果?.禁忌注视?.感应记录||{}).length;
const uniqueOwned=Object.values(s?.因果?.唯一机缘归属||{}).filter(o=>o?.状态==='主角持有').length;
const highTraits=Object.values(s?.主角?.气运?.词条||{}).filter(t=>t&&['金','彩'].includes(t.品阶)&&t.状态==='生效中').length;
return{
...v,
禁区暗契数:maxInt(v.禁区暗契数,rels+gazes),
破局筹码值:maxInt(v.破局筹码值,clampPct(numVal(s?.因果?.禁忌注视?.最高遮蔽等级,0)*15+uniqueOwned*15+highTraits*8)),
};
}],
['诸王并起',{交锋天骄数:0,战功威望值:0},(v,s)=>{
const rivals=Array.isArray(s?.人物?.交锋名册)?s.人物.交锋名册.length:0;
const wins=settledEntries(s).filter(f=>/斩|败|胜|镇压|击退|横扫|夺魁|破关/.test(String(f.结算摘要||''))).length;
const uniqueOwned=Object.values(s?.因果?.唯一机缘归属||{}).filter(o=>o?.状态==='主角持有').length;
return{
...v,
交锋天骄数:maxInt(v.交锋天骄数,rivals),
战功威望值:maxInt(v.战功威望值,rivals*10+wins*12+uniqueOwned*10),
};
}]
].map(([name,defaults,derive])=>({name,defaults,derive}));
function draw(action,state,count,salt=''){
let seed=2166136261;
for(const c of[state.主角.roleId,state.时空.当前章号,action.id,salt].join('/'))seed=Math.imul(seed^c.codePointAt(0),16777619);
return(seed>>>0)%count;
}
function earnedDraws(s){
const completedActs=Math.max(0,s.时空.累计幕次-1);
const rewrites=Object.keys(s.因果.已改写定数).length+s.因果.万古定数铁律.filter(line=>line.includes('：')).length;
return completedActs+rewrites;
}
function earnedPoints(s){
const deeds=Object.values(s.时空.最近章节结算).filter(f=>f.状态!=='进行中'&&/斩敌|斩杀|切涨|化解凶劫/.test(f.结算摘要));
return deeds.length+Object.values(s.主角.气运.词条).filter(t=>['厄','绝'].includes(t.品阶)&&t.状态==='已化解').length;
}
function cutStr(val,limit=160){
return typeof val==='string'||typeof val==='number'?Array.from(String(val).trim()).slice(0,limit).join(''):'';
}
function numVal(val,fallback=0){
const n=Number(val);
return Number.isFinite(n)?n:fallback;
}
export const FORBIDDEN_UNIQUE_ITEMS=[
'WM-ITEM-01','WM-ITEM-02','WM-ITEM-03','WM-ITEM-04','WM-ITEM-05','WM-ITEM-06','WM-ITEM-07','WM-ITEM-08','WM-ITEM-09',
'ZT-ITEM-01','ZT-ITEM-02','ZT-ITEM-03','ZT-ITEM-04','ZT-ITEM-05','ZT-ITEM-06','ZT-ITEM-07','ZT-ITEM-08','ZT-ITEM-09','ZT-ITEM-10','ZT-ITEM-11',
'SX-ITEM-01','SX-ITEM-02','SX-ITEM-03','SX-ITEM-04','SX-ITEM-05',
'原始真解·神引篇骨块','原始真解·超脱篇（万灵图）','原始真解','万灵图','小塔（荒塔四层残身）','小塔','荒塔',
'大罗剑胎','雷击烂木箱','烂木箱','北海鲲鹏原始符骨','无终仙钟','十界图','白龟驮仙长生药株',
'荧惑大雷音寺菩提子','菩提子','妖帝坟成仙鼎残片（绿铜块）','成仙鼎残片','绿铜块',
'青铜仙殿玄黄万物母气源根','玄黄万物母气源根','玄黄母气根','紫山《源天书》银书母本','源天书',
'荒古禁地九妙不死药圣果','九妙不死药圣果','圣城麒麟不死神药种子','麒麟不死神药种子',
'不死山悟道古茶树心茶棺','悟道古茶树心茶棺','茶棺','圣崖无始封神榜','封神榜',
'圣崖《行字秘》古玉书载体','行字秘古卷','吞天魔罐（含罐身与魔盖）','吞天魔罐','紫山无始钟','无始钟',
'青铜昆仑石罐（石盒）','青铜昆仑石罐','昆仑石罐','石罐','石盒','石罐紫金种子','紫金种子',
'石罐干瘪种子与第三颗种子','干瘪种子','第三颗种子','昆仑金刚琢（母金镯）','昆仑金刚琢','母金镯',
'《场域天书》残卷母本','场域天书'
];
export function isForbiddenUniqueItem(name){
const s=cutStr(name,80);
if(!s)return false;
return FORBIDDEN_UNIQUE_ITEMS.some(u=>s===u||s.includes(u)||(u.length>=3&&u.includes(s)));
}
const LOTTERY_POOLS={
凡道:{
normal:[['纯净源晶',3,'重宝'],['悟道茶叶',1,'重宝'],['炼器精铁',2,'重宝'],['护道玉符',1,'重宝'],['纯净源',120,'纯净源'],['百草涅槃液',1,'重宝']],
pity:[['异种源块',1,'重宝'],['古矿神血丸',2,'重宝'],['残缺古经心得',1,'重宝'],['纯净源',500,'纯净源']]
},
圣道:{
normal:[['纯净源',600,'纯净源'],['药王宝丹',1,'重宝'],['圣阶炼器神料',1,'重宝'],['悟道茶叶',3,'重宝'],['破境护道符',1,'重宝']],
pity:[['神痕铁母碎片',1,'重宝'],['半神药花瓣',1,'重宝'],['圣人王护身玉印',1,'重宝'],['纯净源',2000,'纯净源']]
},
极道:{
normal:[['纯净源',2500,'纯净源'],['大圣宝血玉瓶',1,'重宝'],['九转小还丹',1,'重宝'],['道纹淬兵砂',2,'重宝']],
pity:[['混沌石胚块',1,'重宝'],['仙金边角碎屑',1,'重宝'],['准帝级古经残页',1,'重宝'],['纯净源',8000,'纯净源']]
}
};
for(const tierPool of Object.values(LOTTERY_POOLS)){
tierPool.normal=tierPool.normal.filter(([item])=>!isForbiddenUniqueItem(item));
tierPool.pity=tierPool.pity.filter(([item])=>!isForbiddenUniqueItem(item));
}
export function eraAllowedReplies(state){
const era=cutStr(state?.时空?.当前纪元ID||'E6',8);
const ch=cutStr(state?.时空?.当前章号||'',16);
const realm=cutStr(state?.主角?.修行?.当前境界||'',40);
const chNum=Number((/^S-C(\d+)$/i.exec(ch)||[])[1]||0);
const isEndgame=era==='E8'&&chNum>=1630&&/(?:^|[^准])(?:仙帝|路尽|极尽升华)/.test(realm);
const base=[
'堤坝守望者：观骨纹须从最初的一笔看起。',
'石碑上一位采药人：夜路有雾，先记回山的路。',
'虚神界刻名客：极境不在人言，全凭一拳一印打出。'
];
const mid=[
'北域道人：探源先辨石皮，切莫只听声。',
'圣崖巡山客：古阵残纹须避死门，莫贪孤碑。',
'大寇绿洲散修：出门多备神源，少惹不朽帝族。'
];
const late=[
'阳间老天师：场域随山势转，先定龙脉再落子。',
'边荒传讯兵：百族战场风紧，护好真灵莫轻出头。'
];
const endgame=[
'高原尽头余音：路尽之外仍有大劫，莫轻信终章定数。'
];
const pool=[...base];
if(['E3','E4','E5','E6','E7','E8'].includes(era))pool.push(...mid);
if(['E7','E8'].includes(era))pool.push(...late);
if(isEndgame)pool.push(...endgame);
return isEndgame?pool:pool.filter(line=>!/高原|始祖|骨灰|病焚|祭道之上/.test(line));
}
export const gifts=[
{
id:'gf-06',lineage:'造化熔炼',controlType:'转盘竞拍',name:'天机轮盘抽奖',
defaults:{抽取次数:0,可抽取次数:0,可抽次数:0,保底计数:{凡道:0,圣道:0,极道:0},当前奖池档:'凡道',最近所得:'',操作流水:[]},
derive(v,s){
const balance=Math.max(0,Math.trunc(Math.max(earnedDraws(s)-v.抽取次数,v.可抽取次数,v.可抽次数)));
const tier=['凡道','圣道','极道'].includes(v.当前奖池档)?v.当前奖池档:'凡道';
return{...v,可抽取次数:balance,可抽次数:balance,当前奖池档:tier};
},
act(local,action,state){
const count=action?.连抽===5?5:1;
if(local.可抽取次数<count){
throw new Error(count===5?'五连抽需要五次可用抽取次数。':'完成一幕或改写一桩宿命后可再抽取。');
}
const poolKey=['凡道','圣道','极道'].includes(action?.档位)?action.档位:(['凡道','圣道','极道'].includes(local.当前奖池档)?local.当前奖池档:'凡道');
local.当前奖池档=poolKey;
const pool=LOTTERY_POOLS[poolKey];
const pity=local.保底计数&&typeof local.保底计数==='object'?local.保底计数:(local.保底计数={凡道:0,圣道:0,极道:0});
const results=[];
for(let i=0;i<count;i++){
pity[poolKey]=numVal(pity[poolKey],0)+1;
const isPity=pity[poolKey]>=10;
const list=isPity?pool.pity:pool.normal;
const[物品,数量,目标类型]=list[draw(action,state,list.length,String(i))];
if(isForbiddenUniqueItem(物品))throw new Error('奖池违规命中唯一重宝，已拦截。');
if(isPity)pity[poolKey]=0;
local.抽取次数++;local.可抽取次数--;local.可抽次数=local.可抽取次数;
results.push({物品,数量,目标类型});
}
local.最近所得=results.map(r=>r.物品).join('、');
if(count===1)return results[0];
return{待入账:results};
}
},
{
id:'gf-01',lineage:'天机推演',controlType:'推演三选一',name:'万古未来模拟器',
defaults:{推演次数:0,可推演次数:1,待选分支:[],最近推演:'',操作流水:[]},
act(local,action,state){
if(action?.选择!==undefined&&Array.isArray(local.待选分支)&&local.待选分支.length){
const idx=Math.max(0,Math.min(local.待选分支.length-1,Math.trunc(numVal(action.选择,0))));
const chosen=local.待选分支[idx];
const summary=typeof chosen==='object'?(chosen.摘要||chosen.路线||'固化推演'):String(chosen);
const cat=typeof chosen==='object'&&chosen.类别?chosen.类别:'修为';
local.待选分支=[];
local.最近推演=state.时空.当前章号+' 已择定【'+summary+'】。';
return{待兑现:[{类别:cat,目标名:summary,预期变动:'未来模拟分支三选一固化所得'}]};
}
if(state.主角.纯净源折算储备斤数<100)throw new Error('推演一幕需要一百斤纯净源。');
state.主角.纯净源折算储备斤数-=100;
const paths=[
{路线:'保守',类别:'消灾解厄',摘要:'退守山门避过此劫'},
{路线:'奇险',类别:'经文秘术',摘要:'拜访故人换得线索'},
{路线:'保守',类别:'修为',摘要:'闭关参法稳固道基'},
{路线:'激进',类别:'修为',摘要:'探查禁地先备退路'}
];
const first=draw(action,state,paths.length);
const branches=[0,1,2].map(i=>paths[(first+i)%paths.length]);
local.推演次数++;
local.待选分支=branches;
local.最近推演=state.时空.当前章号+' 三种可能：'+branches.map(b=>b.摘要).join('、')+'。';
return{物品:'推演心得残页',数量:1,目标类型:'重宝'};
}
},
{
id:'gf-02',lineage:'天机推演',controlType:'推演三选一',name:'源天寻龙鉴',
defaults:{勘脉次数:0,锁定矿脉:[],切涨加成档:0,最近勘脉:'',操作流水:[]},
act(local,action,state){
if(action?.消耗==='神力'&&state.主角.资源状态.神力或精气>=30)state.主角.资源状态.神力或精气-=30;
else if(state.主角.纯净源折算储备斤数>=50)state.主角.纯净源折算储备斤数-=50;
else if(state.主角.资源状态.神力或精气>=30)state.主角.资源状态.神力或精气-=30;
else throw new Error('催动源天寻龙鉴需要五十斤纯净源或三十点神力。');
const veins=['奇石暗藏异种神源','太初古矿支脉源眼','古墓生门龙气聚点','山川磁石隐匿灵脉'];
const first=draw(action,state,veins.length);
const leads=[0,1,2].map(i=>(state.时空.当前大地点||'此地')+'·'+veins[(first+i)%veins.length]);
local.勘脉次数++;
local.切涨加成档=Math.min(5,local.切涨加成档+1);
local.锁定矿脉=leads;
local.最近勘脉=leads.join('；');
const qty=80+local.切涨加成档*20;
return{
待入账:[{物品:'纯净源',数量:qty,目标类型:'纯净源'}],
待兑现:[{类别:'修为',目标名:'源天寻龙脉感第'+local.切涨加成档+'重',预期变动:'提升场域或源术品阶悟性'}]
};
}
},
{
id:'gf-03',lineage:'天机推演',controlType:'推演三选一',name:'天机因果账簿',
defaults:{测算次数:0,死劫预警表:[],风险评估:'',操作流水:[]},
act(local,action,state){
const target=cutStr(action?.目标||state.时空.当前章号,40)||state.时空.当前章号;
const gazeLv=Math.min(4,Math.max(0,Math.trunc(numVal(state.因果?.禁忌注视?.当前最高实际等级,0))));
const banes=Object.entries(state.主角.气运.词条||{}).filter(([,t])=>['厄','绝'].includes(t?.品阶)&&!['已化解','已蜕变升阶'].includes(t?.状态));
const intensity=state.命数?.大世劫难烈度||'原著铁血';
const risk='目标「'+target+'」｜禁忌注视：'+GAZE_CN_LEVELS[gazeLv]+'｜未解死劫 '+banes.length+' 项｜劫难烈度：'+intensity;
local.测算次数++;
local.风险评估=risk;
local.死劫预警表=[...local.死劫预警表,...banes.map(([k])=>target+':'+k)].slice(-10);
return{
待兑现:[{类别:'消灾解厄',目标名:target+'避劫筹码',预期变动:'量化改命收益与因果反噬预警'}],
跨世传音:'【天机因果账簿】'+risk
};
}
},
{
id:'gf-04',lineage:'天机推演',controlType:'槽位灌注合成',name:'周天星斗推演盘',
defaults:{推演点数:0,已耗点数:0,在研母经:'',阵眼拆解录:[],操作流水:[]},
derive(v,s){
const earned=earnedDraws(s)+earnedPoints(s);
const total=Math.max(v.推演点数+v.已耗点数,earned);
return{...v,推演点数:Math.max(0,total-v.已耗点数)};
},
act(local,action,state){
if(local.推演点数>=1){local.推演点数--;local.已耗点数++;}
else if(state.主角.纯净源折算储备斤数>=50)state.主角.纯净源折算储备斤数-=50;
else throw new Error('推演点数不足且纯净源不足五十斤。');
const target=cutStr(action?.残经||action?.阵眼||local.在研母经||'周天残经补全',48);
local.在研母经=target;
local.阵眼拆解录=[...local.阵眼拆解录,state.时空.当前章号+'：'+target].slice(-20);
return{待兑现:[{类别:'经文秘术',目标名:target,预期变动:'补全残经或拆解杀阵阵眼'}]};
}
},
{
id:'gf-05',lineage:'天机推演',controlType:'推演三选一',name:'大梦万古轮回镜',
defaults:{入梦次数:0,历练古史:[],现实骨龄消耗:0,待选感悟:[],操作流水:[]},
act(local,action,state){
const eraRaw=cutStr(action?.纪元||'E0',16)||'E0';
const eraLabel=ERA_CN_NAMES[eraRaw]||eraRaw;
const insights=[eraLabel+'原始骨文战法感悟',eraLabel+'古史残缺护道心法',eraLabel+'道心淬炼无垢境'];
local.入梦次数++;
local.现实骨龄消耗=0;
local.待选感悟=insights;
local.历练古史=[...local.历练古史,'['+state.时空.当前章号+'] 梦入'+eraLabel+'古史'].slice(-20);
const pick=insights[draw(action,state,insights.length)];
return{待兑现:[{类别:'经文秘术',目标名:pick,预期变动:'零现实骨龄消耗带回古史感悟'}]};
}
},
{
id:'gf-07',lineage:'造化熔炼',controlType:'槽位灌注合成',name:'大道造化熔炉',
defaults:{熔炼次数:0,鼎火品阶:'凡火',待炼原料:[],成品记录:[],操作流水:[]},
act(local,action,state){
const inputs=Array.isArray(action?.原料)?action.原料.map(x=>cutStr(x,40)).filter(Boolean):[];
if(inputs.length<2)throw new Error('大道造化熔炉至少需投入两份废料或残片。');
for(const key of inputs){
const row=state.主角.行囊重宝?.[key];
if(row&&row.数量>0){
if(row.数量===1)delete state.主角.行囊重宝[key];
else row.数量--;
}
}
local.熔炼次数++;
const fireStages=['凡火','紫火','圣焰','帝炎','仙火'];
local.鼎火品阶=fireStages[Math.min(fireStages.length-1,Math.floor(local.熔炼次数/3))];
const outputs=['太古宝液','提纯仙金器胚','母经残页','圣阶淬体神浆'].filter(x=>!isForbiddenUniqueItem(x));
const product=outputs[draw(action,state,outputs.length)];
local.成品记录=[...local.成品记录,product].slice(-20);
return{物品:product,数量:1,目标类型:'重宝'};
}
},
{
id:'gf-08',lineage:'造化熔炼',controlType:'槽位灌注合成',name:'昆仑仙珍百草园',
defaults:{药田槽数:3,灵泉加速倍率:1,在栽灵植:[],累计收获:0,上次结算年数:0,操作流水:[]},
derive(v,s){
const nowYears=numVal(s?.时空?.开局至今经过年数,0);
const delta=Math.max(0,nowYears-numVal(v.上次结算年数,0));
const rate=Math.max(1,numVal(v.灵泉加速倍率,1));
const plants=Array.isArray(v.在栽灵植)?v.在栽灵植.map(item=>{
if(!item||typeof item!=='object')return{名称:cutStr(item,40)||'灵药',成熟度:100};
const m=Math.min(100,numVal(item.成熟度,0)+delta*10*rate);
return{...item,成熟度:m};
}):[];
return{...v,在栽灵植:plants,上次结算年数:nowYears};
},
act(local,action,state){
const op=cutStr(action?.操作||'播种',16);
if(op==='播种'){
if(local.在栽灵植.length>=local.药田槽数)throw new Error('药田槽位已满，请先采收。');
const herb=cutStr(action?.灵植||'百年灵药',40)||'百年灵药';
local.在栽灵植=[...local.在栽灵植,{名称:herb,成熟度:0}];
return null;
}
if(op==='催熟'){
if(state.主角.纯净源折算储备斤数<50)throw new Error('灵泉催熟需要五十斤纯净源。');
state.主角.纯净源折算储备斤数-=50;
local.在栽灵植=local.在栽灵植.map(p=>({...p,成熟度:100}));
return null;
}
if(op==='采收'){
const mature=local.在栽灵植.filter(p=>numVal(p.成熟度,0)>=100);
if(!mature.length)throw new Error('尚无成熟灵药可采收。');
local.在栽灵植=local.在栽灵植.filter(p=>numVal(p.成熟度,0)<100);
local.累计收获+=mature.length;
return{待入账:mature.map(p=>({物品:cutStr(p.名称,32)+'丹果',数量:1,目标类型:'重宝'}))};
}
throw new Error('未知百草园操作：'+op);
}
},
{
id:'gf-09',lineage:'造化熔炼',controlType:'推演三选一',name:'万古名场面天道打卡',
defaults:{已打卡幕次:[],打卡奖励录:[],操作流水:[]},
act(local,action,state){
const curAct=cutStr(action?.幕ID||String(state.时空.当前幕||'').split(' ')[0]||state.时空.当前章号,24);
if(!curAct)throw new Error('缺少打卡幕次标识。');
if(local.已打卡幕次.includes(curAct))throw new Error('该幕名场面已打卡领奖。');
local.已打卡幕次=[...local.已打卡幕次,curAct].slice(-50);
local.打卡奖励录=[...local.打卡奖励录,curAct+'·道果铭刻'].slice(-30);
return{
待入账:[{物品:'纯净源',数量:200,目标类型:'纯净源'}],
待兑现:[{类别:'修为',目标名:curAct+'名场面道果铭刻',预期变动:'凝聚名场面专属道果悟性'}]
};
}
},
{
id:'gf-10',lineage:'造化熔炼',controlType:'转盘竞拍',name:'诸天奇珍暗拍行',
defaults:{刷新幕次:0,暗拍货架:[],寄售清单:[],累计成交:0,操作流水:[]},
derive(v,s){
const turn=numVal(s?.时空?.累计幕次,0);
if(v.刷新幕次===turn&&Array.isArray(v.暗拍货架)&&v.暗拍货架.length)return v;
const catalog=[
{物品:'古矿神源坯',数量:1,标价:200,目标类型:'重宝'},
{物品:'太古凶兽精血',数量:2,标价:150,目标类型:'重宝'},
{物品:'残缺帝阵图摹本',数量:1,标价:300,目标类型:'重宝'},
{物品:'上古悟道茶饼',数量:1,标价:180,目标类型:'重宝'}
].filter(x=>!isForbiddenUniqueItem(x.物品));
return{...v,刷新幕次:turn,暗拍货架:catalog};
},
act(local,action,state){
const op=cutStr(action?.操作||'竞拍',16);
if(op==='刷新'){
if(state.主角.纯净源折算储备斤数<30)throw new Error('刷新暗拍货架需要三十斤纯净源。');
state.主角.纯净源折算储备斤数-=30;
const pool=[
{物品:'星辰陨铁块',数量:1,标价:160,目标类型:'重宝'},
{物品:'圣药残枝',数量:1,标价:400,目标类型:'重宝'},
{物品:'荒古传道玉简',数量:1,标价:220,目标类型:'重宝'}
].filter(x=>!isForbiddenUniqueItem(x.物品));
local.暗拍货架=pool;
return null;
}
if(op==='竞拍'){
const idx=Math.max(0,Math.trunc(numVal(action?.拍品索引,0)));
const lot=local.暗拍货架[idx];
if(!lot)throw new Error('对应暗拍拍品不存在或已成交。');
const price=Math.max(10,numVal(lot.标价,100));
if(state.主角.纯净源折算储备斤数<price)throw new Error('纯净源储备不足，无法拍下「'+lot.物品+'」。');
state.主角.纯净源折算储备斤数-=price;
local.暗拍货架=local.暗拍货架.filter((_,i)=>i!==idx);
local.累计成交++;
return{物品:lot.物品,数量:numVal(lot.数量,1),目标类型:lot.目标类型||'重宝'};
}
if(op==='寄售'){
const key=cutStr(action?.物品,48);
if(!key)throw new Error('请指定寄售物品名称。');
const row=state.主角.行囊重宝?.[key];
if(row&&row.数量>0){
if(row.数量===1)delete state.主角.行囊重宝[key];
else row.数量--;
}
const revenue=Math.max(50,Math.trunc(numVal(action?.估价,120)));
local.寄售清单=[...local.寄售清单,key+'('+revenue+'斤)'].slice(-20);
local.累计成交++;
return{物品:'纯净源',数量:revenue,目标类型:'纯净源'};
}
throw new Error('未知暗拍行操作：'+op);
}
},
{
id:'gf-11',lineage:'破限篡改',controlType:'槽位灌注合成',name:'道果破限加点',
defaults:{可用道果点:0,已获道韵点:0,已用道韵点:0,单秘境极境:0,源术场域:0,秘术重数:0,血脉浓度:0,血脉返祖:0,九秘残篇:0,操作流水:[]},
derive(v,s){
v.已获道韵点=Math.max(v.已获道韵点,earnedPoints(s));
v.可用道果点=Math.max(0,v.已获道韵点-v.已用道韵点);
return v;
},
act(local,action,state){
const field=action?.方向;
const tracks=['单秘境极境','源术场域','秘术重数','血脉浓度','血脉返祖','九秘残篇'];
if(!tracks.includes(field))throw new Error('请选择有效的破限加点方向。');
if(local.可用道果点<1)throw new Error('道果点已用尽。');
local.可用道果点--;local.已用道韵点++;local[field]++;
if(field==='血脉返祖'||field==='血脉浓度'){
const lv=Math.max(local.血脉返祖,local.血脉浓度);
local.血脉返祖=lv;local.血脉浓度=lv;
state.主角.血脉.浓度与觉醒阶位='祖血共鸣第'+lv+'重';
return null;
}
if(field==='源术场域'){
state.主角.修行.各体系境界记录.源术场域='源术场域参悟第'+local.源术场域+'重';
return{待兑现:[{类别:'修为',目标名:'源术场域第'+local.源术场域+'重',预期变动:'提升场域或源术品阶'}]};
}
state.主角.修行.各体系境界记录[field]=field+'参悟第'+local[field]+'重';
return null;
}
},
{
id:'gf-12',lineage:'破限篡改',controlType:'槽位灌注合成',name:'天命词条掠夺与赐福',
defaults:{掠夺次数:0,赐福次数:0,暂存词条池:[],操作流水:[]},
act(local,action,state){
const op=cutStr(action?.操作||'掠夺',16);
if(op==='掠夺'||op==='剥离'){
const name=cutStr(action?.词条名||'宿敌战意词条',32);
const tier=['白','黄','紫','红','金','彩'].includes(action?.品阶)?action.品阶:'紫';
local.掠夺次数++;
local.暂存词条池=[...local.暂存词条池,{词条名:name,品阶:tier,效果摘要:cutStr(action?.效果||'自宿敌剥离所得气运',120)}].slice(-20);
return null;
}
if(op==='纳盘'){
const idx=Math.max(0,Math.trunc(numVal(action?.索引,0)));
const item=local.暂存词条池[idx];
if(!item)throw new Error('暂存词条池为空。');
local.暂存词条池=local.暂存词条池.filter((_,i)=>i!==idx);
return{待兑现:[{类别:'词条',目标名:item.词条名,预期变动:'将【'+item.品阶+'】词条纳入本命命盘'}]};
}
if(op==='赐福'){
const target=cutStr(action?.对象||'道侣门徒',32);
const traitName=cutStr(action?.词条名||local.暂存词条池[0]?.词条名||'护道吉运',32);
local.赐福次数++;
return{待兑现:[{类别:'道统',目标名:target,预期变动:'赐福词条「'+traitName+'」护道'}]};
}
throw new Error('未知词条操作：'+op);
}
},
{
id:'gf-13',lineage:'破限篡改',controlType:'推演三选一',name:'万道顿悟菩提台',
defaults:{悟道剩余幕:0,顿悟倍率:3,已偷师录:[],操作流水:[]},
act(local,action,state){
if(local.悟道剩余幕<1){
if(state.主角.纯净源折算储备斤数<80)throw new Error('开启万道顿悟菩提台需要八十斤纯净源。');
state.主角.纯净源折算储备斤数-=80;
local.悟道剩余幕=3;
}else{
local.悟道剩余幕--;
}
const move=cutStr(action?.观摩招式||'观战逆推古经宝术',40);
local.已偷师录=[...local.已偷师录,state.时空.当前章号+'：'+move].slice(-20);
return{待兑现:[{类别:'经文秘术',目标名:move,预期变动:'观战逆推偷师敌方宝术九秘'}]};
}
},
{
id:'gf-14',lineage:'破限篡改',controlType:'槽位灌注合成',name:'斩尸涅槃蜕变炉',
defaults:{蜕变世数:0,剥离恶疾录:[],道胎孕育度:0,操作流水:[]},
act(local,action,state){
if(state.主角.纯净源折算储备斤数<120)throw new Error('催动斩尸涅槃蜕变炉需要一百二十斤纯净源。');
state.主角.纯净源折算储备斤数-=120;
const curse=cutStr(action?.恶疾||state.主角.资源状态.道伤与负面状态?.[0]||'旧躯道伤暗患',40);
local.道胎孕育度+=35;
if(local.道胎孕育度>=100){local.蜕变世数++;local.道胎孕育度=0;}
local.剥离恶疾录=[...local.剥离恶疾录,curse].slice(-20);
return{待兑现:[{类别:'消灾解厄',目标名:curse,预期变动:'剥离折仙咒/道伤恶疾并孕育新世道胎'}]};
}
},
{
id:'gf-15',lineage:'破限篡改',controlType:'槽位灌注合成',name:'诸天法相共鸣碑',
defaults:{共鸣次数:0,已熔铸法则:[],复合法相名:'',操作流水:[]},
act(local,action){
const laws=Array.isArray(action?.原料法则)?action.原料法则.map(x=>cutStr(x,32)).filter(Boolean):[];
if(laws.length<2)throw new Error('熔铸复合法相至少需要两种异象或法则。');
const fused=cutStr(action?.法相名||(laws.slice(0,2).join('·')+'共鸣法相'),40);
local.共鸣次数++;
local.已熔铸法则=[...new Set([...local.已熔铸法则,...laws])].slice(-20);
local.复合法相名=fused;
return{待兑现:[{类别:'体质',目标名:fused,预期变动:'熔铸唯一复合法相拔高爆发档'}]};
}
},
{
id:'gf-16',lineage:'破限篡改',controlType:'推演三选一',name:'红尘百炼心魔劫台',
defaults:{挑战次数:0,已破帝印:[],当前试炼对象:'',操作流水:[]},
act(local,action,state){
const roster=['荒','叶凡','无始','狠人','虚空','太皇'];
const foe=cutStr(action?.对手||roster[draw(action,state,roster.length)],24);
local.挑战次数++;
local.当前试炼对象=foe;
const firstClear=!local.已破帝印.includes(foe);
if(firstClear)local.已破帝印=[...local.已破帝印,foe];
return{待兑现:[{类别:'修为',目标名:foe+'同境破极印',预期变动:firstClear?'首通少年大帝同境烙印破极境':'砥砺同境实战道心'}]};
}
},
{
id:'gf-17',lineage:'跨世布局',controlType:'传音敕封',name:'诸天岁月映照群',
defaults:{映照次数:0,活跃群友:[],群中留痕:[],悬赏任务:[],操作流水:[]},
act(local,action,state){
const text=typeof action?.留言==='string'?action.留言.trim().slice(0,200):'';
if(!text)throw new Error('映照群留言为空。');
const replies=eraAllowedReplies(state);
const reply=replies[draw(action,state,replies.length)];
const line='['+state.时空.当前章号+'] '+text;
local.映照次数++;
local.群中留痕.push(line,reply);
const speaker=reply.split(/[：:]/)[0];
if(speaker&&!local.活跃群友.includes(speaker))local.活跃群友=[...local.活跃群友,speaker].slice(-12);
return{跨世传音:[line,reply]};
}
},
{
id:'gf-18',lineage:'跨世布局',controlType:'传音敕封',name:'岁月道果化身',
defaults:{分身上限:1,活跃化身:[],陨落反哺录:[],操作流水:[]},
act(local,action,state){
const op=cutStr(action?.操作||'分化',16);
const name=cutStr(action?.名号||'无名道果化身',32);
if(op==='分化'){
if(local.活跃化身.length>=local.分身上限)throw new Error('当前活跃化身已达上限。');
const avatar={
名号:name,
马甲:cutStr(action?.马甲||name,32),
体系:cutStr(action?.体系||state.主角.修行.主修体系,40),
当前境界:cutStr(action?.境界||state.主角.修行.当前境界||'苦海',32),
所在地点:cutStr(action?.地点||state.时空.当前大地点||'域外',40),
状态:'活跃'
};
local.活跃化身=[...local.活跃化身,avatar];
return{化身记录:{[name]:avatar}};
}
if(op==='收回'||op==='断尾'){
const prevActive=local.活跃化身.find(a=>a?.名号===name);
const prevRec=state.金手指?.跨世传音与分身记录?.化身记录?.[name];
local.活跃化身=local.活跃化身.filter(a=>a?.名号!==name);
const status=op==='收回'?'已收回':'已陨落';
local.陨落反哺录=[...local.陨落反哺录,name+'（'+status+'反哺）'].slice(-20);
return{
化身记录:{
[name]:{
...(prevActive&&typeof prevActive==='object'?prevActive:{}),
...(prevRec&&typeof prevRec==='object'?prevRec:{}),
名号:name,
状态:status,
}
},
待兑现:[{类别:'修为',目标名:name+'化身反哺',预期变动:'次身独立历练反哺本尊（不伤本尊）'}]
};
}
throw new Error('未知化身操作：'+op);
}
},
{
id:'gf-19',lineage:'跨世布局',controlType:'传音敕封',name:'天庭封神敕令榜',
defaults:{敕封名额:3,封神录:[],气运加成:0,操作流水:[]},
act(local,action,state){
if(local.封神录.length>=local.敕封名额)throw new Error('天庭封神敕封名额已满。');
const target=cutStr(action?.对象,32);
const title=cutStr(action?.神职||'护法星君',32);
if(!target)throw new Error('请指定受封神职的道侣或追随者。');
local.封神录=[...local.封神录,{对象:target,神职:title}];
local.气运加成+=10;
return{
待兑现:[{类别:'道统',目标名:target+'·'+title,预期变动:'敕封天庭神职共享气运并可降神借力'}],
跨世传音:'['+state.时空.当前章号+'] 敕封「'+target+'」为天庭「'+title+'」。'
};
}
},
{
id:'gf-20',lineage:'跨世布局',controlType:'传音敕封',name:'护道残魂寄宿戒',
defaults:{残魂风格:'上古剑仙',残魂尊号:'',护道点数:100,挡劫已用:false,操作流水:[]},
act(local,action,state){
const op=cutStr(action?.操作||'指点',16);
if(op==='择魂'){
local.残魂风格=cutStr(action?.风格||local.残魂风格,24);
local.残魂尊号=cutStr(action?.尊号||'古戒剑灵',24);
return null;
}
if(op==='指点'){
if(local.护道点数<20)throw new Error('护道残魂灵性点数不足二十点。');
local.护道点数-=20;
const msg='【'+(local.残魂尊号||local.残魂风格)+'】['+state.时空.当前章号+'] '+cutStr(action?.问题||'遇险勿急，先守心神观破绽。',120);
return{跨世传音:msg};
}
if(op==='燃魂挡劫'){
if(local.挡劫已用)throw new Error('护道残魂已燃魂挡劫一次，灵性已散。');
local.挡劫已用=true;
local.护道点数=0;
const calamity=cutStr(action?.劫名||'绝境死劫',32);
return{待兑现:[{类别:'消灾解厄',目标名:calamity,预期变动:'残魂燃尽灵性代挡一次死劫'}]};
}
throw new Error('未知护道残魂操作：'+op);
}
},
{
id:'gf-21',lineage:'跨世布局',controlType:'传音敕封',name:'纪元信标锚点仪',
defaults:{信标列表:[],跨世倍率:1,操作流水:[]},
act(local,action,state){
const op=cutStr(action?.操作||'埋藏',16);
if(op==='埋藏'){
const content=cutStr(action?.埋藏内容||'护道密诏与源藏',120);
const amount=Math.max(0,Math.trunc(numVal(action?.源石投入,100)));
if(amount>state.主角.纯净源折算储备斤数)throw new Error('纯净源储备不足，无法投入信标锚点。');
state.主角.纯净源折算储备斤数-=amount;
const anchorId=state.时空.当前纪元ID+'-'+cutStr(action.id,32);
const entry={
埋藏纪元:state.时空.当前纪元ID,
埋藏章号:state.时空.当前章号,
内容摘要:content,
投入源石:amount,
倍率:Math.max(1,numVal(local.跨世倍率,1)),
状态:'埋藏中'
};
local.信标列表=[...local.信标列表,{id:anchorId,...entry}].slice(-20);
return{遗泽锚点:{[anchorId]:entry}};
}
if(op==='启封'){
const anchors=state.金手指?.跨世传音与分身记录?.遗泽锚点||{};
const hit=Object.entries(anchors).find(([,a])=>a?.状态==='可启封');
if(!hit)throw new Error('尚无跨纪元后可启封的遗泽锚点。');
const[k,anchor]=hit;
const payout=Math.max(100,Math.round(numVal(anchor.投入源石,100)*numVal(anchor.倍率,2)));
return{
遗泽锚点:{[k]:{...anchor,状态:'已继承'}},
待入账:[{物品:'纯净源',数量:payout,目标类型:'纯净源'}],
待兑现:[{类别:'经文秘术',目标名:anchor.内容摘要,预期变动:'跨纪元信标复利继承后手遗藏'}]
};
}
throw new Error('未知纪元信标操作：'+op);
}
},
{
id:'gf-22',lineage:'跨世布局',controlType:'传音敕封',name:'众生愿力香火鼎',
defaults:{愿力池:0,庇护疆域:[],信仰念身态:'未凝',操作流水:[]},
derive(v,s){
if(s?.势力与大世?.玩家道统?.已创立或执掌){
const bonus=Math.floor(Math.max(0,numVal(s.势力与大世.玩家道统.气运威名值,0))/2);
return{...v,愿力池:Math.max(v.愿力池,bonus)};
}
return v;
},
act(local,action,state){
const op=cutStr(action?.操作||'聚愿',16);
if(op==='聚愿'){
const land=cutStr(action?.疆域||state.时空.当前大地点||'护佑凡城',40);
if(land&&!local.庇护疆域.includes(land))local.庇护疆域=[...local.庇护疆域,land].slice(-20);
local.愿力池+=50;
return null;
}
if(op==='洗练业力'||op==='抵挡诡异'){
if(local.愿力池<50)throw new Error('愿力池不足五十点。');
local.愿力池-=50;
return{待兑现:[{类别:'消灾解厄',目标名:op,预期变动:'香火愿力洗练业力并抵挡诡异侵蚀'}]};
}
if(op==='凝练念身'){
if(local.愿力池<100)throw new Error('凝练信仰念身需要一百点愿力。');
local.愿力池-=100;
local.信仰念身态='已凝信仰念身';
return{化身记录:{信仰念身:{名号:'信仰念身',马甲:'众生香火身',体系:'愿力香火道',当前境界:state.主角.修行.当前境界||'苦海',所在地点:state.时空.当前大地点||'道统驻地',状态:'活跃'}}};
}
throw new Error('未知香火鼎操作：'+op);
}
},
{
id:'gf-custom',lineage:'自定义',controlType:'自定义动作',name:'无字天书·自定义金手指铸造台',
defaults:{已铸造:false,自定名称:'',消耗规则:'',核心机制:'',回报类型:'实物待入账',触发次数:0,近期记录:[],操作流水:[]},
act(local,action,state){
const op=cutStr(action?.操作||(local.已铸造?'发动':'铸造'),16);
if(op==='铸造'){
const customName=cutStr(action?.自定名称,40);
const cost=cutStr(action?.消耗规则||'消耗五十斤纯净源',80);
const mech=cutStr(action?.核心机制,160);
const rType=['实物待入账','能力待兑现','跨世传音分身'].includes(action?.回报类型)?action.回报类型:'实物待入账';
if(!customName||!mech)throw new Error('铸造无字天书须填写自定名称与核心机制。');
local.已铸造=true;
local.自定名称=customName;
local.消耗规则=cost;
local.核心机制=mech;
local.回报类型=rType;
return null;
}
if(op==='发动'){
if(!local.已铸造)throw new Error('请先铸造无字天书自定义金手指。');
local.触发次数++;
const summary='['+state.时空.当前章号+'] '+local.自定名称+'：'+cutStr(action?.说明||local.核心机制,80);
local.近期记录=[...local.近期记录,summary].slice(-20);
if(local.回报类型==='实物待入账'){
const item=cutStr(action?.产物名||(local.自定名称+'造化所得'),40);
return{待入账:[{物品:item,数量:Math.max(1,Math.trunc(numVal(action?.数量,1))),目标类型:action?.目标类型==='纯净源'?'纯净源':'重宝'}]};
}
if(local.回报类型==='能力待兑现'){
const target=cutStr(action?.目标名||(local.自定名称+'秘效'),48);
return{待兑现:[{类别:action?.类别||'修为',目标名:target,预期变动:local.核心机制}]};
}
return{跨世传音:summary};
}
throw new Error('未知自定义金手指操作：'+op);
}
}
];
export function mountPack(frame){
let W=frame;
try{if(frame.parent&&frame.parent!==frame&&frame.parent.document)W=frame.parent;}catch{}
if(W.document?.body?.dataset?.agentMode==='true')return;
W.__ZT_EXTENSION_PACK__?.destroy();
const entries=[...cores.map(def=>({kind:'core',def})),...gifts.map(def=>({kind:'gf',def}))];
const undos=[];
for(const entry of entries){
if(W.ZTExt)undos.push(W.ZTExt[entry.kind==='core'?'registerCore':'registerGf'](entry.def));
else(W.__ZT_EXT_QUEUE__??=[]).push(entry);
}
const pack={destroy(){
for(const undo of undos.splice(0))undo?.();
const queue=W.__ZT_EXT_QUEUE__||[];
for(const{def}of entries){
W.ZTExt?.unregister?.(def);
for(let i=queue.length-1;i>=0;i--)if(queue[i]?.def===def)queue.splice(i,1);
}
if(W.__ZT_EXTENSION_PACK__===pack)delete W.__ZT_EXTENSION_PACK__;
frame.removeEventListener('pagehide',pack.destroy);
}};
W.__ZT_EXTENSION_PACK__=pack;
frame.addEventListener('pagehide',pack.destroy,{once:true});
return pack;
}
if(typeof window!=='undefined')mountPack(window);