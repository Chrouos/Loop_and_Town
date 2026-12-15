# 灰潮鎮：第七封信

一部用耳朵玩的視覺小說。主角看不見，畫面是純黑的：中間是她正在聽的那句話，周圍八個方位浮出聲音，聲音也從同一個方向傳來。

**線上玩：<https://chrouos.github.io/Loop_and_Town/>**（請戴耳機，手機、電腦都可以）

![標題畫面：退潮以後，下面是「不要回來」的點字](docs/screenshots/01-title.png)

## 故事

林念冬兩年前失明。她收到一封署名已故姊姊知夏的點字信，信上只有一句「不要回來」。

她照原定行程回到海邊的灰潮鎮，打算把老家處理掉。十月三日傍晚十八點三十一分，舊車站出事。午夜鐘聲響完，她在返鄉列車上醒來，又是十月三日早上六點十二分。

整座小鎮只有她記得前一天。她要靠聲音、觸感和別人說出口的話，弄清楚這一天為什麼一直重來、那封信是誰寄的，還有姊姊五年前到底知道了什麼。

七章加一個最終章，三種結局。

## 怎麼玩

### 聽

![列車上：中間是她的心聲，左下角是有人在講八卦的「窸窸窣窣」，提示點那裡轉過去聽](docs/screenshots/03-train-turn.jpg)

- 她一次只聽得清楚一件事。點畫面上的擬聲字，她就把頭轉過去聽那邊在講什麼。原本的對話不會等妳，照樣往下走，只是糊掉了，錯過的話不會重播。
- 很大的聲音會把注意力搶走。有人直接問她問題，注意力也會被叫回來。
- 大部分時候專心聽就好，少數幾段真的要等：十八點三十一分之前站在舊車站外，午夜的十二聲鐘響。

### 回答

![選擇：「（握住他的手肘）」和「我自己可以」](docs/screenshots/04-choice.jpg)

- 選項出現在畫面下方。有些選擇會倒數，時間到了還沒選，她會自己開口，或者什麼都不說。
- 話說錯了，對方這一輪可能就不肯講了。不過她總會聽到一點線頭，下一輪多一個開口的方式。

### 摸和聽

![摸讀點字：指尖從左邊慢慢滑過去，摸出「不」「要」](docs/screenshots/02-braille.png)

- **摸讀**：點字信、筆記本上的凹痕、錶背的刻字。手指從左往右滑，太快會摸不清楚。
- **聽聲辨位**：聲音從某個方向一直響，點出它在哪一邊。
- **聽距離**：腳步越來越近，等到最近的那一兩步再開口。
- **屏息**：按住畫面慢慢吐氣，周圍安靜下來，很小的聲音才聽得到。
- **偷偷做**：按住是手在翻抽屜，會有一點聲音。對方的腳步走近、或聲音忽然停了，就要放開。
- **按壓**：她的手壓下去一次，你就按一下。沒有對錯，壓得越多她越慌。
- **點字板**：照點號打出一個字。

每一種都有時間限制，失敗也不會卡關。

### 記住

- 任何一句聽清楚的話都可以長按記住，最多帶十句過午夜。遊戲不會告訴妳哪句重要。
- 關鍵時刻，可以挑一句記住的話說出口。挑對了，對方的反應會不一樣。
- 她自己查到、聽到的事會跨過午夜一直記得；其他人每一輪都是第一次見到她。

### 她的身體

- 她緊張的時候，畫面會晃、聽得到心跳和呼吸，背景的聲音變多變亂，要找的聲音變小。這個緊張度不會顯示出來，只能從她的身體感覺到。
- 太慌的時候，她會聽漏、聽錯。等之後冷靜下來，回頭重過那一天，可能會聽到不一樣的東西。
- 標題畫面下那行字和點字，會跟著她走到哪裡而改變。

章節列表可以回到以前的某一天重過一次，帶著後來知道的事，聽以前漏掉的線索。

## 操作

| 做什麼 | 滑鼠／觸控 | 鍵盤 |
| --- | --- | --- |
| 讓這句話快一點 | 點畫面任一處 | `Space`／`Enter` |
| 轉過去聽一個聲音 | 點那個擬聲字 | `Tab` 選到它再按 `Enter` |
| 記住剛才那句話 | 長按中央的字 | 按住 `Space`，或按 `K` |
| 快轉聽過的話 | 兩指同時點一下 | 按住 `F` |
| 選擇 | 點選項 | `1` `2` `3`，或方向鍵加 `Enter` |
| 翻看、說出記住的話 | 右下角的「」 | `M` |
| 選單（章節、設定） | 右下角的小圓點 | `Esc` |

設定裡可以分開調總音量、環境音、音效和手機讀屏的音量，改文字速度和字體大小。畫面晃動、震動、自動閱讀都可以關掉，選擇也可以改成不倒數；打開「聲音來源」，每個擬聲字下面會標出那是什麼聲音。

## 在自己電腦上跑

```bash
cd game
npm install
npm run dev
```

打開 Vite 顯示的網址。

## 專案結構

```text
story/        劇本：ch01.yaml … ch07.yaml、final.yaml
game/         遊戲（Vite + React + TypeScript）
  src/engine/   導演：時間、注意力、感知、等待、記憶、輪迴、緊張值
  src/script/   劇本解析與驗證
  src/audio/    空間音效（錄音素材，程序合成當備援）
  src/ui/       舞台畫面
  tests/        劇本驗證、隨機遊玩可達性、結局路徑、引擎、音效、字體涵蓋
  e2e/          手機瀏覽器測試（Chromium、WebKit）
docs/         story-core.md（劇情核心）、story.md（總綱與知識表）、design.md（體驗與劇本格式）、style.md（文風）、canon/（背景設定）
```

## 開發

改劇本前先讀 [`docs/story-core.md`](docs/story-core.md)、[`docs/story.md`](docs/story.md) 的知識 id 表和 [`docs/style.md`](docs/style.md)。劇本格式在 [`docs/design.md`](docs/design.md) §11。

```bash
cd game
npm test              # 劇本驗證、每一章都能玩到下一章、三個結局都到得了
npm run build         # 輸出到 game/dist，GitHub Pages 的網址根目錄就是遊戲
npx playwright install chromium webkit   # 第一次跑手機瀏覽器測試前安裝
npm run test:mobile   # 先在另一個終端執行 npm run dev -- --host 127.0.0.1 --port 5180
```

在終端裡讀一條路線（不開瀏覽器）：

```bash
cd game
npx vite-node tools/play.ts -- --chapter 3 --quiet
```

### 試玩用網址參數

| 參數 | 作用 |
| --- | --- |
| `?reset` | 清除存檔 |
| `?chapter=4` | 從第四章開始，自動補上前面章節學到的事 |
| `?scene=c1_1752` | 從某一場開始 |
| `?tension=70` | 讓她一開始就這麼緊張 |
| `?fast=20` | 加速（1 到 100 倍） |
| `?dev` | 章節列表列出所有章節 |
| `?debug` | 左下角即時顯示場景、字速、心跳和緊張度 |
| `?mute` | 靜音 |

用 `?scene`、`?chapter`、`?dev`、`?tension` 試玩時，進度和設定只留在當前頁面，不會蓋掉正式存檔。

開發時打開 `/audio-lab.html`，可以逐一試聽每個聲音的錄音版和合成版。

### 字體

遊戲用四套字體，都是 SIL OFL 1.1，只內嵌劇本和介面用到的字（WOFF2 裁切檔）：

| 字體 | 用在 |
| --- | --- |
| [霞鶩文楷 TC](https://github.com/lxgw/LxgwWenkaiTC) | 故事裡所有人的聲音 |
| [流行點陣體16](https://github.com/scott0107000/FashionBitmap16)（裁切後改名 Grey Tide Pixel） | 手機讀屏、右上角的時間與地點 |
| [思源黑體 Noto Sans CJK TC](https://github.com/notofonts/noto-cjk) Light | 時間、地點、章節字卡 |
| [源雲明體](https://github.com/ButTaiwan/genwan-font) | 選單、設定、按鈕 |

劇本或介面多了新的字，`npm test` 的字體涵蓋測試會失敗。把原始字體放進 `game/tools/fonts-src/`（下載位置寫在 `game/tools/subset-font.py` 開頭），再重新裁切：

```bash
cd game
python3 -m venv /tmp/loop-font-tools
/tmp/loop-font-tools/bin/pip install fonttools brotli pyyaml
/tmp/loop-font-tools/bin/python tools/subset-font.py
```

## 授權與素材

- 字體授權與版權：`game/src/assets/fonts/LICENSE.md`，授權全文隨網站發佈於 `fonts/OFL.txt`。
- 音效錄音來自 Freesound，來源與授權列在 `game/public/audio/CREDITS.md`；CC BY 的素材也標在遊戲設定頁。
