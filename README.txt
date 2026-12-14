Endfield Studio · 华法林本机备份

恢复前请退出 Studio，并先保留一份现有缓存。解压到新文件夹后，将 data/work/warfarin-cache 复制到下方目录中，保留 warfarin-cache 这一层。
~/Library/Application Support/Endfield-Studio/data/work/

如果更改过数据目录，请使用对应的 work 目录。备份只涵盖本机已缓存的数据，索引中未缓存的资源仍需联网。
Endfield-Studio/work/scene-check 和 scene-native 下的两份缓存仅供测试，请与主缓存分开使用。

Endfield-Studio 保存打包时工作树中的源码，包含尚未提交的更改和未被忽略的新文件。下载脚本位于 scripts/research/warfarin_fetch.py。
不含 Git 历史、子模块内容、构建产物、依赖、其他被忽略的工作目录和访达的 .DS_Store。子模块版本及变更清单见 SNAPSHOT.json。
在解压后的本目录运行 shasum -a 256 -c SHA256SUMS 即可校验。
