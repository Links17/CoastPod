# CoastPod 小屏点亮测试

适用组合为 NUCLEO-F413ZH 底板、QADP-EC200U 中间板、1.8 英寸 ST7735 TFT Shield。QYF0343UI 这行标记本身无法确认屏幕控制器。不同主控、屏板或自接排线请先核对型号和引脚。

## 接口和预期画面

只在断电时调整叠板和跳线。按套件说明给各层供电。Mac 通过底板的 USB ST-LINK 连接 STM32，位置见 [ST 手册 UM1974 图 13](https://www.st.com/resource/en/user_manual/um1974-stm32-nucleo144-boards-mb1137-stmicroelectronics.pdf#page=35)。同一块底板另一端是 USB OTG。中间板 J401 连接的是 EC200U，J403 连接 CP2105。只看到 Android 或 CP2105 时还不能运行 STM32 点屏测试。

预期先显示红、绿、蓝三条竖带约 1.7 秒，再显示《沿海公路》的封面和「准备播放」。预期图见 [coast160.png](coast160.png)。默认模式停在封面，另有静音歌词演示。程序不启动音频播放、不访问麦克风、不依赖 SIM 卡或 TF 卡。它没有把浏览器播放器和 STM32 实时同步。

## 方案一 · 在 STM32 的 SRAM 临时运行

目录内已附编译好的 coast-sram.bin。无需更换底板固件。使用电脑端 Python 和 pyOCD 0.47.0。以下命令在本目录运行。

~~~sh
python3 -m pip install pyocd==0.47.0
python3 load_sram.py --probe
python3 load_sram.py --check
~~~

第一条检查命令只统计 USB 调试器。第二条依次检查 SWD 调试端口、AP0 和芯片身份，不请求复位、停机或写入目标内存。预期依次显示 `0x2ba01477`、`0x24770011`、`STM32F413/423 (0x463), Cortex-M4 confirmed`。这一步没有发送像素。

如果前两个编号正确，接着在 MEM-AP 阶段出现 `STLink error (5)`，说明调试链路还不能读取主控编号。此时先不要下载。按 [ST 底板手册图 9](https://www.st.com/resource/en/user_manual/um1974-stm32-nucleo144-boards-mb1137-stmicroelectronics.pdf#page=19) 检查 CN4 的两个跳帽是否都在位、CN6 是否空置。只有所有电源都断开后才能调整。不要擦除芯片。套件原程序可能会在底板复位后重启 EC200U，模组的 USB 端口也可能暂时消失。

只有一块目标板接入且显示 ST-LINK count 为 1 时，才能执行下面的指令。运行时会复位 STM32，中断当前程序并覆盖其易失性内存。先保存需要保留的运行状态。加载器检查镜像摘要、入口、芯片系列及内核，分块回读验证，只下载到 SRAM。不会擦写 Flash 或更改启动配置。复位或断电后启动原固件。

~~~sh
python3 load_sram.py --run
~~~

要让显示从封面进入循环的歌词演示，改用以下命令。每次重新运行都会复位主控。

~~~sh
python3 load_sram.py --demo
~~~

这个模式只在底板 SRAM 运行。TIM2 按 16 MHz 复位时钟计时。每 150 毫秒检查一次画面，遇到歌词变化就更新相应区域。第 15 秒左右进入多行歌词，第 32 秒左右回到封面。程序使用内部计时，屏幕显示的播放位置不反映模组解码进度。当前尚未在实物上验收出图。

如需延长观察时间，可用下面两条命令替代 --run。先运行第一条，把红、绿、蓝竖条留在屏幕上。确认色条后再单独运行第二条。第二条核对主控、运行位置和计数器后才切换到封面，不复位。两步之间保持供电。

~~~sh
python3 load_sram.py --bars
python3 load_sram.py --show
~~~

到达 0x43500004 仅表示 CPU 已完成首张封面的像素发送。仍需肉眼确认正确出图。若只看到背光，请说明有没有闪过色带以及是否有偏移、反色或倒置。若完全不亮，先检查底板供电、屏板型号与排针对齐。程序没有猜测独立背光引脚。不要把 .bin 拖进 ST-LINK 磁盘。

需要重新编译时运行 python3 build_sram.py，依赖 arm-none-eabi-gcc、arm-none-eabi-nm 和 arm-none-eabi-objcopy。源码目录上一级的 display/small.cjs 和 display/cues.cjs 分别重建静态图片和 19 条中文歌词，需要 Node、Playwright 和 Chrome。

## 方案二 · 已有 MicroPython 时手动调用

只有底板已有兼容的 MicroPython，且 SPI1 对应 PA5/PA7 时，才使用 coast_tft.py。把该文件和 coast160.bin 放在 STM32 同一工作目录。在 STM32 的 REPL 运行下列代码。

~~~python
import coast_tft
panel = coast_tft.preview()
~~~

若应用需要在 STM32 侧更新歌词和进度，可以使用 coastlcd.py 的 Screen(panel, root) 配合 screen.bin 和 cues.txt。由调用方提供曲目编号、播放毫秒数和总时长。EC200U 端的 AT 文件接口不能执行这些 Python 指令。

## 驱动参数和来源

- [环境监测站](https://forumschinese.quectel.com/t/topic/16929) 及其 [公开硬件实现](https://github.com/peterpanstechland/uniknect-sensor-panel/blob/desktop-station-v2.0-demo/projects/desktop-station/firmware/hardware.c) 对应 PA5 时钟、PA7 数据、PD14 片选、PF12 命令与数据选择。按 128 × 160 原生顺序写入，MADCTL 取 0xC0。列窗口 2–129，行窗口 1–160。横向 160 × 128 的 RGB565 图片在发送时转换扫描方向。
- [鱼缸实板记录](https://forumschinese.quectel.com/t/topic/17007) 提到 SRAM 三色条自检和持续片选。这里的 C 版本使用慢速 GPIO 模拟 SPI，RAMWR 到末字节始终保持 CS 有效。MicroPython 版本使用同步 SPI，分块时保持同一片选。
- [小智语音助手](https://forumschinese.quectel.com/t/topic/16955) 与 [对讲机](https://forumschinese.quectel.com/t/topic/17003) 展示了 STM32 管理显示和按键、EC200U 负责通信的分工。点屏测试不会给 EC200U 发送任何指令。
