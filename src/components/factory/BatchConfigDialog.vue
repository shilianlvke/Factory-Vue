<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <Settings2 class="h-4 w-4 text-primary" />批量配置
          <Badge variant="secondary" class="text-3xs">{{ buildings.length }} 座已选</Badge>
        </DialogTitle>
        <DialogDescription class="text-2xs">
          对选中建筑批量设置配方、矿种、模块，或把第一座建筑的槽位配置复制到同类型建筑。
        </DialogDescription>
      </DialogHeader>

      <div class="max-h-[65vh] space-y-3 overflow-y-auto py-1">
        <!-- 配方 -->
        <section class="rounded-lg border p-2.5">
          <div class="mb-1.5 flex items-center justify-between">
            <span class="text-xs font-medium">批量配方</span>
            <span class="text-3xs text-muted-foreground">{{ compatibleRecipes.length }} 种可用</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            <Select v-model="recipeId" :disabled="compatibleRecipes.length === 0">
              <SelectTrigger class="min-w-0 flex-1">
                <SelectValue :placeholder="compatibleRecipes.length ? '选择配方…' : '选中建筑没有可用配方'" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="recipe in compatibleRecipes" :key="recipe.id" :value="recipe.id">
                  {{ recipe.name }} · {{ recipe.category }}
                </SelectItem>
              </SelectContent>
            </Select>
            <Select v-model="slotMode">
              <SelectTrigger class="w-28">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部槽位</SelectItem>
                <SelectItem value="empty">只填空槽</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" class="h-8 text-2xs" :disabled="!recipeId" @click="applyRecipe">应用</Button>
          </div>
          <p class="mt-1 text-3xs text-muted-foreground">只对配方类别兼容且已解锁的槽位生效，不消耗材料。</p>
        </section>

        <!-- 矿种 -->
        <section v-if="oreOptions.length > 0" class="rounded-lg border p-2.5">
          <div class="mb-1.5 text-xs font-medium">批量矿种</div>
          <div class="flex flex-wrap items-center gap-1.5">
            <Select v-model="ore">
              <SelectTrigger class="min-w-0 flex-1">
                <SelectValue placeholder="选择矿种/流体…" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="item in oreOptions" :key="item" :value="item">{{ MATERIALS[item].name }}</SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" class="h-8 text-2xs" :disabled="!ore" @click="applyOre">应用到采掘槽</Button>
          </div>
        </section>

        <section ref="limitSection" class="flex flex-wrap items-center gap-2 rounded-lg border p-2.5 text-xs">
          <span>库存上限</span>
          <Input v-model="limit" class="h-8 min-w-24 flex-1" placeholder="每种产物，如 5k" />
          <Button size="sm" :disabled="parseOutputLimit(String(limit).trim()) == null" @click="applyLimit">应用上限</Button>
          <Button size="sm" variant="outline" @click="applyOptions({ outputStockLimit: null })">取消限制</Button>
        </section>
        <section v-if="maxCapacity" ref="moduleSection" class="space-y-2 rounded-lg border p-2.5">
          <ModuleSlots :layout="layout" :capacity="maxCapacity" batch @change="value => layout = value" />
          <div class="flex flex-wrap gap-2 text-2xs">
            <span v-for="row in costs" :key="row.id" :class="{ 'text-destructive': row.need > row.stock }">{{ MATERIALS[row.id].name }} 净需 {{ row.need }} / 库存 {{ row.stock }}</span>
          </div>
          <div class="flex flex-wrap gap-2">
            <Button size="sm" @click="applyOptions({ modules: layout })">覆盖模块</Button>
            <Button size="sm" variant="outline" @click="applyOptions({ modules: layout, slotMode: 'empty' })">仅填空格</Button>
            <Button size="sm" variant="outline" @click="layout = []; applyOptions({ modules: [] })">清空模块</Button>
          </div>
        </section>

        <!-- 复制与升级 -->
        <section class="grid gap-2 rounded-lg border p-2.5 sm:grid-cols-2">
          <div>
            <div class="text-xs font-medium">复制首个配置</div>
            <div class="mt-1 flex items-center gap-1.5 text-3xs text-muted-foreground">
              <FactoryIcon v-if="source" :id="source.type" size="sm" />
              <span class="truncate">{{ source ? BUILDINGS[source.type].name : '未选择' }} → 同类型 {{ sameTypeCount }} 座</span>
            </div>
            <div class="mt-2 flex flex-wrap gap-2 text-2xs">
              <label v-for="(label, field) in copyLabels" :key="field" class="flex items-center gap-1">
                <input v-model="copyFields" type="checkbox" :value="field" />{{ label }}
              </label>
            </div>
            <Button size="sm" variant="outline" class="mt-1.5 h-7 text-3xs" :disabled="!sameTypeCount || !copyFields.length" @click="emit('copy', copyFields)">
              <Copy class="h-3 w-3" />复制配置
            </Button>
          </div>
          <div>
            <div class="text-xs font-medium">批量升级</div>
            <div class="mt-1 text-3xs text-muted-foreground">逐座升级选中建筑，材料不足时停止。</div>
            <Button size="sm" variant="outline" class="mt-1.5 h-7 text-3xs" @click="emit('upgrade')">
              <ArrowUpCircle class="h-3 w-3" />批量升级
            </Button>
          </div>
        </section>
      </div>

      <DialogFooter>
        <DialogClose as-child>
          <Button variant="outline" size="sm">关闭</Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
  import { parseOutputLimit } from '@/logic/factory/outputLimit'
  import { computed, nextTick, ref, watch } from 'vue'
  import { ArrowUpCircle, Copy, Settings2 } from 'lucide-vue-next'
  import { Badge } from '@/components/ui/badge'
  import { Button } from '@/components/ui/button'
  import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
  import { Input } from '@/components/ui/input'
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { BUILDINGS } from '@/config/gameConfig'
  import { MATERIALS, MINEABLE } from '@/config/gameConfig'
  import { RECIPES } from '@/config/gameConfig'
  import ModuleSlots from './ModuleSlots.vue'
  import { toast } from 'vue-sonner'
  import { MODULE_ITEMS, moduleCapacity, isOreAllowedForBuilding, isRecipeUnlocked } from '@/logic/factory/engine'
  import type { BuildingInstance, MaterialId, ModuleType, BuildingPasteOptions } from '@/types/factory'

  const store = useFactoryStore()
  const open = defineModel<boolean>('open', { default: false })
  const props = defineProps<{ buildings: BuildingInstance[]; initialSection?: string }>()
  const limitSection = ref<HTMLElement>()
  const moduleSection = ref<HTMLElement>()
  const emit = defineEmits<{
    recipe: [recipeId: string, slotMode: 'all' | 'empty']
    ore: [ore: MaterialId]
    copy: [fields: string[]]
    upgrade: []
  }>()

  const recipeId = ref('')
  const slotMode = ref<'all' | 'empty'>('all')
  const ore = ref('')
  const copyFields = ref(['recipe', 'limit', 'modules', 'fuel'])
  const copyLabels = { recipe: '配方', limit: '库存上限', modules: '模块', fuel: '燃料', enabled: '启停' }
  const limit = ref('')
  const layout = ref<BuildingInstance['modules']>([])
  const maxCapacity = computed(() => Math.max(0, ...props.buildings.map(inst => moduleCapacity(store.factory, inst))))
  const costs = computed(() => (Object.keys(MODULE_ITEMS) as ModuleType[]).map(type => {
    const id = MODULE_ITEMS[type]
    const need = props.buildings.reduce((sum, inst) => {
      const target = layout.value.slice(0, moduleCapacity(store.factory, inst))
      return sum + target.filter(m => m === type).length - inst.modules.filter(m => m === type).length
    }, 0)
    return { id, need: Math.max(0, need), stock: store.factory.stock[id] ?? 0 }
  }))
  async function applyOptions(options: BuildingPasteOptions) {
    if (!source.value) return
    const ids = props.buildings.map(inst => inst.id)
    const result = await store.batchConfigure(ids, source.value.type, [], options)
    if (!result.ok && ['connection_lost', 'upgrade_timeout'].includes(result.reason ?? '')) {
      toast.warning('结果尚未确认，请先查看机器配置')
      return
    }
    if (result.ok && !result.batchConfig) return void toast.info('服务器未返回配置数量')
    const n = result.ok ? result.batchConfig?.buildings ?? 0 : 0
    if (n === ids.length) toast.success(`已设置 ${n} 座机器`)
    else toast.warning(`已设置 ${n} / ${ids.length} 座，请检查兼容性、模块库存和退回空间`)
  }
  function applyLimit() {
    const outputStockLimit = parseOutputLimit(String(limit.value).trim())
    if (outputStockLimit != null) void applyOptions({ outputStockLimit })
  }

  watch(open, value => {
    if (!value) return
    recipeId.value = ''
    ore.value = ''
    limit.value = ''
    void nextTick(() => {
      const section = props.initialSection === 'modules' ? moduleSection.value : props.initialSection === 'limit' ? limitSection.value : null
      section?.scrollIntoView({ block: 'center' })
    })
    layout.value = [...(props.buildings[0]?.modules ?? [])]
  })

  const source = computed(() => props.buildings[0] ?? null)
  const sameTypeCount = computed(() => {
    if (!source.value) return 0
    return props.buildings.filter(inst => inst.id !== source.value!.id && inst.type === source.value!.type).length
  })

  const selectedCategories = computed(() => {
    const categories = new Set<string>()
    for (const inst of props.buildings) {
      for (const category of BUILDINGS[inst.type].categories) categories.add(category)
    }
    return categories
  })

  const compatibleRecipes = computed(() =>
    RECIPES.filter(recipe => selectedCategories.value.has(recipe.category) && isRecipeUnlocked(store.factory, recipe.id)).sort((a, b) => a.name.localeCompare(b.name))
  )

  const oreOptions = computed(() => {
    const options = new Set<MaterialId>()
    for (const inst of props.buildings) {
      if (inst.type === 'mine') for (const id of MINEABLE) if (isOreAllowedForBuilding(store.factory, inst.type, id)) options.add(id)
      if (inst.type === 'waterPump') options.add('water')
      if (inst.type === 'oilWell') options.add('crudeOil')
      if (inst.type === 'ventValve') {
        for (const id of Object.keys(MATERIALS) as MaterialId[]) {
          if (MATERIALS[id].fluid && isOreAllowedForBuilding(store.factory, inst.type, id)) options.add(id)
        }
      }
    }
    return [...options]
  })

  function applyRecipe(): void {
    if (!recipeId.value) return
    emit('recipe', recipeId.value, slotMode.value)
  }

  function applyOre(): void {
    if (!ore.value) return
    emit('ore', ore.value as MaterialId)
  }

</script>
