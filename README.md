# 会走路的 Clawd

一个非官方同人 Three.js / Agent Skill：把一只或多只带骨骼的像素 Clawd
接入已有场景，让它们散步、探头、时隐时现、挤眼，并在彼此相撞时晕眩。

它只包含角色素材与通用运行代码，不包含示例房间、家具、灯光或私人项目
内容。

## 功能

- 一只或多只 Clawd；`count: 1` 就是一只陪伴型角色。
- `idle`、`scuttle`、`peek`、`vanish` 四组 GLB 动画。
- 方眼、`><` 挤眼和两边反向旋转的蚊香眼。
- 随机散步、出现/消失、面向镜头和障碍物避让。
- 多只相撞时弹开、摇晃、晕眩并恢复。
- Blender 程序化生成器，可重新构建模型、骨骼与动画。

## 仓库内容

```text
.
├── SKILL.md
├── assets/
│   ├── clawd-rigged.glb
│   └── clawd-spirits.ts
└── scripts/
    └── create-clawd-rig.py
```

## 作为 Agent Skill 安装

```bash
git clone https://github.com/Qizhan7/walking-clawd.git \
  ~/.agents/skills/clawd-spirit-crowd
```

安装后，告诉 Agent 目标 Three.js 项目和希望加入一只还是多只 Clawd。
具体接入、适配与验证步骤见 [`SKILL.md`](./SKILL.md)。

## 手动接入 Three.js

仓库本身可先做一次类型检查：

```bash
npm install
npm run typecheck
```

1. 把 `assets/clawd-rigged.glb` 放到项目的
   `public/models/clawd/clawd-rigged.glb`。
2. 把 `assets/clawd-spirits.ts` 复制到源码目录。
3. 确保项目已经安装 `three`。
4. 在渲染循环里调用 `update(deltaSeconds)`。

```ts
const clawd = await loadClawdSpirits(scene, camera, {
  bounds: { minX: -2, maxX: 2, minZ: -2, maxZ: 2 },
  obstacles: [],
  count: 1,
})

clawd.update(deltaSeconds)
```

把 `count` 调高即可生成多只；碰撞晕眩至少需要两只。

## 致谢

感谢 **mmguo（GitHub：`lingbog`）** 创作并分享
[`clawd-animation` Skill](https://mmguo.dev/clawd/)。

本项目的 14×8 平面轮廓、珊瑚色 `#CD6E58`、方眼无嘴造型与原始动画
参考来自该作品。在此基础上，本仓库实现了程序化浅 3D 建模、无缝几何、
骨骼与 GLB 动画，以及 Three.js 单只/群体行为。

## 说明

这是非官方同人实现，并非官方模型或官方品牌合作。请在再分发或改编时保留
上述致谢。本仓库暂未声明开源许可证；用于商业项目或进一步再授权前，请
自行确认角色与原作素材的授权范围。
