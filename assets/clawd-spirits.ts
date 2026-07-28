import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'

// Flat visual foundation credited to mmguo's clawd-animation Skill
// (GitHub: lingbog): https://mmguo.dev/clawd/
// This runtime is the separate fan-made Three.js crowd-behavior extension.

type SpiritPhase = 'hidden' | 'appearing' | 'wander' | 'peek' | 'vanishing'
type SpiritExpression = 'normal' | 'squeeze' | 'dizzy'

interface SpiritAgent {
  id: number
  root: THREE.Group
  model: THREE.Object3D
  materials: THREE.Material[]
  glow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>
  mixer: THREE.AnimationMixer
  actions: Record<string, THREE.AnimationAction>
  action: THREE.AnimationAction | null
  phase: SpiritPhase
  age: number
  duration: number
  opacity: number
  speed: number
  target: THREE.Vector3
  personality: number
  eyeBones: THREE.Bone[]
  squeezeBones: THREE.Bone[]
  dizzyBones: THREE.Bone[]
  blinkClock: number
  blinkAge: number
  dizzyAge: number
  dizzyDuration: number
  collisionCooldown: number
  expression: SpiritExpression
}

export interface ClawdSpiritOptions {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
  obstacles: THREE.Box3[]
  count?: number
}

const ORANGE = new THREE.Color(0xcd6e58)
const COLLISION_DISTANCE = 0.19
const smoothstep = (value: number): number => value * value * (3 - 2 * value)

function outBack(value: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * (value - 1) ** 3 + c1 * (value - 1) ** 2
}

function mulberry32(initialSeed: number): () => number {
  let seed = initialSeed
  return () => {
    let value = (seed += 0x6d2b79f5)
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function shortestAngle(from: number, to: number): number {
  let difference = (to - from + Math.PI) % (Math.PI * 2) - Math.PI
  if (difference < -Math.PI) difference += Math.PI * 2
  return difference
}

function makeGlow(): THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(0xed8b68) },
      uOpacity: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform vec3 uColor;
      uniform float uOpacity;
      void main() {
        float radius = length((vUv - 0.5) * 2.0);
        float alpha = (1.0 - smoothstep(0.08, 1.0, radius)) * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  })
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.24), material)
  glow.name = 'clawd-spirit-glow'
  glow.rotation.x = -Math.PI / 2
  glow.position.y = 0.004
  return glow
}

function cloneMaterials(root: THREE.Object3D): THREE.Material[] {
  const materials: THREE.Material[] = []
  root.traverse((object) => {
    const mesh = object as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = false
    mesh.receiveShadow = false
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((item) => item.clone())
      materials.push(...mesh.material)
    } else {
      mesh.material = mesh.material.clone()
      materials.push(mesh.material)
    }
    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const item of meshMaterials) {
      item.transparent = true
      item.depthWrite = false
      item.opacity = 0
      if (item instanceof THREE.MeshStandardMaterial && !/eyes/i.test(item.name)) {
        // Blender's base-colour export passes through colour management and
        // otherwise reads pale pink under the room's bright day preset.
        // The bundled skill palette is authoritative at runtime.
        item.color.copy(ORANGE)
        item.emissive.copy(ORANGE)
        item.emissiveIntensity = 0.3
      }
    }
  })
  return materials
}

function pointBlocked(point: THREE.Vector3, obstacles: THREE.Box3[], margin = 0.08): boolean {
  return obstacles.some((box) => (
    point.x > box.min.x - margin
    && point.x < box.max.x + margin
    && point.z > box.min.z - margin
    && point.z < box.max.z + margin
  ))
}

export class ClawdSpiritCrowd {
  readonly clips: Record<string, THREE.AnimationClip>
  readonly boneCount: number
  readonly depthInPixels: number

  private scene: THREE.Scene
  private camera: THREE.Camera
  private source: THREE.Object3D
  private bounds: ClawdSpiritOptions['bounds']
  private obstacles: THREE.Box3[]
  private random = mulberry32(0xc1a0d)
  private agents: SpiritAgent[] = []
  private elapsed = 0
  private collisionEvents = 0

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    source: THREE.Object3D,
    animations: THREE.AnimationClip[],
    options: ClawdSpiritOptions,
  ) {
    this.scene = scene
    this.camera = camera
    this.source = source
    this.bounds = options.bounds
    this.obstacles = options.obstacles
    this.clips = Object.fromEntries(animations.map((clip) => [clip.name, clip]))
    this.depthInPixels = Number(
      source.getObjectByName('ClawdRig')?.userData.depth_in_pixels ?? 0,
    )
    let bones = 0
    source.traverse((object) => {
      if ((object as THREE.Bone).isBone) bones += 1
    })
    this.boneCount = bones
    const count = options.count ?? 16
    for (let index = 0; index < count; index += 1) {
      this.agents.push(this.createAgent(index))
    }
  }

  private randomPoint(): THREE.Vector3 {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const point = new THREE.Vector3(
        THREE.MathUtils.lerp(this.bounds.minX, this.bounds.maxX, this.random()),
        0,
        THREE.MathUtils.lerp(this.bounds.minZ, this.bounds.maxZ, this.random()),
      )
      if (!pointBlocked(point, this.obstacles)) return point
    }
    return new THREE.Vector3(0, 0, 0)
  }

  private createAgent(index: number): SpiritAgent {
    const root = new THREE.Group()
    root.name = `clawd-spirit-${index + 1}`
    const model = cloneSkeleton(this.source)
    const scale = 0.098 + this.random() * 0.022
    model.scale.setScalar(scale)
    const materials = cloneMaterials(model)
    const glow = makeGlow()
    root.add(glow, model)
    root.position.copy(this.randomPoint())
    root.scale.setScalar(0.02)
    root.visible = false
    this.scene.add(root)

    const mixer = new THREE.AnimationMixer(model)
    const actions: Record<string, THREE.AnimationAction> = {}
    for (const [name, clip] of Object.entries(this.clips)) {
      actions[name] = mixer.clipAction(clip)
    }
    // Blender's glTF exporter sanitizes the dots from these bone names.
    const eyeBones = ['eyeL', 'eyeR']
      .map((name) => model.getObjectByName(name))
      .filter((object): object is THREE.Bone => Boolean((object as THREE.Bone)?.isBone))
    const squeezeBones = ['squeezeL', 'squeezeR']
      .map((name) => model.getObjectByName(name))
      .filter((object): object is THREE.Bone => Boolean((object as THREE.Bone)?.isBone))
    const dizzyBones = ['dizzyL', 'dizzyR']
      .map((name) => model.getObjectByName(name))
      .filter((object): object is THREE.Bone => Boolean((object as THREE.Bone)?.isBone))
    const agent: SpiritAgent = {
      id: index + 1,
      root,
      model,
      materials,
      glow,
      mixer,
      actions,
      action: null,
      phase: 'hidden',
      age: 0,
      duration: 0.35 + index * 0.2 + this.random() * 2.4,
      opacity: 0,
      speed: 0.12 + this.random() * 0.11,
      target: this.randomPoint(),
      personality: this.random(),
      eyeBones,
      squeezeBones,
      dizzyBones,
      blinkClock: 0.45 + this.random() * 3.4,
      blinkAge: -1,
      dizzyAge: -1,
      dizzyDuration: 0,
      collisionCooldown: 0,
      expression: 'normal',
    }
    this.applyExpression(agent, 'normal')
    this.play(agent, 'idle', 0)
    return agent
  }

  private play(agent: SpiritAgent, name: string, fade = 0.18, once = false): void {
    const next = agent.actions[name]
    if (!next || agent.action === next) return
    next.enabled = true
    next.reset()
    next.setEffectiveTimeScale(0.88 + agent.personality * 0.3)
    next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, once ? 1 : Infinity)
    next.clampWhenFinished = once
    if (agent.action && fade > 0) agent.action.crossFadeTo(next, fade, false)
    next.play()
    agent.action = next
  }

  private setPhase(agent: SpiritAgent, phase: SpiritPhase, duration: number): void {
    agent.phase = phase
    agent.age = 0
    agent.duration = duration
    if (phase === 'appearing') {
      agent.root.visible = true
      agent.root.position.copy(this.randomPoint())
      agent.target.copy(this.randomPoint())
      this.play(agent, 'idle', 0.1)
    } else if (phase === 'wander') {
      agent.target.copy(this.randomPoint())
      this.play(agent, 'scuttle')
    } else if (phase === 'peek') {
      this.play(agent, 'peek')
    } else if (phase === 'vanishing') {
      this.play(agent, 'vanish', 0.14, true)
    } else if (phase === 'hidden') {
      agent.root.visible = false
      this.setOpacity(agent, 0)
    }
  }

  private setOpacity(agent: SpiritAgent, value: number): void {
    agent.opacity = THREE.MathUtils.clamp(value, 0, 1)
    const pulse = 0.88 + Math.sin(this.elapsed * 2.1 + agent.id) * 0.06
    for (const material of agent.materials) {
      material.opacity = agent.opacity * (/eyes/i.test(material.name) ? 0.92 : pulse)
    }
    agent.glow.material.uniforms.uOpacity.value =
      agent.opacity * (0.18 + agent.personality * 0.07)
  }

  private faceCamera(agent: SpiritAgent, dt: number): void {
    const direction = this.camera.position.clone().sub(agent.root.position)
    const desired = Math.atan2(direction.x, direction.z)
    agent.root.rotation.y += shortestAngle(agent.root.rotation.y, desired) * Math.min(1, dt * 9)
  }

  private applyExpression(agent: SpiritAgent, expression: SpiritExpression): void {
    const tiny = 0.0001
    for (const bone of agent.eyeBones) bone.scale.setScalar(expression === 'normal' ? 1 : tiny)
    for (const bone of agent.squeezeBones) {
      bone.scale.setScalar(expression === 'squeeze' ? 1 : tiny)
    }
    for (const bone of agent.dizzyBones) {
      bone.scale.setScalar(expression === 'dizzy' ? 1 : tiny)
    }
    agent.expression = expression
  }

  private triggerDizzy(agent: SpiritAgent): void {
    if (agent.collisionCooldown > 0 || agent.dizzyAge >= 0 || agent.phase === 'hidden') return
    agent.dizzyAge = 0
    agent.dizzyDuration = 1.15 + this.random() * 0.65
    agent.blinkAge = -1
    agent.blinkClock = 1.3 + this.random() * 2.2
    this.applyExpression(agent, 'dizzy')
  }

  private updateExpression(agent: SpiritAgent, dt: number): void {
    agent.collisionCooldown = Math.max(0, agent.collisionCooldown - dt)
    if (agent.phase === 'hidden') {
      agent.model.rotation.z = 0
      this.applyExpression(agent, 'normal')
      return
    }
    if (agent.dizzyAge >= 0) {
      agent.dizzyAge += dt
      const progress = THREE.MathUtils.clamp(agent.dizzyAge / agent.dizzyDuration, 0, 1)
      this.applyExpression(agent, 'dizzy')
      agent.model.rotation.z =
        Math.sin(agent.dizzyAge * 18 + agent.personality * 4) * 0.085 * (1 - progress)
      if (progress >= 1) {
        agent.dizzyAge = -1
        agent.collisionCooldown = 1.2 + this.random() * 1.8
        agent.model.rotation.z = 0
        this.applyExpression(agent, 'normal')
      }
      return
    }
    agent.model.rotation.z = 0
    if (agent.blinkAge >= 0) {
      agent.blinkAge += dt
      this.applyExpression(agent, 'squeeze')
      if (agent.blinkAge >= 0.24) {
        agent.blinkAge = -1
        agent.blinkClock = 1.8 + this.random() * 5.2
        this.applyExpression(agent, 'normal')
      }
      return
    }
    agent.blinkClock -= dt
    if (agent.blinkClock <= 0) {
      agent.blinkAge = 0
      this.applyExpression(agent, 'squeeze')
      return
    }
    this.applyExpression(agent, 'normal')
  }

  private resolveAgentCollisions(): void {
    const active = this.agents.filter((agent) => (
      agent.root.visible
      && agent.opacity > 0.35
      && agent.phase !== 'vanishing'
    ))
    for (let leftIndex = 0; leftIndex < active.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < active.length; rightIndex += 1) {
        const left = active[leftIndex]
        const right = active[rightIndex]
        const offsetX = right.root.position.x - left.root.position.x
        const offsetZ = right.root.position.z - left.root.position.z
        const distance = Math.hypot(offsetX, offsetZ)
        if (distance >= COLLISION_DISTANCE) continue

        if (
          (left.collisionCooldown <= 0 && left.dizzyAge < 0)
          || (right.collisionCooldown <= 0 && right.dizzyAge < 0)
        ) {
          this.collisionEvents += 1
        }
        this.triggerDizzy(left)
        this.triggerDizzy(right)

        const angle = distance > 0.0001
          ? Math.atan2(offsetZ, offsetX)
          : this.random() * Math.PI * 2
        const overlap = (COLLISION_DISTANCE - distance) * 0.52
        const pushX = Math.cos(angle) * overlap
        const pushZ = Math.sin(angle) * overlap
        const leftNext = left.root.position.clone()
        leftNext.x -= pushX
        leftNext.z -= pushZ
        const rightNext = right.root.position.clone()
        rightNext.x += pushX
        rightNext.z += pushZ
        if (!pointBlocked(leftNext, this.obstacles)) left.root.position.copy(leftNext)
        if (!pointBlocked(rightNext, this.obstacles)) right.root.position.copy(rightNext)
        left.target.copy(this.randomPoint())
        right.target.copy(this.randomPoint())
      }
    }
  }

  private move(agent: SpiritAgent, dt: number): void {
    const direction = agent.target.clone().sub(agent.root.position)
    direction.y = 0
    const distance = direction.length()
    if (distance < 0.06) {
      agent.target.copy(this.randomPoint())
      return
    }
    direction.normalize()
    const travel = Math.min(distance, agent.speed * dt)
    const next = agent.root.position.clone().addScaledVector(direction, travel)
    if (pointBlocked(next, this.obstacles)) {
      agent.target.copy(this.randomPoint())
      return
    }
    agent.root.position.copy(next)
  }

  private updateAgent(agent: SpiritAgent, dt: number): void {
    agent.age += dt
    if (agent.phase !== 'hidden') {
      agent.mixer.update(dt)
      this.faceCamera(agent, dt)
    }
    this.updateExpression(agent, dt)
    if (agent.phase === 'hidden') {
      if (agent.age >= agent.duration) {
        this.setPhase(agent, 'appearing', 0.65 + this.random() * 0.34)
      }
      return
    }
    if (agent.phase === 'appearing') {
      const progress = THREE.MathUtils.clamp(agent.age / agent.duration, 0, 1)
      this.setOpacity(agent, smoothstep(progress))
      agent.root.scale.setScalar(Math.max(0.02, outBack(progress)))
      if (progress >= 1) this.setPhase(agent, 'wander', 5 + this.random() * 8)
      return
    }
    if (agent.phase === 'wander') {
      this.move(agent, dt)
      this.setOpacity(agent, 0.8 + Math.sin(this.elapsed * 1.7 + agent.id) * 0.08)
      agent.root.scale.setScalar(1)
      if (agent.age >= agent.duration) {
        if (this.random() < 0.48) this.setPhase(agent, 'peek', 2.65)
        else this.setPhase(agent, 'vanishing', 1.05)
      }
      return
    }
    if (agent.phase === 'peek') {
      this.setOpacity(agent, 0.9)
      if (agent.age >= agent.duration) {
        if (this.random() < 0.58) this.setPhase(agent, 'wander', 4 + this.random() * 5)
        else this.setPhase(agent, 'vanishing', 1.05)
      }
      return
    }
    const progress = THREE.MathUtils.clamp(agent.age / agent.duration, 0, 1)
    this.setOpacity(agent, 1 - smoothstep(progress))
    if (progress >= 1) this.setPhase(agent, 'hidden', 1.6 + this.random() * 6.2)
  }

  update(dt: number): void {
    const safeDt = Math.min(dt, 0.05)
    this.elapsed += safeDt
    for (const agent of this.agents) this.updateAgent(agent, safeDt)
    this.resolveAgentCollisions()
  }

  summonAll(): void {
    this.agents.forEach((agent, index) => {
      if (agent.phase === 'hidden' || agent.phase === 'vanishing') {
        this.setPhase(agent, 'appearing', 0.7 + this.random() * 0.25)
        agent.age = -index * 0.025
      } else {
        this.setPhase(agent, 'peek', 2.65)
      }
      agent.dizzyAge = -1
      agent.collisionCooldown = 0
      agent.model.rotation.z = 0
      agent.blinkAge = -1
      agent.blinkClock = 0.55 + index * 0.045
      this.applyExpression(agent, 'normal')
    })
  }

  squeezeEyes(): void {
    for (const agent of this.agents) {
      if (!agent.root.visible) continue
      agent.dizzyAge = -1
      agent.collisionCooldown = 0.5
      agent.blinkAge = 0
      this.applyExpression(agent, 'squeeze')
    }
  }

  dizzyEyes(): void {
    for (const agent of this.agents) {
      if (!agent.root.visible) continue
      agent.dizzyAge = -1
      agent.collisionCooldown = 0
      this.triggerDizzy(agent)
    }
  }

  state(): object {
    const visible = this.agents.filter((agent) => (
      agent.root.visible && agent.opacity > 0.12
    ))
    return {
      assetStatus: 'ready',
      total: this.agents.length,
      visible: visible.length,
      bones: this.boneCount,
      depthInPixels: this.depthInPixels,
      eyeBones: this.agents[0]?.eyeBones.length ?? 0,
      squeezeBones: this.agents[0]?.squeezeBones.length ?? 0,
      dizzyBones: this.agents[0]?.dizzyBones.length ?? 0,
      animations: Object.keys(this.clips),
      blinking: visible.filter((agent) => agent.expression === 'squeeze').length,
      squeezing: visible.filter((agent) => agent.expression === 'squeeze').length,
      dizzy: visible.filter((agent) => agent.expression === 'dizzy').length,
      collisionDistance: COLLISION_DISTANCE,
      collisionEvents: this.collisionEvents,
      agents: visible.map((agent) => ({
        id: agent.id,
        phase: agent.phase,
        position: [
          Number(agent.root.position.x.toFixed(3)),
          Number(agent.root.position.z.toFixed(3)),
        ],
        opacity: Number(agent.opacity.toFixed(2)),
        expression: agent.expression,
        blinking: agent.expression === 'squeeze',
      })),
    }
  }
}

export async function loadClawdSpirits(
  scene: THREE.Scene,
  camera: THREE.Camera,
  options: ClawdSpiritOptions,
): Promise<ClawdSpiritCrowd> {
  const gltf = await new GLTFLoader().loadAsync('/models/clawd/clawd-rigged.glb')
  return new ClawdSpiritCrowd(scene, camera, gltf.scene, gltf.animations, options)
}
