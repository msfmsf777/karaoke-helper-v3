// Traditional → simplified Chinese for common characters, so a name matches in either script (周杰倫 = 周杰伦).
// A short hand-written list of characters that often appear in song titles and artist names; not a full converter.
// Each pair is one traditional character followed by its simplified form.
const PAIRS =
    '愛爱戀恋憶忆夢梦風风雲云時时間间後后個个們们這这來来說说話话聽听見见歡欢樂乐聲声誰谁讓让與与為为無无從从處处還还過过對对開开關关門门問问聞闻長长東东車车馬马鳥鸟魚鱼龍龙貓猫國国華华傳传語语詞词線线紅红綠绿藍蓝黃黄灣湾臺台島岛葉叶陳陈張张劉刘楊杨趙赵吳吴孫孙鄭郑錢钱馮冯蔣蒋韓韩鄧邓蕭萧許许盧卢譚谭蘇苏範范傑杰倫伦偉伟強强劍剑鋒锋濤涛嬌娇麗丽靜静穎颖瑩莹鳳凤齊齐聖圣鄰邻遠远邊边遙遥運运達达進进選选讀读寫写記记憂忧傷伤淚泪癡痴戰战會会學学習习書书畫画筆笔燈灯燒烧熱热點点鐘钟錯错鏡镜銀银鐵铁鋼钢鎖锁閃闪頭头臉脸顏颜願愿類类題题顧顾須须頂顶項项順顺預预領领頻频飛飞餘余飯饭館馆體体髮发發发麼么嗎吗盡尽實实寶宝寧宁審审將将專专尋寻導导屬属歲岁帶带師师幣币廣广廳厅彈弹錄录復复徹彻惡恶態态慶庆憐怜懷怀戲戏擁拥擇择擊击擔担據据換换揮挥損损搖摇攝摄敗败數数斷断暫暂曉晓曆历歷历機机樹树標标橋桥檢检權权歸归殘残氣气漢汉湯汤溫温滿满漸渐潔洁濕湿灑洒災灾煙烟營营爺爷牆墙獨独獸兽獻献環环現现產产畢毕當当療疗盤盘眾众睜睁確确禮礼禪禅種种稱称穩稳窮穷競竞節节簡简籃篮糧粮紀纪約约級级純纯紙纸細细終终組组結结絕绝給给統统絲丝經经維维網网緊紧緣缘練练總总績绩織织繩绳續续罷罢羅罗聯联聰聪職职肅肃腦脑膽胆舊旧興兴舉举艱艰莊庄萬万蓋盖蔥葱薩萨藝艺藥药蘭兰號号蟲虫補补裝装裡里製制複复規规視视親亲覺觉觀观計计訂订認认討讨訓训訪访設设詩诗試试詳详誠诚誤误請请諾诺論论謝谢謎谜證证識识護护讚赞變变貝贝負负財财貨货質质貴贵買买賣卖費费賞赏賭赌賴赖贏赢趕赶躍跃軍军軟软輕轻載载輝辉輪轮轉转辦办農农連连週周遊游違违遲迟適适遺遗鄉乡醫医釋释針针鈴铃錦锦鍵键鎮镇閉闭閒闲閱阅闊阔陽阳陰阴陸陆隊队階阶際际隨随險险隱隐雖虽雙双雞鸡離离難难雜杂電电霧雾靈灵響响頁页飄飘飲饮養养駕驾騎骑驗验驚惊鬥斗鬧闹鮮鲜鳴鸣鶴鹤鷹鹰麥麦齒齿龜龟嘆叹團团園园圓圆圖图塊块塵尘壞坏壓压壯壮夠够奪夺奮奋媽妈婦妇嬰婴寬宽寵宠層层嶺岭巖岩幫帮幾几庫库廢废彎弯應应憑凭戶户撲扑擺摆擴扩敵敌晉晋條条棄弃楓枫樓楼樣样歐欧殺杀漁渔濟济爭争爾尔牽牵猶犹獲获瑪玛瓊琼異异疊叠盜盗碼码礙碍禍祸稅税籤签糾纠紛纷紋纹紐纽絡络綁绑緒绪緩缓編编縣县縮缩罰罚脫脱腳脚膚肤臨临蒼苍蓮莲蕩荡虛虚蝦虾螢萤衛卫衝冲覽览訊讯詢询該该誕诞調调談谈謊谎講讲譜谱豐丰貼贴賀贺資资賓宾賺赚購购贈赠跡迹蹤踪軌轨較较輩辈輸输辭辞郵邮醜丑鍋锅鏈链鑰钥閣阁陣阵隻只韻韵顆颗顯显餓饿騙骗騰腾驅驱驕骄鯨鲸鴉鸦鴿鸽鵝鹅鹽盐齡龄劃划劇剧動动勞劳勢势勵励勸劝區区協协卻却參参員员啟启喚唤單单嘗尝嚴严圍围執执堅坚報报場场墳坟壇坛夾夹奧奥娛娱嫵妩寢寝屆届嶼屿巔巅幹干廟庙廠厂彥彦揚扬擬拟攜携撐撑斂敛曠旷朧胧極极橫横櫻樱欄栏毀毁決决沒没況况涼凉淺浅淵渊測测準准滄沧滅灭漲涨潛潜濃浓濱滨瀟潇灘滩煩烦爐炉狀状獄狱瘋疯癢痒礦矿禱祷積积窩窝竊窃築筑簾帘籠笼粵粤紳绅紹绍絨绒綻绽綿绵縱纵繞绕繪绘繽缤纏缠纖纤羨羡翹翘聳耸腸肠艦舰莖茎萊莱蘋苹蘆芦蠻蛮褲裤訴诉誇夸諒谅謀谋謠谣譯译豔艳豬猪貧贫賽赛趨趋踐践輔辅輯辑轟轰辯辩遞递釣钓銷销鍊炼鑑鉴闖闯頑顽顫颤颯飒饒饶馳驰駐驻騷骚驟骤鬱郁鯉鲤鷺鹭齋斋龐庞';

const TO_SIMPLIFIED = new Map<string, string>();
for (let i = 0; i + 1 < PAIRS.length; i += 2) TO_SIMPLIFIED.set(PAIRS[i], PAIRS[i + 1]);

// Simplified forms that are also ordinary traditional characters (後→后, but 后 is also traditional), so they say
// nothing about which script a text is in.
const SHARED = new Set('后台只余干里制复几厂云丑范杰冲斗系向于志扎准吊困托表板松谷获荡强岩凉迹踪葱却夸筑帘苹郁庄万丰'.split(''));
const SIMPLIFIED_ONLY = new Set([...TO_SIMPLIFIED.values()].filter((c) => !SHARED.has(c)));

/** Folds the listed traditional characters to simplified; other text is unchanged. */
export const foldHanzi = (s: string) => s.replace(/[㐀-鿿豈-﫿]/gu, (c) => TO_SIMPLIFIED.get(c) ?? c);

/** 1 = written in traditional characters, -1 = simplified, 0 = can't tell (no differing characters, or both). */
export function hanziScript(s: string): number {
    let lean = 0;
    for (const c of s) {
        if (TO_SIMPLIFIED.has(c)) lean += 1;
        else if (SIMPLIFIED_ONLY.has(c)) lean -= 1;
    }
    return Math.sign(lean);
}

/** For tests: the raw pair list. */
export const HANZI_PAIRS = PAIRS;
