# KHelper Privacy Notice / KHelper 隱私權聲明

Last updated: 2026-12-09  
Notice version: 2

## 繁體中文

### 維護者與聯絡方式

KHelper 由 `msfmsf777` 維護。如有隱私疑問、Bug 或功能建議，請透過 [Discord 群組論壇](https://discord.gg/96zfTcBgZG) 或 [GitHub Issues](https://github.com/msfmsf777/karaoke-helper-v3/issues) 聯絡。

### 選用的產品改善統計

KHelper 會在應用程式內詢問您是否允許傳送隱私保護使用統計。這是自願選項；選擇「不允許」不會影響任何功能。除非您主動選擇「允許」，否則 KHelper 不會傳送產品分析事件。

若您允許，KHelper 使用 [TelemetryDeck](https://telemetrydeck.com/privacy/) 作為分析服務提供者，目的僅為瞭解功能採用狀況與可靠性問題，以改善軟體開發與正式發布版本。

### 允許後可能傳送的資料

- 隨機產生的安裝識別碼。識別碼只會在您允許後建立，停用統計時會從本機刪除。
- 事件類別，例如啟動應用程式、進入實況模式、串場 BGM 啟播、使用線上搜尋／歌詞工具／智慧歌詞（Beta）、儲存非破壞性歌曲修剪、使用音域輔助（含自動彈出開關狀態）、完成引擎安裝／下載或人聲分離、複製或拖曳 OBS 疊圖連結、匯出／匯入疊圖主題（.ktheme）、更新結果與設定復原結果。
- 固定分類屬性：KHelper 版本、發行頻道、介面語言、Windows 版本類別、功能啟用／設定狀態旗標（如音量平衡、BGM 模式、自訂儲存路徑、音域已設定或自動彈出開關、應用程式外觀與動畫設定、季節外觀與疊圖季節特效是否開啟等布林與列舉值）、內建疊圖版型類別、運算引擎類別（GPU / CPU）與是否自動降級、操作結果、品質預設、時間區間與整理後的失敗類別。
- TelemetryDeck SDK 依其文件處理的匿名化識別碼、四捨五入至小時的事件時間，以及基本技術裝置或 SDK 中繼資料。

TelemetryDeck 表示其 SDK 會在裝置端匿名化識別碼，且不會在伺服器儲存 IP 位址。詳情請見 [TelemetryDeck Privacy FAQ](https://telemetrydeck.com/docs/guides/privacy-faq/) 與 [Anonymization documentation](https://telemetrydeck.com/docs/articles/anonymization-how-it-works/)。

### 絕不作為產品分析傳送的資料

- 歌名、歌手名稱、YouTube ID、網址、縮圖或線上搜尋文字。
- 本機檔名、路徑、歌曲修剪起訖時間戳記、歌詞內容、LRC 時間軸、智慧歌詞對齊輸出或日文／CJK 歌詞輔助輸出。
- 我的最愛、播放歷史、佇列內容、BGM 曲目／歌單名稱或一般歌單名稱。
- 個人音域數值（最高音、最低音、MIDI 音高或音域類型預設），僅在有授權時記錄「是否已設定」或「是否使用／開關自動彈出」之匿名狀態。
- 自訂 OBS 範本或主題的名稱、文字、顏色、圖片、ID、主題檔內容，或複製的 OBS 網址；自訂外觀的顏色。
- 音訊裝置 ID 或名稱、同步偏移、音量與快捷鍵設定。
- 原始錯誤、堆疊追蹤、主控台日誌、螢幕畫面、工作階段重播或剪貼簿內容。

### 控制與撤回

您可隨時在 `設定 > 隱私與產品改善` 中啟用或停用統計。停用後，KHelper 會立即停止傳送、清除尚未送出的記憶體事件，並刪除本機隨機識別碼。之後再次允許時會產生新的識別碼。

若日後提供者、用途或收集類別有重大變更，KHelper 會提高聲明版本並重新要求選擇；在您重新允許前不會傳送統計。

### 保存期間

TelemetryDeck 伺服器端對於所接收之匿名統計事件設有最長 3 個月（90 天）的滾動保存期限。超過此期限之歷史事件將自動過期並自伺服器移除。

### 其他網路服務

下列既有功能並非上述選用產品分析，但在您使用相關功能時可能連線至第三方服務：

- GitHub Releases：檢查及下載應用程式更新。
- YouTube 相關功能與 `yt-dlp`：搜尋、串流或下載您選擇的線上歌曲。
- LRCLIB：搜尋及匯入歌詞。
- UVR 模型下載來源：首次使用所選人聲分離模型時下載模型檔。
- Hugging Face 與 PyPI：當您主動於設定中安裝智慧歌詞（Beta）功能時，下載所需的 AI 模型與 Python 套件。

## English

### Maintainer And Contact

KHelper is maintained by `msfmsf777`. For privacy questions, bugs, or feature requests, contact the maintainer through the [Discord forum](https://discord.gg/96zfTcBgZG) or [GitHub Issues](https://github.com/msfmsf777/karaoke-helper-v3/issues).

### Optional Product Improvement Statistics

KHelper asks inside the app whether you allow privacy-preserving usage statistics. This is voluntary; choosing `Do not allow` does not affect any feature. KHelper sends no product analytics event unless you affirmatively select `Allow`.

If allowed, KHelper uses [TelemetryDeck](https://telemetrydeck.com/privacy/) as its analytics provider solely to understand feature adoption and reliability issues during software development and release.

### Data That May Be Sent After You Allow

- A randomly generated installation identifier, created only after permission and deleted locally when statistics are disabled.
- Event categories such as app launch, Stream Mode entry, Intermission BGM playback start, online search / lyrics tools / Smart Lyrics (Beta) use, non-destructive song trim saves, vocal range HUD or auto-display usage, separation/Smart Lyrics setup and execution, completed downloads, copied or dragged OBS overlay links, overlay theme (.ktheme) export / import, update results, and settings recovery results.
- Fixed-category properties: KHelper version, release channel, interface language, Windows version category, feature enabled/configured flags (boolean or enum states such as loudness normalization, BGM mode, custom storage enabled, vocal range configured / auto-display toggle, app skin and animation setting, and whether a seasonal look or seasonal overlay effects are on), built-in overlay layout category, compute device (`GPU / CPU`) and fallback flag, operation result, quality preset, duration bucket, and sanitized failure category.
- Metadata processed by the TelemetryDeck SDK according to its documentation, including an anonymized identifier, an event timestamp rounded to the nearest hour, and basic technical device or SDK metadata.

TelemetryDeck states that its SDK anonymizes identifiers on device and that IP addresses are not stored on its servers. See the [TelemetryDeck Privacy FAQ](https://telemetrydeck.com/docs/guides/privacy-faq/) and [Anonymization documentation](https://telemetrydeck.com/docs/articles/anonymization-how-it-works/).

### Data Never Sent As Product Analytics

- Song titles, artist names, YouTube IDs, URLs, thumbnails, or online search text.
- Local filenames, folder paths, song trim start/end timestamps, lyrics text, LRC timings, Smart Lyrics alignment output, or Japanese/CJK lyrics-assist output.
- Favorites, playback history, queue contents, BGM track/list names, or playlist names.
- Personal vocal range values (lowest/highest notes, MIDI numbers, or voice preset type) — only whether a range is configured and how often vocal range features or auto-display toggles are used.
- Custom OBS template or theme names, text, colors, images, IDs, theme file contents, or copied OBS URLs; custom skin colors.
- Audio device IDs or names, sync offsets, volume values, or hotkey bindings.
- Raw errors, stack traces, console logs, screenshots, session replay, or clipboard contents.

### Control And Withdrawal

You can enable or disable statistics at any time in `Settings > Privacy & Improvement`. When disabled, KHelper immediately stops transmission, discards pending in-memory events, and deletes the local random identifier. Opting in later creates a new identifier.

If the provider, purpose, or categories change materially, KHelper will increment this notice version and request a new choice; no statistics are sent until you allow again.

### Retention

Anonymized product analytics events received by TelemetryDeck are retained for a rolling window of 3 months (90 days), after which they expire and are removed from the server.

### Other Network Services

The following existing feature traffic is separate from optional product analytics and may connect to third parties when you use the relevant feature:

- GitHub Releases for application update checks and downloads.
- YouTube-related features and `yt-dlp` for searching, streaming, or downloading selected online songs.
- LRCLIB for lyrics search and import.
- UVR model download sources when a selected vocal-separation model is first needed.
- Hugging Face and PyPI when you opt to install the Smart Lyrics (Beta) models and Python packages in Settings.
