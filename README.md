# CoastPod 随身听

把一首《沿海公路》装进 160 × 128 的小屏幕。封面上是夏天的海岸，按歌词时间轴切到整页阅读，下一句就在眼前。

[下载 v0.1.0-alpha.1](https://github.com/Links17/CoastPod/releases/tag/v0.1.0-alpha.1) · [看 107 秒演示视频](https://github.com/Links17/CoastPod/releases/download/v0.1.0-alpha.1/CoastPod-demo.mp4) · [制作记录](docs/story.md) · [接板指南](ec200u/README.md) · [曲目与来源](PLAYER.md)

[![海边日落场景中的 CoastPod，设备界面模拟](docs/images/player.jpg)](https://github.com/Links17/CoastPod/releases/download/v0.1.0-alpha.1/CoastPod-demo.mp4)

> **开发预览版**　视频和配图使用合成场景，LCD 来自编译后的 ARM 绘图程序在仿真器中的输出，声音取自原曲。EC200U 已实测 USB 文件往返。实体屏出图、扬声器播放和两者同步仍待验证。

## 先选一种体验方式

| 想做什么 | 下载或打开 | 运行位置 |
| --- | --- | --- |
| 听音乐，试点击轮和同步歌词 | [CoastPod.html](https://github.com/Links17/CoastPod/releases/download/v0.1.0-alpha.1/CoastPod.html) 下载后用浏览器打开 | 电脑或手机，音频由浏览器播放 |
| 测试 UniKnect 的 1.8 英寸屏幕 | [CoastPod-STM32-SRAM.zip](https://github.com/Links17/CoastPod/releases/download/v0.1.0-alpha.1/CoastPod-STM32-SRAM.zip) | NUCLEO-F413ZH + ST7735，临时静音演示 |
| 使用 EC200U 控制页、QuecPython 程序和 TF 卡资源 | [CoastPod-EC200U-kit.zip](https://github.com/Links17/CoastPod/releases/download/v0.1.0-alpha.1/CoastPod-EC200U-kit.zip) | 标准 AT 可用控制页。Python 脚本要求已有兼容运行环境。包内含 STM32 演示 |
| 核对下载 | [SHA256SUMS.txt](https://github.com/Links17/CoastPod/releases/download/v0.1.0-alpha.1/SHA256SUMS.txt) | 在下载目录执行 `shasum -a 256 -c SHA256SUMS.txt`，单独下载时只核对相应行 |

**不要把 SRAM 的 .bin 拖入 ST-LINK 磁盘或刷进 Flash。** 这个版本提供 STM32 临时演示镜像与 EC200U 应用层程序，保留模组原有基带固件。屏幕演示和 EC200U 音频路径独立运行。

## 不接开发板也能听

源码目录中直接打开 `index.html`。按空格播放，按 Enter 切换歌词，点一句跳到相应段落。用 MENU 打开电台、录音机、声音地图、体感控制和电子宠物。录音和位置需要主动授权。详见[播放器操作说明](PLAYER.md)。

## 在开发板上试屏幕

先读[屏幕说明](ec200u/nucleo/README.md)。只连接一块底板的 ST-LINK。在解压后的 `nucleo` 目录或源码的 `ec200u/nucleo` 目录运行。

```sh
python3 -m pip install pyocd==0.47.0
python3 load_sram.py --check
```

确认识别出 STM32F413/423 和 Cortex-M4，再保存原程序运行状态。运行 `python3 load_sram.py --demo` 将复位主控并覆盖易失性 RAM。演示先送出三色条和封面，再按 107 秒的时间轴循环切换歌词。它不启动喇叭、录音、定位或网络。复位后回到原固件。若遇到 `STLink error (5)`，请停在检查步骤。

## 从源码构建

预生成的音频、中文字形与 ARM 镜像已包含在源码中。构建浏览器版需要 Python 3.10+。重编底板镜像另需 GNU Arm Embedded 工具链。测试中的可选 ARM 仿真使用 Unicorn 2.1.4。浏览器端到端测试用 Playwright 与本机 Chrome。

```sh
python3 build.py
python3 ec200u/nucleo/build_sram.py
python3 ec200u/build.py --kit
python3 -m pip install unicorn==2.1.4
python3 -B -m unittest discover -s ec200u/tests -v
node --test ec200u/tests/bridge.test.js
npm install --no-save --no-package-lock playwright
node ec200u/tests/browser.cjs
node ec200u/tests/apps.cjs
```

更新 LRC 或封面时，在重新编译前运行 `node ec200u/display/cues.cjs`、`node ec200u/display/small.cjs` 与 `node ec200u/display/pack.cjs`。生成字形需要中文字体。重新转码用 `python3 ec200u/build.py --encode --kit`，依赖带 libmp3lame 的 FFmpeg。详见[硬件端构建说明](ec200u/README.md)。

## 项目结构

- `ec200u/nucleo/` 放 STM32 C 源码、字形、链接脚本与 SRAM 加载器。
- `ec200u/quecpython/` 放 EC200U 播放、外设和外接屏脚本。
- `ec200u/display/` 放显示资源生成器，以及执行 ARM 绘图函数的 `frames.py`。
- `ec200u/tests/` 放模拟串口、USB、LCD 和浏览器测试。
- `docs/` 放本次图文和演示画面。文章中的设备场景用于展示界面，实际接线以板上丝印、原理图和对应硬件手册为准。

这是独立开发的实验项目。内置曲目、演示声音、插图及第三方依赖的来源见[素材说明](PLAYER.md#曲目与来源)。
