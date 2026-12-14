import type { TFunction } from 'i18next';
import type { LyricsOverlayDesign, OverlayKind, SetlistOverlayDesign } from '../../../shared/overlayTemplates';
import i18next from 'i18next';
import { listOverlayLayouts, listOverlayThemes } from '../../../shared/overlayThemes';
import { findStoredTheme, importedIdFromChoice, themeName } from '../../utils/overlayThemeLibrary';
import { findThemeStyle, localizedText } from '../../../shared/ktheme';

export const OVERLAY_UI_TEXT_KEYS: Record<string, string> = {
  新增: 'overlays.ui.add',
  編輯: 'common.edit',
  複製: 'common.copy',
  刪除: 'common.delete',
  儲存: 'common.save',
  還原: 'overlays.ui.revert',
  返回: 'common.back',
  '刪除目前設計': 'overlays.ui.deleteCurrentDesign',
  '重設此設計': 'overlays.ui.resetDesign',
  設計: 'overlays.ui.design',
  歌詞: 'overlays.ui.lyrics',
  歌單: 'overlays.ui.setlist',
  'OBS 連結': 'overlays.ui.obsLink',
  '複製 OBS 連結': 'overlays.ui.copyObsLink',
  '複製歌詞 OBS 連結': 'lyrics.stream.copyLyricsObs',
  '複製歌單 OBS 連結': 'lyrics.stream.copySetlistObs',
  '直播覆蓋模板': 'overlays.ui.title',
  '歌詞覆蓋設計': 'overlays.ui.lyricsDesigns',
  '歌單覆蓋設計': 'overlays.ui.setlistDesigns',
  '歌詞覆蓋': 'overlays.ui.lyricsOverlay',
  '歌單覆蓋': 'overlays.ui.setlistOverlay',
  '歌詞覆蓋編輯器': 'overlays.ui.lyricsEditor',
  '歌單覆蓋編輯器': 'overlays.ui.setlistEditor',
  '範例歌詞預覽': 'overlays.ui.sampleLyricsPreview',
  '範例日文歌詞預覽': 'overlays.ui.sampleLyricsPreview',
  範例資料: 'overlays.ui.sampleData',
  目前佇列: 'overlays.ui.currentQueue',
  歌詞文字: 'lyrics.editor.lyricsText',
  字體: 'overlays.ui.font',
  填滿高度: 'overlays.ui.fillHeight',
  顯示行數: 'overlays.ui.lineCount',
  動畫: 'overlays.ui.animation',
  滑動: 'overlays.ui.scroll',
  無: 'common.none',
  淡入: 'overlays.ui.fade',
  滑入: 'overlays.ui.slide',
  縮放: 'overlays.ui.scale',
  高亮大小: 'overlays.ui.activeSize',
  一般大小: 'overlays.ui.inactiveSize',
  行距: 'overlays.ui.lineGap',
  字距: 'overlays.ui.letterSpacing',
  顏色與可讀性: 'overlays.ui.colorsReadability',
  高亮色: 'overlays.ui.activeColor',
  一般色: 'overlays.ui.inactiveColor',
  已唱色: 'overlays.ui.passedColor',
  描邊色: 'overlays.ui.strokeColor',
  描邊粗細: 'overlays.ui.strokeWidth',
  發光色: 'overlays.ui.glowColor',
  發光強度: 'overlays.ui.glowStrength',
  標音輔助: 'overlays.ui.japaneseAssist',
  日文輔助: 'overlays.ui.japaneseAssist',
  字上標音: 'overlays.ui.furigana',
  注音: 'overlays.ui.furigana',
  羅馬拼音: 'overlays.ui.romaji',
  羅馬字: 'overlays.ui.romaji',
  '跟隨 App': 'overlays.ui.followApp',
  顯示: 'overlays.ui.show',
  隱藏: 'overlays.ui.hide',
  羅馬拼音字距: 'overlays.ui.romajiLetterSpacing',
  羅馬字間距: 'overlays.ui.romajiLetterSpacing',
  羅馬拼音上方間距: 'overlays.ui.romajiMarginTop',
  羅馬字上方距離: 'overlays.ui.romajiMarginTop',
  樣式: 'overlays.ui.style',
  外觀預設: 'overlays.ui.preset',
  主色: 'overlays.ui.accentColor',
  文字色: 'overlays.ui.textColor',
  次要文字: 'overlays.ui.secondaryText',
  顯示內容: 'overlays.ui.visibleContent',
  目前歌曲: 'overlays.ui.currentSong',
  底部跑馬: 'overlays.ui.footerTicker',
  待播: 'overlays.defaults.upcomingLabel',
  數量: 'overlays.ui.counts',
  歌手: 'overlays.ui.artist',
  編號: 'overlays.ui.numbering',
  縮圖: 'overlays.ui.thumbnail',
  時長: 'songList.columns.duration',
  標籤與動態: 'overlays.ui.labelsMotion',
  目前: 'overlays.ui.current',
  待播跑馬標籤: 'overlays.ui.upcomingTickerLabel',
  密度: 'overlays.ui.density',
  緊湊: 'overlays.ui.compact',
  舒適: 'overlays.ui.comfortable',
  外框: 'overlays.ui.frame',
  實色: 'overlays.ui.solid',
  玻璃: 'overlays.ui.glass',
  霓虹: 'overlays.ui.neon',
  外框圓角: 'overlays.ui.outerRadius',
  內部項目圓角: 'overlays.ui.innerRadius',
  欄數: 'overlays.ui.columns',
  裝飾強度: 'overlays.ui.decorationIntensity',
  材質紋理: 'overlays.ui.textureOpacity',
  裝飾動態: 'overlays.ui.motionDetail',
  關閉: 'overlays.ui.off',
  細緻: 'overlays.ui.subtle',
  完整: 'overlays.ui.full',
  文字效果: 'overlays.ui.textEffect',
  一般: 'overlays.ui.normal',
  像素感: 'overlays.ui.pixel',
  跑馬內容: 'overlays.ui.tickerSource',
  待播清單: 'lyrics.stream.upNextNoCount',
  已唱清單: 'lyrics.stream.playedNoCount',
  已唱跑馬標籤: 'overlays.ui.historyTickerLabel',
  左下文字: 'overlays.ui.footerLabel',
  跑馬速度: 'overlays.ui.tickerSpeed',
  卡帶深度: 'overlays.ui.cassetteDepth',
  轉盤動畫: 'overlays.ui.diskSpinMode',
  旋轉: 'overlays.ui.spin',
  轉盤速度: 'overlays.ui.diskSpinSpeed',
  旋轉速度: 'overlays.ui.diskSpinSpeed',
  已唱: 'overlays.defaults.historyLabel',
  燈光動畫: 'overlays.ui.lightAnimation',
  呼吸: 'overlays.ui.breathe',
  閃爍: 'overlays.ui.flash',
  追光: 'overlays.ui.chase',
  彩虹: 'overlays.ui.rainbow',
  燈光色: 'overlays.ui.lightPalette',
  暖色: 'overlays.ui.warm',
  冷色: 'overlays.ui.cool',
  燈光速度: 'overlays.ui.lightSpeed',
  相框質感: 'overlays.ui.photoTexture',
  卡片角度: 'overlays.ui.cardAngle',
  滑卡動畫: 'overlays.ui.cardTransition',
  開啟: 'overlays.ui.on',
  目前發光: 'overlays.ui.currentGlow',
  音符色: 'overlays.ui.noteColor',
  左右留白: 'overlays.ui.contentInset',
  頂部位置: 'overlays.ui.topOffset',
  項目間距: 'overlays.ui.itemGap',
  標題底色: 'overlays.ui.titleBarOpacity',
  分隔線: 'overlays.ui.dividerOpacity',
  目前字級: 'overlays.ui.currentFontSize',
  待播字級: 'overlays.ui.reserveFontSize',
  列間距: 'overlays.ui.rowGap',
  已唱透明度: 'overlays.ui.historyOpacity',
  圓盤大小: 'overlays.ui.diskSize',
  圓盤樣式: 'overlays.ui.diskStyle',
  唱片: 'overlays.ui.vinyl',
  圓環: 'overlays.ui.ring',
  圓點: 'overlays.ui.dot',
  縮圖邊框: 'overlays.ui.thumbnailBorder',
  全部: 'overlays.ui.all',
  清單滾動: 'overlays.ui.listScroll',
  滾動速度: 'overlays.ui.scrollSpeed',
  停留時間: 'overlays.ui.pauseTime',
  換歌動畫: 'overlays.ui.changeAnimation',
  空狀態: 'overlays.ui.emptyState',
  顯示等待文字: 'overlays.ui.showWaitingText',
  等待文字: 'overlays.ui.waitingText',
  顯示待播歌名: 'overlays.ui.showWaitingSongTitle',
  暫停預覽: 'overlays.ui.pausePreview',
  播放預覽: 'overlays.ui.playPreview',
  一般模式: 'overlays.ui.normalMode',
  直播模式: 'shell.player.stream',
  預覽上一首: 'overlays.ui.previewPrevious',
  預覽下一首: 'overlays.ui.previewNext',
  重設預覽狀態: 'overlays.ui.resetPreview',
  經典清單: 'overlays.templates.classic_list',
  唱片卡片: 'overlays.templates.record_card',
  精簡橫條: 'overlays.templates.compact_strip',
  霓虹看板: 'overlays.templates.neon_signboard',
  倒數看板: 'overlays.templates.countdown_counter',
  完整清單: 'overlays.templates.index_grid',
  復古呼叫器: 'overlays.templates.pager_console',
  卡帶播放器: 'overlays.templates.cassette_deck',
  舞台燈牌: 'overlays.templates.stage_marquee',
  拍立得歌單: 'overlays.templates.photo_stack',
  直式留白清單: 'overlays.templates.vertical_column',
  圓盤歌列: 'overlays.templates.spinning_disk_list',
  手機播放器: 'overlays.templates.phone_player',
};

export const overlayUiText = (t: TFunction, text: string) => {
  if (text.startsWith('overlays.')) return t(text);
  const key = OVERLAY_UI_TEXT_KEYS[text];
  return key ? t(key) : text;
};

export const displayOverlayDesignName = (
  t: TFunction,
  design: Pick<LyricsOverlayDesign | SetlistOverlayDesign, 'name'>,
) => {
  if (design.name === '預設歌詞') return t('overlays.defaults.defaultLyricsDesign');
  if (design.name === '預設歌單') return t('overlays.defaults.defaultSetlistDesign');

  const lyricsMatch = design.name.match(/^歌詞設計 (\d+)$/);
  if (lyricsMatch) return t('overlays.defaults.lyricsDesignNumber', { index: lyricsMatch[1] });

  const setlistMatch = design.name.match(/^歌單設計 (\d+)$/);
  if (setlistMatch) return t('overlays.defaults.setlistDesignNumber', { index: setlistMatch[1] });

  return design.name;
};

export const layoutLabel = (t: TFunction, kind: OverlayKind, layoutId: string) => {
  const layout = listOverlayLayouts(kind).find((item) => item.id === layoutId);
  return layout ? overlayUiText(t, layout.label) : layoutId;
};

/** A theme's name: a built-in one is named after its layout; a custom one by its author. */
export const themeLabel = (t: TFunction, kind: OverlayKind, themeId: string) => {
  const importedId = importedIdFromChoice(themeId);
  if (importedId) {
    const stored = findStoredTheme(importedId);
    return stored ? themeName(stored.manifest, i18next.language) : t('overlays.library.missingTheme');
  }
  return layoutLabel(t, kind, themeId);
};

/** A style's name within its theme. */
export const styleLabel = (t: TFunction, kind: OverlayKind, themeId: string, styleId: string) => {
  const importedId = importedIdFromChoice(themeId);
  if (importedId) {
    const stored = findStoredTheme(importedId);
    return stored ? localizedText(findThemeStyle(stored.manifest, styleId).name, i18next.language, styleId) : styleId;
  }
  const preset = listOverlayThemes(kind, themeId).find((item) => item.id === styleId);
  if (!preset) return styleId;
  return preset.label.startsWith('overlays.') ? t(preset.label) : preset.label;
};

/** Inspector labels for theme fields, used when listing what a theme change keeps or replaces. */
const FIELD_LABELS: Record<string, string> = {
  customCss: 'overlays.look.advancedCss',
  media: 'overlays.look.title',
  themeOptions: 'overlays.look.themeOptions',
  accentColor: '主色',
  activeColor: '高亮色',
  activeFontSize: '高亮大小',
  animation: '動畫',
  autoScroll: '清單滾動',
  autoScrollPauseMs: '停留時間',
  autoScrollSpeed: '滾動速度',
  cardTransition: '滑卡動畫',
  cassetteDepth: '卡帶深度',
  changeAnimation: '換歌動畫',
  contentInset: '左右留白',
  currentFontSize: '目前字級',
  currentGlow: '目前發光',
  currentLabel: '目前',
  decorationIntensity: '裝飾強度',
  density: '密度',
  entrance: 'overlays.lyricsMotion.entrance',
  idleMotion: 'overlays.lyricsMotion.idle',
  idleScope: 'overlays.lyricsMotion.scope',
  inactiveBlur: 'overlays.lyricsThemes.inactiveBlur',
  karaokeLines: 'overlays.lyricsThemes.lines',
  panelBlur: 'overlays.lyricsThemes.panelBlur',
  panelColor: 'overlays.lyricsThemes.panelColor',
  panelOpacity: 'overlays.lyricsThemes.panelOpacity',
  panelRadius: 'overlays.lyricsThemes.panelRadius',
  idleStrength: 'overlays.lyricsMotion.strength',
  motionSpeed: 'overlays.lyricsMotion.speed',
  displayMode: 'overlays.lyricsEngine.display',
  direction: 'overlays.lyricsEngine.direction',
  estimatedFill: 'overlays.lyricsEngine.estimatedFill',
  countdownDots: 'overlays.lyricsEngine.countdownDots',
  furiganaSide: 'overlays.lyricsEngine.furiganaSide',
  lineOffset: 'overlays.lyricsEngine.lineOffset',
  longLines: 'overlays.lyricsEngine.longLines',
  pageLines: 'overlays.lyricsEngine.display',
  pageReveal: 'overlays.lyricsEngine.pageReveal',
  romajiSide: 'overlays.lyricsEngine.romajiSide',
  textAlign: 'overlays.lyricsEngine.align',
  diskBorderWidth: '縮圖邊框',
  diskSize: '圓盤大小',
  diskSpinMode: '轉盤動畫',
  diskSpinSpeed: '轉盤速度',
  diskStyle: '圓盤樣式',
  dividerOpacity: '分隔線',
  emptyState: '空狀態',
  fontFamily: '字體',
  footerLabel: '左下文字',
  frameStyle: '外框',
  furiganaPolicy: '字上標音',
  glowColor: '發光色',
  glowStrength: '發光強度',
  gridColumns: '欄數',
  historyLabel: '已唱',
  inactiveColor: '一般色',
  inactiveFontSize: '一般大小',
  innerRadius: '內部項目圓角',
  letterSpacing: '字距',
  lightAnimation: '燈光動畫',
  lightPalette: '燈光色',
  lineCount: '顯示行數',
  lineGap: '行距',
  lineMode: '填滿高度',
  motionDetail: '裝飾動態',
  noteColor: '音符色',
  outerRadius: '外框圓角',
  overallOpacity: 'overlays.ui.overallOpacity',
  passedColor: '已唱色',
  reserveFontSize: '待播字級',
  romajiLetterSpacing: '羅馬拼音字距',
  romajiMarginTop: '羅馬拼音上方間距',
  romajiPolicy: '羅馬拼音',
  rowGap: '項目間距',
  rowOpacity: '已唱透明度',
  secondaryColor: '次要文字',
  showArtist: '歌手',
  showCounts: '數量',
  showCurrent: '目前歌曲',
  showDuration: '時長',
  showHistory: '已唱',
  showNumbering: '編號',
  showThumbnails: '縮圖',
  showUpcoming: '待播',
  showWaitingSongTitle: '顯示待播歌名',
  strokeColor: '描邊色',
  strokeWidth: '描邊粗細',
  templateOptions: '裝飾強度',
  textColor: '文字色',
  textEffect: '文字效果',
  textureOpacity: '材質紋理',
  stripArrangement: 'overlays.strip.arrangement',
  tickerMode: 'overlays.strip.tickerMode',
  tickerSource: '跑馬內容',
  tickerSpeed: '跑馬速度',
  titleBarOpacity: '標題底色',
  topOffset: '頂部位置',
  upcomingLabel: '待播',
  waitingText: '等待文字',
};

export const hasFieldLabel = (key: string) => key in FIELD_LABELS;
export const fieldLabel = (t: TFunction, key: string) => (FIELD_LABELS[key] ? overlayUiText(t, FIELD_LABELS[key]) : key);

/** Built-in label and waiting texts are stored as written (often Chinese); show them in the app language. */
const overlayDefaultTextKeys: Record<string, string> = {
  '歌唱中': 'overlays.defaults.currentLabel',
  'Now Singing': 'overlays.defaults.currentLabel',
  '下一首': 'overlays.defaults.upcomingLabel',
  'Up Next': 'overlays.defaults.upcomingLabel',
  '已唱': 'overlays.defaults.historyLabel',
  'Sung': 'overlays.defaults.historyLabel',
  '等待下一首': 'overlays.defaults.waitingNext',
  'Waiting for next song': 'overlays.defaults.waitingNext',
  '尚未播放': 'overlays.defaults.notPlaying',
  'Nothing playing': 'overlays.defaults.notPlaying',
};

export const localizeOverlayDefaultText = (t: TFunction, value?: string) => {
  if (!value) return value;
  const key = overlayDefaultTextKeys[value];
  return key ? t(key) : value;
};
