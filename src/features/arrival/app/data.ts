/* ============================================================
   data · world, factions, universes, copy
   ============================================================ */

export const PLANET_TYPES = [
  {
    id: 'verdant',
    name: '苍翠',
    en: 'VERDANT',
    code: 'M-01',
    desc: '海洋与陆棚交错，大气环流稳定。适合长期定居，也适合从农业开始搭建第一条产业链。',
    tags: ['宜居', '有机圈', '温和'],
    mods: { food: 10, hab: 12, ore: -4 },
    mode: 0,
    colors: {
      ocean: '#0f3540',
      land: '#4f7a4b',
      high: '#b39a66',
      ice: '#d6e2dc',
      cloud: '#dfe9e4',
      atmo: '#7fcbb8',
      ring: '#b99a6a'
    },
    seed: 1.7
  },
  {
    id: 'pelagic',
    name: '蔚蓝',
    en: 'PELAGIC',
    code: 'O-02',
    desc: '全球性海洋覆盖，岛链提供稀缺的陆地。生物圈丰度极高，科研与食物产出突出。',
    tags: ['海洋', '生物', '孤立'],
    mods: { science: 8, food: 6, build: -6 },
    mode: 0,
    colors: {
      ocean: '#123d63',
      land: '#5d8b76',
      high: '#a9c8a8',
      ice: '#e6f3f7',
      cloud: '#e8f5fa',
      atmo: '#8fd4ff',
      ring: '#7fb1c9'
    },
    seed: 4.2
  },
  {
    id: 'arid',
    name: '赤砂',
    en: 'ARID',
    code: 'D-03',
    desc: '强辐射与尘暴塑造的赤色荒原，深层矿脉裸露在地表。昼夜温差是唯一的常数。',
    tags: ['干旱', '矿脉', '温差'],
    mods: { ore: 12, power: 6, food: -8 },
    mode: 0,
    colors: {
      ocean: '#3a241c',
      land: '#b9713e',
      high: '#e3b47c',
      ice: '#f0dcc2',
      cloud: '#e8cdb2',
      atmo: '#ffb877',
      ring: '#b07a4d'
    },
    seed: 7.9
  },
  {
    id: 'cryo',
    name: '冰封',
    en: 'CRYO',
    code: 'I-04',
    desc: '永冻地表之下存在液态海洋，地热孔是唯一暖源。寂静、稳定，适合长周期研究站。',
    tags: ['低温', '地下水', '稳定'],
    mods: { science: 6, ore: 4, power: -6 },
    mode: 2,
    colors: {
      ocean: '#3f6178',
      land: '#a9c4d2',
      high: '#f2fbff',
      ice: '#ffffff',
      cloud: '#eef9ff',
      atmo: '#b7e9ff',
      ring: '#8fb9c9'
    },
    seed: 2.4
  },
  {
    id: 'volcanic',
    name: '熔火',
    en: 'VOLCANIC',
    code: 'V-05',
    desc: '活跃火山带提供近乎无限的地热，也带来持续的地壳风险。这里没有平静的夜晚。',
    tags: ['高热', '地热', '危险'],
    mods: { power: 18, ore: 8, hab: -14 },
    mode: 3,
    colors: {
      ocean: '#1c1214',
      land: '#4a2621',
      high: '#a64a2d',
      ice: '#6b3a2c',
      cloud: '#3b2828',
      atmo: '#ff8a58',
      ring: '#8c4430'
    },
    seed: 5.6
  },
  {
    id: 'gas',
    name: '气态',
    en: 'GAS GIANT',
    code: 'G-06',
    desc: '没有固体表面。轨道浮空城与气体采集站是唯一落脚点，燃料与能源储备惊人。',
    tags: ['气态', '浮空', '燃料'],
    mods: { power: 10, fuel: 14, build: -10 },
    mode: 1,
    colors: {
      ocean: '#6a5544',
      land: '#c8a475',
      high: '#e6cba2',
      ice: '#f1e2c8',
      cloud: '#d9c2a0',
      atmo: '#ffd39a',
      ring: '#c3a274'
    },
    seed: 3.1
  },
  {
    id: 'crystal',
    name: '晶簇',
    en: 'CRYSTALLINE',
    code: 'X-07',
    desc: '巨型晶簇贯穿地壳，储存异常电磁能。仪器在这里会给出双倍的读数，也会给出双倍的噪声。',
    tags: ['晶体', '能量', '异常'],
    mods: { science: 12, power: 8, food: -12 },
    mode: 4,
    colors: {
      ocean: '#241a3c',
      land: '#6c55a8',
      high: '#bdf0ff',
      ice: '#d8c9ff',
      cloud: '#cdbcff',
      atmo: '#a894ff',
      ring: '#8f7bd6'
    },
    seed: 8.3
  },
  {
    id: 'relic',
    name: '遗迹',
    en: 'RELIC',
    code: 'R-08',
    desc: '前文明的环形构造仍在地表运行。信号未被破译，轨道上偶有不明灯光亮起。',
    tags: ['遗迹', '信号', '未知'],
    mods: { science: 14, ore: 6, hab: -10 },
    mode: 5,
    colors: {
      ocean: '#1d2126',
      land: '#6f6d66',
      high: '#c8c2ae',
      ice: '#a8adb2',
      cloud: '#8f959c',
      atmo: '#92d6d9',
      ring: '#9c9482'
    },
    seed: 6.4
  }
]

export const GALAXIES = [
  {
    id: 'orion',
    name: '猎户旋臂',
    en: 'ORION ARM',
    code: 'G-01',
    color: '#e0a061',
    desc: '年轻恒星密集，航线成熟，资源分布均衡。',
    risk: 2,
    systems: [
      { id: 'solaris', name: '索拉里斯', code: 'S-01', note: '黄矮星 · 三颗岩质行星' },
      { id: 'anvil', name: '铁砧', code: 'S-02', note: '富金属 · 工业带密集' },
      { id: 'longnight', name: '长夜', code: 'S-03', note: '红矮星 · 潮汐锁定' }
    ]
  },
  {
    id: 'perseus',
    name: '英仙裂隙',
    en: 'PERSEUS RIFT',
    code: 'G-02',
    color: '#8adbe6',
    desc: '暗尘遮蔽的裂隙带，异常读数与科研价值极高。',
    risk: 4,
    systems: [
      { id: 'echo', name: '回声', code: 'S-04', note: '脉冲星 · 强辐射' },
      { id: 'mare', name: '静海', code: 'S-05', note: '暗物质潮汐 · 低温' },
      { id: 'refraction', name: '折光', code: 'S-06', note: '双星系统 · 轨道复杂' }
    ]
  },
  {
    id: 'cygnus',
    name: '天鹅深渊',
    en: 'CYGNUS ABYSS',
    code: 'G-03',
    color: '#a99ad6',
    desc: '古老遗迹与静默信号，边界之外的边界。',
    risk: 5,
    systems: [
      { id: 'tomb', name: '墓碑', code: 'S-07', note: '白矮星 · 遗迹环带' },
      { id: 'ashen', name: '灰烬', code: 'S-08', note: '超新星残骸 · 尘埃浓密' },
      { id: 'abyss', name: '深渊', code: 'S-09', note: '黑洞候选 · 不可测' }
    ]
  }
]

export const ORBITS = [
  {
    id: 'inner',
    name: '晨昏轨道',
    code: 'P-01',
    dist: '0.41 AU',
    desc: '高温、强光、太阳能充沛',
    mods: { power: 10, ore: -6 }
  },
  {
    id: 'habitable',
    name: '宜居带',
    code: 'P-02',
    dist: '1.02 AU',
    desc: '液态水稳定，大气温和',
    mods: { hab: 10, food: 6 }
  },
  {
    id: 'outer',
    name: '外环',
    code: 'P-03',
    dist: '2.64 AU',
    desc: '冷寂、矿带密集、光照稀薄',
    mods: { ore: 10, power: -8 }
  },
  {
    id: 'fringe',
    name: '边缘',
    code: 'P-04',
    dist: '5.21 AU',
    desc: '轨道不稳，稀有资源与风险并存',
    mods: { rare: 14, risk: 10 }
  }
]

export const FACTIONS = [
  {
    id: 'industry',
    name: '联合工业',
    en: 'UNIFIED INDUSTRIES',
    icon: 'industry',
    desc: '相信秩序来自稳定的生产线。',
    mods: '产能 +6% · 电力 +4%'
  },
  {
    id: 'frontier',
    name: '深空拓荒',
    en: 'DEEP FRONTIER',
    icon: 'compass',
    desc: '边界之外，总还有边界。',
    mods: '探索 +10% · 航速 +5%'
  },
  {
    id: 'council',
    name: '星环议会',
    en: 'ORBITAL COUNCIL',
    icon: 'shield',
    desc: '知识是最耐久的货币。',
    mods: '科研 +8% · 贸易 +4%'
  }
]

export const UNIVERSES = [
  {
    id: 'origin',
    code: 'ORIGIN-01',
    name: '起源',
    en: 'THE ORIGIN',
    status: 'online',
    builtin: true,
    address: 'wss://origin.factory-vue.ts',
    pop: 12,
    cap: 64,
    latency: '18 ms',
    cycle: '03',
    desc: '内置服务器宇宙。长周期稳定世界，适合第一次联机远征。',
    tags: ['内置', '稳定', '长周期']
  },
  {
    id: 'nexus',
    code: 'NEXUS-02',
    name: '星环',
    en: 'THE NEXUS',
    status: 'locked',
    address: 'wss://nexus.factory-vue.ts',
    pop: 48,
    cap: 64,
    latency: '--',
    cycle: '07',
    desc: '高密度工业宇宙。所有产线共享一份全局市场。',
    lock: '需要议会邀请函',
    tags: ['高密度', '市场', '邀请制']
  },
  {
    id: 'echo',
    code: 'ECHO-03',
    name: '回声',
    en: 'THE ECHO',
    status: 'maintenance',
    address: 'wss://echo.factory-vue.ts',
    pop: 0,
    cap: 32,
    latency: '--',
    cycle: '11',
    desc: '镜像宇宙正在执行第 11 周期结算，暂不接收跃迁。',
    lock: '维护中 · 04:12:33',
    tags: ['镜像', '结算中', '周期 11']
  }
]

export const MOD_LABELS = {
  food: '农业',
  hab: '宜居',
  ore: '矿产',
  science: '科研',
  build: '建造',
  power: '能源',
  fuel: '燃料',
  rare: '稀有',
  risk: '风险'
}

export const EVENT_COPY = {
  comet: {
    title: '掠日彗星',
    desc: '一颗长周期彗星穿过内环，离子尾迹将在 42 秒后消散。',
    tone: 'cool',
    icon: 'comet'
  },
  meteor: {
    title: '英仙流星雨',
    desc: '尘埃带进入视野，预计 60 秒内出现 17 次明亮坠入。',
    tone: 'cool',
    icon: 'meteor'
  },
  flare: {
    title: '恒星耀斑',
    desc: '母恒星释放 C 级耀斑，通信阵列已切换至备用频段。',
    tone: '',
    icon: 'flare'
  },
  signal: {
    title: '未知信号',
    desc: '在 1420 MHz 捕获重复脉冲，来源位于星系边缘。',
    tone: 'green',
    icon: 'signal'
  },
  derelict: {
    title: '漂流残骸',
    desc: '一艘无标识货船正以 0.03c 漂移，生命信号为零。',
    tone: '',
    icon: 'ship'
  },
  eclipse: {
    title: '星蚀',
    desc: '一颗无主卫星掠过恒星前方，环境光将短暂下降。',
    tone: 'cool',
    icon: 'eclipse'
  },
  swarm: {
    title: '迁徙舰群',
    desc: '数百个微小跃迁签名正在穿越本星系。',
    tone: 'green',
    icon: 'swarm'
  },
  aurora: {
    title: '深空极光',
    desc: '星风与磁层耦合，背景辐射出现可见极光。',
    tone: 'green',
    icon: 'aurora'
  }
}

export const SAVE_SEED = [
  { name: '曙光前哨', day: 42, planet: '苍翠·索拉里斯 III', planetId: 'verdant', playtime: '18h 24m', mode: 'single' },
  { name: '铁砧计划', day: 118, planet: '赤砂·铁砧 II', planetId: 'arid', playtime: '41h 07m', mode: 'single' },
  { name: '第一次跃迁', day: 7, planet: '苍翠·长夜 I', planetId: 'verdant', playtime: '2h 12m', mode: 'single' }
]

export const DEMO_ACCOUNT = {
  callsign: 'ARCLIGHT',
  email: 'arclight@origin.local',
  password: 'arrival',
  displayName: '弧光',
  faction: 'frontier',
  bio: '从第一座熔炉开始，直到星图尽头。',
  avatar: 'sigil-2',
  homeworld: { galaxy: 1, system: 1, orbit: 3, planet: 'lush' }
}

export const SCENE_LABELS = {
  brand: 'FIRST CONTACT',
  auth: 'ARRIVAL PROTOCOL',
  hub: 'COMMAND DECK',
  universe: 'UNIVERSE ARRAY',
  archive: 'ARCHIVE ARRAY',
  preview: 'COLONY PREVIEW',
  sector: 'HOMEWORLD SECTOR',
  system: 'HOMEWORLD SYSTEM',
  orbit: 'HOMEWORLD ORBIT'
}
