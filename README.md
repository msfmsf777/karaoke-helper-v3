# 白芙妮 K 歌小幫手 V3 (KHelper)

[![GitHub release (latest by date)](https://img.shields.io/github/v/release/msfmsf777/karaoke-helper-v3)](https://github.com/msfmsf777/karaoke-helper-v3/releases)
[![GitHub all releases](https://img.shields.io/github/downloads/msfmsf777/karaoke-helper-v3/total)](https://github.com/msfmsf777/karaoke-helper-v3/releases)
![Platform](https://img.shields.io/badge/platform-Windows-blue)
[![GitHub license](https://img.shields.io/github/license/msfmsf777/karaoke-helper-v3)](https://github.com/msfmsf777/karaoke-helper-v3/blob/main/LICENSE)
[![Website](https://img.shields.io/badge/Website-khelper.live-8b5cf6?style=flat&logo=google-chrome&logoColor=white)](https://khelper.live/)
[![Guides](https://img.shields.io/badge/Guides-khelper.live%2Fguides-3b82f6?style=flat&logo=gitbook&logoColor=white)](https://khelper.live/guides/)
[![Twitter Follow](https://img.shields.io/badge/Twitter-@msfmsf777-1DA1F2?style=flat&logo=x&logoColor=white)](https://x.com/msfmsf777)

🌐 **Official Website & Live Demo**: [https://khelper.live/](https://khelper.live/) &nbsp;|&nbsp; 📚 **OBS & Karaoke Setup Guides**: [https://khelper.live/guides/](https://khelper.live/guides/) &nbsp;|&nbsp; 🐦 **Author X/Twitter**: [https://x.com/msfmsf777](https://x.com/msfmsf777)

**KHelper V3** 是一款專為 **VTuber** 與 **實況主** 打造的 K 歌直播輔助工具。  
整合歌曲管理、YouTube 線上播放、AI 人聲分離、多語系歌詞輔助、AI 智慧對軸與直播場景整合，讓你的歌回直播更穩、更順、更專業。

> 🚀 **Official Release 最新正式版本** 
> 歡迎自由下載使用與回報問題，協助我們把 KHelper V3 變得更好！

> ⚠️ 目前僅支援 **Windows (64-bit)**，其他平台暫不支援。

> 🔒 KHelper 會在應用程式內詢問是否允許選用的隱私保護使用統計；不允許不會影響任何功能。詳情請見 [隱私權聲明 / Privacy Notice](./PRIVACY.md)。

【[下載最新版本 (Download Latest Version)](https://github.com/msfmsf777/karaoke-helper-v3/releases/latest)】


----------

## ✨ V3 核心功能 (Features)

### 🎵 全方位歌曲管理

-  **本地歌曲匯入**：支援批量匯入 MP3, WAV 等多種音訊檔案。

-  **YouTube 線上播放與搜尋**：可直接在 APP 內搜尋並播放 YouTube 結果，也可將線上歌曲加入佇列、最愛、最近播放與自訂歌單。

-  **YouTube 下載**：內建下載管理器，可下載為原曲、伴奏或自訂歌曲資料並自動匯入。**請自行確認您擁有從 YouTube 下載所選歌曲的使用權限， 本工具不負擔任何法律責任。**

-  **縮圖顯示**：下載自 YouTube 的歌曲會在歌曲列表、底部播放器與迷你播放器中顯示縮圖。

-  **歌曲分類**：支援「原曲」與「伴奏」分類，原曲可以進行人聲分離，請注意添加歌曲後分類不能修改。

-  **播放清單**：支援「我的最愛」、「歷史記錄」與自訂播放清單，支援拖曳自訂歌曲順序，輕鬆管理歌單。

-  **列表搜尋 / 篩選 / 排序**：歌曲庫、我的最愛、最近播放與自訂歌單皆支援快速搜尋、篩選與排序。

-  **自訂儲存目錄**：歌曲庫、分離音檔與 AI 模型支援自訂儲存路徑，可自由存放於其他硬碟槽（不再受限於系統 C 槽 AppData 空間）。

### 🤖 AI 音訊處理 (Powered by UVR)

-  **人聲分離**：內建 AI 模型，可將原曲自動分離為「人聲」與「伴奏」軌道。

-  **GPU 硬體加速分離**：支援 NVIDIA 顯示卡（包含最新 RTX 50 系列 Blackwell 及 RTX 20/30/40 等架構）CUDA 加速，顯著縮短高品質人聲分離時間；內建驅動檢測與防禦性 CPU 自動降級保護。

-  **獨立音控**：直播時可獨立調整伴奏與人聲的音量，實現即時導唱/消音功能。

-  **雙輸出路由**：支援將音樂分別輸出至「直播串流 (Stream)」與「監聽耳機 (Monitor)」，觀眾只能聽到伴奏，而主播則可以聽到伴奏 + 人聲導唱。

-  **LUFS 音量標準化平衡**：自動校準歌曲之間的感知響度，避免切歌時音量忽大忽小，並提供透明安全防爆音限制器。

-  **應用內非破壞性修剪 (Trim)**：直接在軟體內編輯歌曲的開始與結束時間，並支援即時試聽預覽。

### 📝 強大的歌詞系統

-  **智慧歌詞 (Smart Lyrics, Beta)**：一鍵在背景完成線上搜尋並確認歌詞、必要時分離人聲，再由 AI 針對分離後的人聲軌進行強制對齊（Forced Alignment）並透過獨立語音模型交叉驗證與防錯歌檢查；較不確定的行會以黃色標示，方便快速跳轉複核與點擊解除。

-  **歌詞編輯器**：全新視覺化編輯介面，支援波形時間軸標記、點擊打點 (Tap Sync)、復原／重做與自動儲存，輕鬆製作精準的 LRC 動態滾動歌詞。

-  **歌詞搜尋**：內建更精準的線上歌詞搜尋功能，可快速找到對應版本歌詞並相容繁簡中文。

-  **多語言讀音標示輔助 (Ruby Text)**：支援日文振假名 (Furigana) 與羅馬拼音 (Romaji)、中文漢語拼音及韓文羅馬拼音輔助，並支援手動微調個別字詞讀音。

-  **OBS 同步顯示**：實況模式中的多語言讀音輔助（日文振假名／羅馬音、中文拼音、韓文羅馬拼音與手動微調）皆可同步至 OBS / Browser Source 歌詞畫面。

### 📺 專為直播設計

-  **實況串場 BGM (Intermission BGM)**：專屬 BGM 媒體庫與歌單，可在實況模式下的歌回曲目之間自動平滑播放背景音樂，支援獨立音量與輸出路由，並可從底部播放器快速控播。

-  **直播界面 (Stream View)**：簡潔的直播專屬界面，隱藏不必要的控制項，專注於演唱。

-  **迷你播放器 (Mini Player)**：懸浮的小型控制台，方便在直播時快速控制歌曲播放而無需占用大量空間。

-  **音域分析與唱法輔助**：分析歌曲音高範圍，結合歌手音域設定提供鋼琴鍵 HUD 與智慧升降 Key 推薦。

-  **快速播放佇列**：迷你播放器可查看播放佇列並快速切換歌曲。

-  **觀衆體驗++**：提供透明背景瀏覽器來源 (Browser Source) 連結，輕鬆將動態歌詞、歌曲資訊美觀地整合至 OBS 直播畫面。

-  **直播畫面主題 (Overlays)**：獨立的直播畫面頁面，以即時預覽卡片管理歌詞與歌單設計；內建卡拉 OK、字幕框、卡片彈出、精簡橫條、手機播放器等多款主題與樣式，支援逐行／逐字動態、橫式與直式場景、直接拖曳到 OBS，並可匯出／匯入 `.ktheme` 主題檔。

-  **高度客製化字幕**：字幕大小、顏色、邊框皆可即時調整。

-  **外觀主題 (Skins)**：經典、午夜、櫻花、石墨或自訂配色，並可調整動畫強度；節慶期間（如聖誕節）會自動套用限時外觀，可隨時關閉。

-  **快捷鍵支援**：可自訂本機快捷鍵與全域快捷鍵，快速控制播放與常用功能。

----------

## 📥 下載與安裝 (Downloads & Install)

### 一般使用者

1.  前往【[GitHub 最新版本發布頁 (Releases/Latest)](https://github.com/msfmsf777/karaoke-helper-v3/releases/latest)】下載最新的 Windows 安裝檔（例如 `KHelperV3-Setup-*.exe`）。
    
2.  執行安裝程式並依照步驟完成安裝。**若遇到 Windows SmartScreen（未簽章），點「更多資訊 → 仍要執行」**。
    
3.  安裝完成後，可以從桌面捷徑或開始選單啟動 **KHelper V3**。
    

----------

## 🚀 快速上手 (Quick Start for Streamers)

這一段是給「只想快點開台唱歌」的你。

### 1️⃣ 基本使用流程

1.  **匯入歌曲**
    
    -   從本地電腦匯入音樂檔 (MP3 / WAV…)
        
    -   或直接搜尋 **YouTube 線上結果** 進行播放、加入歌單，或下載後加入歌庫。
        
    -   若已經有 YouTube 連結，也可以在新增歌曲精靈中貼上連結，讓 KHelper 自動下載音訊並加入歌庫。
    -   注：歌曲與 AI 分離模型預設存放在 AppData 目錄。若硬碟空間有限，可隨時在「設定 → 歌曲庫儲存空間」中一鍵遷移至其他硬碟分區（如 D: 或 E: 槽）。
        
2.  **AI 人聲分離 (可選)**
    
    -   選擇歌曲後，點選「分離」：
        
        -   快速 / 標準 / 高品質 三種模式（可在設定中調整，也可以右鍵歌曲選擇分離品質）。
        -   分離速度：支援 NVIDIA GPU 硬體加速與 CPU 運算，高品質模式下具備相容 GPU 分離一首 3–5 分鐘歌曲僅需約 15–30 秒；若使用 CPU 分離約需數分鐘。
            
    -   完成後播放將自動使用分離音檔，若分離時正在播放原曲，完成後請重新載入歌曲。
        
3.  **設定輸出裝置**
    
    -   在 **設定 (Settings)** 中：
        
        -   **串流輸出 (Stream Output)**：給 OBS / 觀眾聽的聲音，僅輸出伴奏。
            
        -   **監聽輸出 (Monitor Output)**：給你自己耳機 / 音訊介面聽的聲音，輸出人聲和伴奏。
    
    -   **雙輸出同步偏移**：若選擇雙輸出，可以調整同步偏移，以確保觀眾聽到的伴奏與你聽到的伴奏同步。具體指南請見APP内说明。
            

👉 **如果你不需要「雙輸出」：**

-   只想「我聽到什麼，觀眾就聽到什麼」：  
    直接把 **串流輸出 (Stream Output)** 關閉，就可以正常直播，不需要額外虛擬音訊線。
- 注：不想要人聲可以將其靜音。
    

👉 **如果你有支援多輸出的音訊介面：**

-   你可以：
    
    -   串流輸出 (Stream Output)：選擇介面的「Streaming / Loopback」輸出。
        
    -   監聽輸出 (Monitor Output)：選擇介面的「Headphone / Monitor」輸出。
        
-   讓觀眾聽到混好的聲音，同時你耳機有獨立監聽。
    

👉 **如果你只有內建聲卡 & 想要乾淨導唱：**

-   可以選擇使用 VB-CABLE 之類的虛擬音訊線作為「只給 OBS 的輸出」，避免觀衆聽到人聲導唱。    

----------

## 🎧 (選用) VB-CABLE 虛擬音訊線快速教學（ OBS 用，其他串流軟體僅供參考）

> 只適用於：**沒有音訊介面/不支援多輸出**、但想讓「KHelperV3 的導唱聲音僅獨立輸出給自己耳機/喇叭」的使用者。  
> 如果你已經用同一裝置就能滿足需求，可以略過這一段。

### 步驟 1：安裝 VB-CABLE

1.  前往 VB-Audio 官方網站：  
    👉 [https://vb-audio.com/Cable/](https://vb-audio.com/Cable/)
    
2.  下載 **VB-CABLE Driver (Windows 版)** 並解壓縮。
    
3.  以系統管理員身分執行安裝程式，安裝完成後 **重新開機**。
    

【檢驗】重新開機後，在 **Windows 音效設定 / 聲音控制台** 應該會看到：

-   播放裝置：`CABLE Input (VB-Audio Virtual Cable)`
    
-   錄製裝置：`CABLE Output (VB-Audio Virtual Cable)`
    

### 步驟 2：KHelperV3 音訊設定

在 KHelperV3 設定中：

-   **Stream Output**：選擇 `CABLE Input (VB-Audio Virtual Cable)`  
    → 做為「給 OBS / 觀眾聽」的專用輸出。
    
-   **Monitor Output**：選擇你的實體耳機或喇叭裝置。
    

### 步驟 3：OBS 收音設定

1.  在 OBS 的 **來源 (Sources)** 中新增：
    
    -   `Audio Input Capture`（音訊輸入擷取）
        
    -   裝置選擇：`CABLE Output (VB-Audio Virtual Cable)`
        
2.  使用 APP 播放音樂，確認 OBS 中有音量跳動，即代表 OBS 正在接收 KHelperV3 的聲音。


### 步驟 4：輸出同步偏移調整

1.  在 OBS 中的音效混音器中點下方齒輪按鈕 (進階音訊屬性)，將剛剛新增的 `Audio Input Capture` 來源的音訊檢測設定爲「監測和輸出」。

2.  在 KHelperV3 設定中開始「輸出同步偏移」調整，並根據界面提示進行調整。完成後儲存。**推薦每次直播前再次確認同步偏移**。

----------

## 🌐 Official Website, OBS Setup Guides & Technical Architecture (官方網站與歌回技術指南)

**KHelper V3 (Karaoke Helper V3)** is a 100% free, open-source (MIT) Windows 10/11 all-in-one VTuber singing stream & karaoke console combining offline local AI vocal separation (UVR MDX-Net & Demucs with NVIDIA CUDA 12.6 GPU & Intel i5 CPU ONNX engines), zero-leakage dual-track audio routing via VB-CABLE (private headphone guide vocals vs clean OBS broadcast), `-14 LUFS` ITU-R BS.1770-4 loudness normalization, non-destructive waveform trimming, acoustic YIN vocal range key transpose, and 12 OBS Browser Source dynamic lyric overlays with automatic Japanese Furigana (`<ruby>`), Romaji, Korean RR, and Chinese Pinyin.

**白芙妮 K 歌小幫手 V3 (KHelper V3)** 是專為 VTuber 與實況主打造的一站式開源 (MIT) 歌回直播控制台。為協助創作者克服直播串音、伴奏音量忽大忽小、以及歌詞讀音標示等技術挑戰，我們在官方技術網站提供深度技術架構解析與全套 OBS 歌回實戰指南：

| 技術指南主題 / Technical Guide | 核心技術架構 / Core Architecture & Implementation | 官方深度教學連結 / Canonical Guide Link |
| :--- | :--- | :--- |
| **官方網站與即時控制台**<br>Official Console & Live Preview | 完整功能特性導覽、最新 Windows 安裝檔載點與 Web 在線預覽模擬器 | 🔗 [KHelper V3 Official Console & Live Preview (`khelper.live`)](https://khelper.live/) |
| **歌回直播百科技術總目錄**<br>Singing Stream Encyclopedia Hub | VTuber 歌回軟硬體配置、OBS 場景架構、音訊路由與常見故障排除全指南 | 📖 [Complete VTuber Karaoke & OBS Singing Stream Encyclopedia Hub (`/guides/`)](https://khelper.live/guides/) |
| **雙軌音訊路由與私密導唱**<br>Dual-Track Routing & VB-CABLE | 徹底杜絕串音！VB-CABLE 虛擬音源分離，主播耳機獨享人聲導唱，OBS 僅收純淨伴奏 | 🎧 [Dual-Track Audio Routing & VB-CABLE Private Guide Vocals in OBS](https://khelper.live/guides/dual-track-audio-routing/) |
| **本地 AI 人聲分離技術**<br>Local AI Vocal Separation on Windows | 支援 UVR MDX-Net & Demucs 架構，深度整合 NVIDIA CUDA 12.6 GPU 加速與 CPU 自動降級機制 | 🤖 [Local AI Vocal Separation on Windows: UVR MDX-Net & Demucs on GPU & No-GPU Laptops](https://khelper.live/guides/uvr-ai-vocal-separation-windows/) |
| **OBS 動態歌詞與多語言注音**<br>OBS Dynamic Lyrics & Furigana | 12 款透明背景 Browser Source 疊加層，支援日文振假名 (`<ruby>`)、羅馬拼音、韓文 RR 與漢語拼音 | 📝 [OBS Dynamic Lyrics Overlay with Automatic Japanese Furigana, Romaji, Korean RR & Pinyin](https://khelper.live/guides/obs-dynamic-lyrics-furigana/) |
| **-14 LUFS 音量標準化平衡**<br>LUFS Loudness Normalization in OBS | 遵循 ITU-R BS.1770-4 廣播標準與透明安全防爆音限制器，自動平抑歌曲響度差異 | 🔊 [How to Normalize Karaoke Audio Loudness to -14 LUFS in OBS Without Clipping (`ITU-R BS.1770-4`)](https://khelper.live/guides/lufs-loudness-normalization-obs/) |
| **非破壞性波形修剪與 LRC 對齊**<br>Waveform Trimming & Lyric Sync | 應用內視覺化音訊波形裁剪、毫秒級試聽預覽與直覺式敲擊打點 (Tap Sync) 精準對齊歌詞 | ✂️ [Non-Destructive Karaoke Audio Waveform Trimming & Synchronized LRC Alignment](https://khelper.live/guides/audio-trimming-lyric-sync/) |
| **YIN 音高偵測與智慧升降 Key**<br>Acoustic YIN Vocal Range Transpose | 自適應 YIN 演算法實時音高分析，搭配鋼琴鍵 HUD 與個人化演唱最佳調性推薦 | 🎼 [Acoustic YIN Vocal Range Detection & Optimal Key Transposition for Singers](https://khelper.live/guides/vocal-range-key-recommendation/) |

----------

## 📌 狀態與授權 (Status & License)

-   本專案目前為 **正式發布版本 (Official Release)**。

-   產品改善使用統計為選用功能，僅在應用程式內取得允許後啟用；請參閱 [隱私權聲明 / Privacy Notice](./PRIVACY.md)。
    
-   二進位安裝檔可供公開試用；原始碼授權與使用條款以 repo 內 LICENSE / NOTICE 為準。
    
-   如需回報問題或提供建議，歡迎使用：
    -   [Discord 群組專用論壇](https://discord.gg/96zfTcBgZG)【中文使用者推薦】
    -   [GitHub Issues](https://github.com/msfmsf777/karaoke-helper-v3/issues/new)

感謝你使用 KHelper V3，  
希望它能讓你的歌回直播變得更輕鬆、更好玩 🎤✨

----------

## 🛠️ 技術棧 (Tech Stack)

-   **Frontend**
    -   **Electron** (Cross-platform desktop application framework)
    -   **React** (UI Library) + **TypeScript**
    -   **Vite** (Build tool)
    -   **Electron Builder** (Windows NSIS packaging)
    -   **React Virtuoso** (Virtualized song lists)
    -   **i18next** (7-language localization)
    -   **fflate** (`.ktheme` overlay theme packages)
        
-   **Backend / Runtime**
    -   **Node.js** (Electron Main Process)
    -   **Python 3.10** (AI & Audio Processing Runtime)
        
-   **Audio / AI Core**
    -   **PyTorch** & **CUDA** (GPU Vocal Separation Acceleration; also supplies CUDA DLLs for GPU lyrics alignment)
    -   **UVR (Ultimate Vocal Remover)** / **audio-separator** (MDX-Net / Demucs Vocal Separation)
    -   **wav2vec2 Forced Aligner** (`facebook/wav2vec2-xlsr-53-espeak-cv-ft`, ONNX + **ONNX Runtime** `fp32` GPU / `int8` CPU, pure **NumPy** CTC Viterbi — no PyTorch required)
    -   **faster-whisper** (Whisper Base via **CTranslate2**) — independent timing verification & wrong-song check
    -   **PyAV** (Audio decoding for lyrics alignment)
    -   **SoundTouchJS** (Audio Pitch & Tempo Scaling)
    -   **youtubei.js** (YouTube online search / streaming metadata)
    -   **yt-dlp** (Media Downloader)
    -   **FFmpeg** (Audio Conversion & Processing)
        
-   **Natural Language Processing**
    -   **Fugashi (unidic-lite / MeCab)** & **Cutlet** (Japanese Tokenization, Furigana & Romaji)
    -   **pypinyin** & **korean-romanizer** (Chinese Pinyin & Korean Romanization)
    -   **uroman** & **CMUdict** (Multilingual Romanization & Phoneme Mapping for Smart Lyrics)

----------

## ❤️ 致謝 (Acknowledgements)

KHelper V3 的誕生離不開這些強大開源專案與社群的貢獻：

*   **[PyTorch](https://pytorch.org/)**:  
    提供強大且高效的深度學習與 CUDA 張量運算框架。
*   **[Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui)** & **[audio-separator](https://github.com/karaokenerds/python-audio-separator)**:  
    提供世界頂尖的 AI 人聲分離核心與模型參考。
*   **[wav2vec2-xlsr-53-espeak-cv-ft](https://huggingface.co/facebook/wav2vec2-xlsr-53-espeak-cv-ft)** & **[ONNX Runtime](https://onnxruntime.ai/)**:  
    提供智慧歌詞 (Smart Lyrics) AI 強制對齊音素模型與跨平台（GPU `fp32` / CPU `int8`）推論引擎。
*   **[faster-whisper](https://github.com/SYSTRAN/faster-whisper)** & **[CTranslate2](https://github.com/OpenNMT/CTranslate2)**:  
    提供 Whisper Base 獨立對軸驗證與防錯歌檢查支援。
*   **[uroman](https://github.com/isi-nlp/uroman)** & **[CMUdict](https://github.com/cmusphinx/cmudict)**:  
    提供多語系音素與羅馬化轉換支援（完整第三方授權聲明請見 `resources/lyrics/align/THIRD-PARTY-NOTICES.md`）。
*   **[SoundTouch](https://soundtouch.surina.net/)** / **[SoundTouchJS](https://github.com/cutterbl/SoundTouchJS)**:  
    精準的即時音訊變速與變調處理庫。
*   **[yt-dlp](https://github.com/yt-dlp/yt-dlp)**:  
    強大且持續更新的媒體下載工具。
*   **[youtubei.js](https://github.com/LuanRT/YouTube.js)**:  
    提供 YouTube InnerTube API 的線上搜尋與播放資料支援。
*   **[LRCLIB](https://lrclib.net/)**:  
    提供線上歌詞搜尋與 LRC 歌詞匯入來源。
*   **[FFmpeg](https://ffmpeg.org/)**:  
    音訊處理的瑞士軍刀。
*   **[Electron](https://www.electronjs.org/)** & **[React](https://reactjs.org/)** & **[Vite](https://vitejs.dev/)**:  
    現代且高效的應用程式開發框架。
*   **[Fugashi](https://github.com/polm/fugashi)** (**[MeCab](https://taku910.github.io/mecab/)**), **[Cutlet](https://github.com/polm/cutlet)**, **[pypinyin](https://github.com/mozillazg/python-pinyin)** & **[korean-romanizer](https://github.com/osori/korean-romanizer)**:  
    提供精準的日文分詞／振假名、中文拼音與韓文羅馬拼音轉換支援。
*   以及所有參與測試、提供建議與使用的 VTuber 與實況主們！

----------

## 👩‍💻 簡要開發資訊 (For Developers – Minimal)

> 一般使用者不需要這段，只要安裝套件即可使用。  
> 以下是給想要自行編譯 / 修改程式的開發者。

### 開發環境需求

-   Windows 10 / 11 (64-bit)
    
-   Node.js ≥ 18
    
-   Python 3.10（用於 AI 模型的私有 runtime）
    
-   Git
    

### 基本指令

```bash
# 下載專案
git clone https://github.com/msfmsf777/karaoke-helper-v3.git
cd karaoke-helper-v3

# 安裝前端 / Electron 依賴
npm install

# 啟動開發模式 (Electron + Vite)
npm run dev

# 建置 Windows 安裝檔
npm run build

# 產物位於 release/<version>/ 目錄
 
```

> 私有 Python runtime 的具體建置流程請參考 repo 內的說明文件 `docs/python_runtime_setup.md`。
