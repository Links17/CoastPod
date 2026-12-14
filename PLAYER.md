# CoastPod 随身听

从 [GitHub Releases](https://github.com/Links17/CoastPod/releases/tag/v0.1.0-alpha.1) 下载并用浏览器打开 **CoastPod.html** 即可播放。它包含三首内置曲目、封面、中文示范曲的时间轴和全部运行代码。也可以从源码目录直接打开 index.html。两种方式均无需安装依赖或配置密钥。

## 操作

- 点击轮底部播放或暂停，左右两侧切歌，沿圆环滑动或滚动鼠标滚轮调音量。部分移动设备仅允许用系统音量键调整音量。
- 点击 MENU 打开菜单，旋转选择，中键确认。播放页按中键可打开或收起完整歌词。点击封面可放大，点带时间的歌词可跳转。
- 键盘可用空格、左右方向键、上下方向键、Enter 和 Esc。页面右下角有操作指南。机身支持银白、石墨黑、海盐蓝和樱花粉。
- 打开「音乐库 → 开放曲库」搜索。点击曲目立即播放，点击加号加入列表。曲目旁的时长和授权标记分别链接到原站和许可页面。
- 导入本地歌曲时可同时选择同名封面和 LRC 歌词，例如《海风》的三个文件可以命名为 `海风.mp3`、`海风.jpg`、`海风.lrc`。也可单独导入封面或歌词，应用到当前曲目。支持读取常见音频标签、内嵌封面和普通歌词。无时间戳的歌词可手动滚动阅读。

## 从 MENU 打开五个工具

- **网络电台**。点收听或按中键连接 Radio Paradise、FIP、Nightride 的公开 MP3 直播。左右键换台，播放中转动点击轮调音量，返回时断开。节目归各台和权利人所有，未打包直播内容。网络质量、跨域策略及服务可用性会影响播放。
- **录音机**。按中键开始，再按一次保存，每段最多 15 秒。浏览器版使用系统麦克风，需授权。录音前可单独点「附加位置」，等到「已定位」后录制。定位默认关闭，结束录音或离开时取消。未取得定位也能保存。
- **声音地图**。在离线底图上选择标记，或按左右键浏览所有录音。可回放、导出音频和删除。没有坐标的录音仅显示时间。地图底图取自 [Natural Earth](https://www.naturalearthdata.com/) 的 [world-atlas 陆地轮廓](https://github.com/topojson/world-atlas)。不请求地图服务，不上传音频或坐标。系统定位服务可能需要联网。
- **体感控制**。显式开启后，左右甩动切歌，翻面暂停，双击收藏歌曲。体感在切换页面后继续工作，回到体感页可关闭。浏览器版需要有运动传感器的设备和相应权限。电脑上可以点四个动作按钮体验效果。手势不会触发录音和定位。
- **电子宠物**。播放歌曲和收听电台每累计 30 秒为橘子增加 3 点经验。中键摸摸它，点「喂小鱼」恢复饱腹值。经验、等级和饱腹值保存在当前浏览器。

录音与附加位置保存在当前浏览器 IndexedDB 中。浏览器版和 EC200U 版使用不同的录音库。浏览器隐私模式、切换浏览器或页面来源、清除数据都可能导致录音无法找回，重要录音请及时导出。导出的音频不含应用附加的坐标。浏览器录音格式由 MediaRecorder 决定。请在支持麦克风权限的浏览器中通过本地文件、localhost 或 HTTPS 打开。

## 曲目与来源

- 《沿海公路》是本项目的原创中文念白和电子伴奏，署名“蓝色时刻”为演示艺名。配音使用 [MeloTTS](https://github.com/myshell-ai/MeloTTS) 的中文合成语音。封面为 AI 原创插画。手动编辑 assets/coast.lrc 后运行 `python3 build.py`，即可同步更新歌词和单文件版。
- [Summer breeze (feat. Dia Yiannopoulou)](https://www.jamendo.com/track/1657249) — zero-project，未改动的 Jamendo 录音。按 [Openverse 的该条目](https://api.openverse.org/v1/audio/68d7c4c7-6ca7-4558-aef0-0483831851b4/) 标注 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。[音乐人官网](https://www.zero-project.gr/music/singles/summer-breeze/) 另列 CC BY 4.0。
- [Night Palette Reprise](https://www.jamendo.com/track/556536) — Peter Rudenko，专辑 15 Etudes，未改动的 Jamendo 录音。按 [Openverse 的该条目](https://api.openverse.org/v1/audio/df54255a-fe35-4b9f-91fe-1eb4519e918c/) 标注 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。另见 [Free Music Archive 曲目页](https://freemusicarchive.org/index.php/music/Peter_Rudenko/15_Etudes/14_-_Peter_Rudenko_-_Night_Palette_Reprise/)。
- 后两首的专辑缩略图由 Openverse 提供，原始作品归相应创作者所有。播放器使用 [jsmediatags](https://github.com/aadsm/jsmediatags)，许可全文随附于 vendor/jsmediatags-LICENSE.txt 和单文件版。

## 联网与本地数据

内置曲目和本地导入均可离线使用，不上传本地文件。浏览器会记住外观、音量、内置收藏和收藏的在线曲目信息。本地导入的文件与临时播放队列只在当前页面有效。

开放曲库向 [Openverse](https://docs.openverse.org/api/reference/search_algorithm.html) 提交搜索关键词，筛选 CC0、CC BY 和 CC BY-SA 音乐，音频与封面来自上游站点。在线声乐曲目会按曲名和作者向 [LRCLIB](https://lrclib.net/docs) 查询歌词，并核对时长。若无匹配项，可导入自有 LRC。搜索、播放和歌词可用性取决于网络及上游内容。

此页面使用浏览器音频。EC200U 硬件控制页和板端程序见 [接板说明](ec200u/README.md)。硬件版已通过 EC200U 实机 USB 临时文件往返测试。音频输出、屏幕和传感器的验证状态见接板说明。
