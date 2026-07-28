---
name: clawd-spirit-crowd
description: Add one or more unofficial rigged walking Clawd characters to an existing Three.js scene. Use when a user asks to place a single Clawd companion or multiple Clawds in a Three.js, Vite, or WebGL project; preserve a pixel-like silhouette; animate walking, appearing, disappearing, and eye expressions; avoid scene obstacles; or trigger dizzy reactions when multiple Clawds collide.
---

# Walking Clawd

Integrate one Clawd or a group of Clawd characters into the user's existing
Three.js scene. Preserve the scene's camera, lighting, furniture, controls, and
interactions. Create a separate demo only when the user explicitly requests
one.

## Bundled resources

- `assets/clawd-rigged.glb`: rigged model with `idle`, `scuttle`, `peek`, and
  `vanish` clips.
- `assets/clawd-spirits.ts`: reusable Three.js crowd loader and behavior.
- `scripts/create-clawd-rig.py`: Blender generator for rebuilding the GLB.

Copy bundled files into the target project; do not edit the files inside the
installed skill unless the user asks to change the reusable source.

## Visual contract

Keep these traits unless the user provides a new reference:

- Use the coral `#CD6E58`.
- Preserve the thin 14×8 pixel-like silhouette, short four legs, two claws,
  square eyes, and no mouth.
- Keep the body, claws, and legs as continuous pieces without visible voxel
  grid seams.
- Do not add a white sticker border around the character or expressions.
- Use normal square eyes by default.
- Use inward `><` eyes for a squeeze/blink.
- Use two opposite single-direction square spirals for dizziness.
- Keep leg roots buried inside the body so an elevated camera does not reveal
  upper cut surfaces.

## Integration workflow

1. Inspect the target project's entry point, render loop, Three.js version,
   camera, world scale, and existing build/test commands.
2. Confirm that adding the characters to the existing scene is the requested
   outcome. Preserve unrelated scene code and dirty worktree changes.
3. Copy:
   - `assets/clawd-rigged.glb` to
     `public/models/clawd/clawd-rigged.glb`.
   - `assets/clawd-spirits.ts` to an appropriate source path such as
     `src/clawd-spirits.ts`.
4. Import `loadClawdSpirits` from the copied runtime.
5. Build obstacle boxes from the target scene's actual furniture or blocked
   areas. Pass an empty list only when the scene has no obstacles.
6. Create the crowd after the scene and camera exist:

```ts
const clawdCrowd = await loadClawdSpirits(scene, camera, {
  bounds: {
    minX: -2,
    maxX: 2,
    minZ: -2,
    maxZ: 2,
  },
  obstacles,
  count: 1,
})
```

Use `count: 1` for a single walking companion. Raise `count` when the user
wants several characters; for example, `count: 16` creates a roomful. Walking,
appearing, disappearing, peeking, and squeeze-eye behavior all work with one
character. Collision-triggered dizziness requires at least two.

7. Call `clawdCrowd.update(deltaSeconds)` once per animation frame.
8. Expose only interactions that suit the host project. Available methods:
   - `summonAll()` summons the visible crowd.
   - `squeezeEyes()` previews the squeeze expression.
   - `dizzyEyes()` previews the dizzy expression.
   - `state()` returns concise serializable state for testing.
9. Let normal collision handling trigger recoil, wobble, and dizzy eyes
   automatically. Do not substitute random dizziness for collision behavior.

## Adaptation guidance

- Derive movement bounds and obstacle boxes from the host scene rather than
  hard-coding coordinates from another project.
- Match scale to the host world. The bundled runtime produces small spirits for
  a room measured in metres; adjust the per-agent scale only when the target
  scene uses a different unit.
- Keep camera-facing rotation when the user wants the readable pixel mascot
  silhouette. Relax it only when the user prefers free 3D turning.
- Preserve the bundled model path or update the loader path and copied asset
  together.
- Rebuild the GLB with Blender only when geometry, rigging, colour, depth, or
  expression shapes need to change. The generator outputs to its configured
  `OUTPUT` path.

## Verification

After integration:

1. Run the target project's production build.
2. Open the real scene and inspect a wide view plus a close view.
3. Verify that at least one full walk cycle completes.
4. Verify normal eyes, `><` squeeze eyes, and opposite-winding dizzy eyes.
5. Place at least three agents within collision distance and verify:
   collision event → dizzy expressions → recoil/wobble → recovery.
6. Check that characters stay inside bounds and avoid supplied obstacles.
7. Inspect from an elevated angle and confirm that leg top cut surfaces remain
   hidden.
8. Review browser console errors and rerun existing interaction regressions
   affected by the integration.

Report the final asset path, integration path, build result, behavioral checks,
and any host-scene assumptions.

## Credits

The flat Clawd visual foundation comes from mmguo's `clawd-animation` Skill
(GitHub: `lingbog`):

- Original Skill page: https://mmguo.dev/clawd/
- Source repository: https://github.com/lingbog/clawd-animation-skill

Credit that work for the 14×8 pixel silhouette, coral `#CD6E58` palette,
square-eye/no-mouth identity, and the original flat animation reference.

This package's procedural Blender conversion, shallow 3D geometry, rig, four
GLB animation clips, borderless expression geometry, and Three.js crowd,
collision, appearing, and disappearing behavior are a separate fan-made
extension built from that visual foundation.

Keep this credit section when redistributing or adapting the Skill.

## Sharing note

Describe the bundled character as an unofficial fan-made 3D interpretation,
not an official model or official brand collaboration.
