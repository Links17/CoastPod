# CoastPod · EC200U

目标硬件为手册中的 UniKnect Gen1 Pro（QADP-EC200UCNAA-Arduino V1.1）。此目录含浏览器控制页、移远 QuecPython 板端程序和可选的外接显示层。Preview.png 是浏览器界面的模拟测试截图。

**实机验证范围**。2026-12-13 在 macOS 上识别到 EC200U，固件版本 EC200UCNAAR03A17M08。通过 J401 直连并用 Node USB 适配器运行同一个 USBLink 驱动，在 UFS 写入本项目的 20,160 字节 MP3 片段，读回后逐字节和 SHA-256 均一致。临时文件已清理，前后可用容量均为 636,008 字节。仅测试传输，没有播放、录音、定位、刷写固件或修改开机程序。Chrome 中的设备选择与播放逻辑使用模拟设备测试。

**屏幕说明**。浏览器 GUI 运行在电脑。J401 负责和 EC200U 通信，USB 写入音频不会驱动外接 LCD。QADP 手册第 10–12 页未标示 LCD 控制器。若使用移远套件的 [STM32 NUCLEO 兼容屏板](https://www.quectel.com.cn/uniknect/accessories-zone)，需要按实际主控与屏幕配置显示驱动，不能把本目录的通用 320 × 240 显示资源直接用于 128 × 160 的屏。

## 按现有固件选择入口

| 固件 | 入口 | 音频路径 | 限制 |
| --- | --- | --- | --- |
| USB 直连（Mac 推荐） | 在桌面 Chrome 或 Edge 打开 CoastPod-EC200U.html，点「连接 EC200U → USB 直连」，选择 Android 或 EC200U | WebUSB 通过 AT 接口访问 UFS | 限 2c7c:0901，单独使用接口 2，功能同 AT 串口。仍需点播放才会出声 |
| 标准 AT | 在控制页点「连接 EC200U → AT 串口」 | 上传临时文件，模组从 UFS 播放 | 需要固件支持 QAUDPLAY、QFUPL、QAUDMOD、CLVL，支持从头播放、停止、单曲循环及手动切歌 |
| QuecPython | 先启动下方脚本，再点「连接 EC200U → QuecPython 固件」 | MP3 经 USB CDC 分块发送，板载解码 | 支持暂停续播、进度和歌词跳转。频繁切歌或高码率音频可能受串口吞吐影响 |
| QuecPython 独立播放 | 复制 TF 卡资源，调用 run(control=False) | 模组直接从 TF 卡读取 | 无需常驻电脑，顺序播放三首曲目后停止。需要 SDIO、FAT32 和对应板端固件 |

这些路径都不会自动刷固件，控制页不在电脑上播放一份副本。浏览器模式的封面、歌词和音乐检索在电脑上运行，网络使用电脑的网络连接。在线内容要求源站允许跨域读取，音频要求 MP3。播放时间根据 MP3 帧和本地计时估算，未从硬件解码器读出采样时钟。暂不支持模组自主通过 4G 搜索歌曲。

## 接板与首次试听

1. 参照套件硬件手册第 3 章，将合适的 8 Ω 喇叭接 J402，用具有数据功能的 USB 线连接 J401。使用独立 5 V 供电时，S201 选择 DC/USB。按板上配置开机，避免占用端口的其他程序同时连接。
2. Mac 上如无串口，可用 USB 直连。使用 AT 串口时选 Quectel USB AT Port。不要选 J403 的 CP2105 监测口、诊断口或日志口。点播放后才会写临时媒体。空间较小时可先把包里的 demo.mp3 通过「导入」载入，约 18 秒、72 KiB。
3. 选择播放，检查 J402 是否出声，封面和进度是否正确。先用低音量，再按需调整。AT 的音量映射为 0 到 5，QuecPython 映射为 0 到 11，实际响度以硬件为准。
4. 拔线前请点击左上角连接状态并选择「停止并断开连接」。AT 只清理本会话已确认创建的随机 CPxxxxxx.MP3，异常掉电、传输中断或直接关闭页面可能留下文件。程序不会批量清理 UFS。AT 进度条不可跳转，暂停键执行停止，避免反复重写闪存。

## MENU 工具与硬件

浏览器版本可以直接体验五个工具。硬件控制页的 USB 直连和 AT 串口目前用于歌曲播放，宠物在浏览器运行。EC200U 版中的电台、模组录音、录音回放、GNSS 和真实体感控制使用下方 QuecPython 服务。AT 握手通过不能证明已安装该服务。请勿将 Python 文件或图片当成音频上传。

| 工具 | 操作与约束 |
| --- | --- |
| 网络电台 | 由电脑连接电台并把 MP3 分块送往模组，不经模组独立 4G 获取。左右换台，返回即停。高码率源特别是 320 kbps 可能超过实际 USB 吞吐。 |
| 录音机 | 通过 MIC1 录制最长 15 秒的 WAV。开始会暂停播放，结束后等进度完成。浏览器确认本机存储成功后才请求清理本次临时文件。可先调用 `coastpod.run(mount=True)` 再在录音页选择 TF 备份，需要 /sd/coastpod 目录。只向卡写入新 WAV，不写位置。 |
| 声音地图 | 录音之前可点「附加位置」。GNSS 依赖兼容固件，按硬件手册在 J102 接无源 GNSS 天线，空旷处等待定位。没有有效定位则不打点。坐标与录音存入浏览器。删除仅影响本机，TF 副本保留。 |
| 体感控制 | 按手册将 S502 切至模组侧。默认 I²C 0，可传 bus_id。只在发现 0x18 或 0x19 地址、标识为 0x33 后配置 LIS2DH12，关闭时恢复所保存的控制寄存器。横甩切歌，翻面暂停，双击收藏。方向和灵敏度仍需实测。 |
| 电子宠物 | 听歌、喂食、抚摸可累积经验。状态由浏览器记录。 |

断线后录音最长约 15 秒自动停止。定位与体感在停止轮询约 6 秒后关闭。若丢失了传输确认，可在板端服务仍运行的情况下重连，从录音页重试保存。TF 写入失败可取消备份后重试。本机已存储的相同文件不会重复入库。模组断电或退出脚本后未确认的录音可能留在模组，程序不会扫描或批量删除既有文件。

## QuecPython

仅在已运行 QuecPython 的 EC200U 上使用。通过兼容的文件管理工具将压缩包内 usr/coastpod.py 和 usr/coastio.py 上传至 /usr/ 同名位置。源码目录中的相同文件在 quecpython/ 下。保留原有启动文件。用 REPL 执行以下代码即可进入 USB 控制模式。

```python
from usr import coastpod
coastpod.run()
```

这会把支持的 UART3 用作 USB CDC 数据通道。关闭原先打开端口的终端，再用控制页连接同一个 USB CDC 口。无需 TF 卡。普通断开保留控制服务，选择「退出板端程序并返回 REPL」会释放 UART3。串流持续 8 秒无命令时会停止。不同版本固件的 UART3 复用和音频组件可能不同。

### 脱离电脑播放

把压缩包内 `TF/coastpod/` 整个目录复制到 FAT32 卡根目录。插入 SD1。程序只尝试 SDIO 挂载与读取，不格式化卡。用 REPL 执行以下代码即可顺序播放一次。

```python
from usr import coastpod
coastpod.run(control=False)
```

如需脱离电脑用体感控制 TF 播放，确认 S502 及传感器连接后执行下列代码。左右甩动循环切歌，翻面暂停，双击暂停或继续。此模式中双击没有收藏功能。

~~~python
from usr import coastpod
coastpod.run(control=False, gestures=True)
~~~

不会自动安装开机脚本。内置音频是 16 kHz、单声道、32 kbps MPEG-2 Layer III，关闭比特储存器。每帧 144 字节、36 毫秒。TF 卡路径依赖这种固定格式与文件名，不能直接替换成任意码率的 MP3。USB 串流可读取普通 MP3，变码率和带比特储存器的歌曲跳转时可能短暂失真。

### STM32 NUCLEO 配套屏板

三层套件请先阅读 [小屏点亮测试](nucleo/README.md)。如果底板是 NUCLEO-F413ZH，顶部是 1.8 英寸 ST7735 TFT Shield，可用底板的 USB ST-LINK 临时运行打包的 SRAM 程序。测试中断当前 STM32 程序，但不刷写 Flash。上电复位后恢复底板原程序。预期先显示色条，再显示封面。显示测试不调用扬声器、麦克风或模组。没有证据表明单凭 QYF0343UI 可以识别这块屏的控制器。

浏览器 GUI 和 STM32 屏幕演示分别运行。加载器的 `--demo` 模式会循环显示封面和 19 句定时歌词，`--run` 停在静态封面。当前未将 J401 的播放进度自动转发到 STM32。MicroPython 局部刷新接口与 SRAM 运行方法详见上述说明。模拟测试可用 Python 的 unicorn 2.1.4 执行编译好的 ARM 程序，并从 GPIO 时序重建屏幕图像。

### 可选 EC200U 外接屏

上传 `usr/coastlcd.py` 并复制 TF 卡资源。屏幕由调用方按实际控制器和接线完成初始化。把已有的、逻辑分辨率为 320 × 240 的 `machine.LCD` 对象传给播放器，例如 `coastpod.run(control=False, lcd=lcd)` 或 `coastpod.run(lcd=lcd)`。板卡手册未给出专用屏的接线和初始化序列，程序不会设置未知 GPIO。

屏幕使用大端 RGB565，单次写入最多 8 行、5120 字节。三首内置曲有打包封面，《沿海公路》有 19 句同步歌词。额外 USB 曲目在板端显示通用封面，曲目原图及可用歌词保留在电脑界面。LCD.png 是模拟 LCD 输出缓冲区的解码结果。

## 复现测试与构建

以下命令用于 CoastPod 源码目录。预构建包不用重新编译。临时加载 STM32 程序仍需 pyOCD。

```sh
python3 -B -m unittest discover -s ec200u/tests -v
node --test ec200u/tests/bridge.test.js
python3 ec200u/build.py --encode --kit
node ec200u/tests/browser.cjs
node ec200u/tests/apps.cjs
```

构建需要 Python 3 和带 libmp3lame 的 FFmpeg。浏览器测试与可选的 `node ec200u/display/pack.cjs` 依赖 Playwright 和桌面 Chrome。更换内置封面或时间轴时，先重新生成显示资源，再构建压缩包。模拟测试覆盖板上文件和音频 API、串口分片、拒绝错误模组、文件校验、取消传输、音量、歌词跳转及 LCD 局部刷新。实机仍需验证音频路由、持续吞吐、延迟和屏幕初始化。

曲目及许可详见 CREDITS.md（源码中为上级 PLAYER.md）。硬件 HTML 中《Summer breeze》使用 24 kbps 的 501,768 字节版本，以适配此次实测的 UFS 容量。TF 卡仍用固定 32 kbps。部署包中的三首音频已由源文件转码，示范片段取自《沿海公路》。其他歌曲的授权以原站为准。

## 移远接口资料

- [EC200U 音频应用说明 §2.3](https://quectel.com/content/uploads/2024/02/Quectel_EC200UEG915U_Series_Audio_Application_Note_V1.2.pdf)
- [EC200U 文件接口应用说明 §2.3](https://quectel.com/content/uploads/2024/02/Quectel_EC200UEG91xU_Series_FILE_Application_Note_V1.4.pdf)
- [QuecPython Audio](https://developer.quectel.com/doc/quecpython/API_reference/zh/medialib/audio.Audio.html) · [SDIO 文件系统](https://developer.quectel.com/doc/quecpython/API_reference/zh/stdlib/uos.html) · [UART](https://developer.quectel.com/doc/quecpython/API_reference/zh/peripherals/machine.UART.html) · [LCD](https://developer.quectel.com/doc/quecpython/API_reference/zh/peripherals/machine.LCD.html)

- [QuecPython 录音](https://developer.quectel.com/doc/quecpython/API_reference/zh/medialib/audio.Record.html) · [GNSS](https://developer.quectel.com/doc/quecpython/API_reference/zh/gnsslib/quecgnss.html) · [I²C](https://developer.quectel.com/doc/quecpython/API_reference/en/peripherals/machine.I2C.html) · [LIS2DH12 数据手册](https://www.st.com/resource/en/datasheet/lis2dh12.pdf)
- [移远 USB 接口映射](https://forumschinese.quectel.com/uploads/short-url/xpMd7lXBklBDV0FgQfqeWC4a3kw.pdf#page=13) · [Chrome WebUSB](https://developer.chrome.com/docs/capabilities/usb)
