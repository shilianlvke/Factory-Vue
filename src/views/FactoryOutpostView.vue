<template>
  <div :class="props.embedded ? 'h-full min-h-0 space-y-4 overflow-y-auto' : 'container mx-auto space-y-4 p-4 sm:p-6'">
    <FactoryPageHeader
      title="前哨站"
      description="建立采矿殖民地，配置运输航线，并从这里打造你的舰队；最多可同时运营 9 座前哨。"
      :icon="Globe2"
    >
      <template #badges>
        <Badge variant="outline" class="text-3xs">前哨 {{ store.outposts.length }} / {{ MAX_OUTPOSTS }}</Badge>
      </template>
    </FactoryPageHeader>

    <Card v-if="net.isOnline">
      <CardContent class="flex flex-wrap items-center justify-between gap-3 pt-5">
        <div class="space-y-1">
          <div class="text-sm font-semibold">母星航线 · 可用殖民船 {{ colonyShips }} 艘</div>
          <p class="text-xs text-muted-foreground">在母星系选择空闲行星发射。着陆后自动建矿，有空余运力时分配最多 30 货舱。</p>
        </div>
        <Button as-child><RouterLink to="/galaxy">前往星图选址</RouterLink></Button>
      </CardContent>
    </Card>
    <Card v-else>
      <CardHeader class="pb-2">
        <CardTitle class="flex items-center gap-2 text-sm"><Flag class="h-4 w-4 text-primary" />建立前哨</CardTitle>
        <CardDescription class="text-xs">消耗一艘殖民船，在选定的矿种上建立新的采矿前哨。</CardDescription>
      </CardHeader>
      <CardContent>
        <div class="grid gap-2 md:grid-cols-[1fr_12rem_auto]">
          <Input v-model="newName" placeholder="前哨名称" />
          <Select v-model="newOre">
            <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem v-for="ore in OUTPOST_ORES" :key="ore" :value="ore">{{ MATERIALS[ore].name }}</SelectItem>
            </SelectContent>
          </Select>
          <Button class="gap-1" :disabled="!canColonize" @click="onColonize"><Plus class="h-4 w-4" />建立前哨</Button>
        </div>
        <div class="mt-2 flex flex-wrap items-center gap-2 text-2xs text-muted-foreground">
          <Badge :variant="colonyShips > 0 ? 'secondary' : 'destructive'" class="text-3xs">殖民船 ×{{ colonyShips }}</Badge>
          <span>前哨上限 {{ store.outposts.length }} / {{ MAX_OUTPOSTS }}</span>
          <span v-if="colonyShips <= 0" class="text-destructive">需要先在下方建造一艘殖民船</span>
        </div>
      </CardContent>
    </Card>

    <div>
      <h3 class="text-sm font-semibold">采矿前哨</h3>
      <p class="text-2xs text-muted-foreground">升级矿井、仓库和太阳能，让矿区稳定供电并高效运回。</p>
    </div>

    <div v-if="!store.outposts.length" class="rounded-lg border border-dashed p-8 text-center text-xs text-muted-foreground">
      还没有前哨。可在下方建造殖民船。
    </div>

    <div v-else class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      <Card v-for="op in orderedOutposts" :key="op.id">
        <CardHeader class="pb-2">
          <CardTitle class="flex items-center justify-between gap-2 text-sm">
            <span class="flex min-w-0 items-center gap-1.5"><FactoryIcon :id="op.ore" size="md" class="text-foreground" /><span class="truncate">{{ op.name }}</span></span>
            <div class="flex shrink-0 items-center gap-1">
              <Badge variant="outline" class="text-3xs">{{ MATERIALS[op.ore].name }}</Badge>
              <Button variant="ghost" size="icon" class="h-6 w-6 text-muted-foreground hover:text-destructive" :disabled="!!op.site?.remaining || !!(op.site && op.shipment) || !!op.colony" title="仅可拆除没有在途货物的普通前哨" @click="deleteTarget = op">
                <Trash2 class="h-3.5 w-3.5" />
              </Button>
            </div>
          </CardTitle>
          <CardDescription class="flex items-center justify-between gap-2 text-2xs">
            <span>矿脉 {{ formatNumber(op.reserve) }} / {{ formatNumber(op.reserveMax) }}</span>
            <span class="tabular-nums">{{ reservePercent(op).toFixed(0) }}%</span>
          </CardDescription>
          <Progress :model-value="reservePercent(op)" class="mt-1 h-1.5" />
        </CardHeader>
        <CardContent v-if="op.site?.remaining" class="space-y-2">
          <div class="text-xs tabular-nums">母星 → 轨道 {{ op.site.position }} · {{ Math.ceil(op.site.remaining) }} 秒后着陆</div>
          <Progress :model-value="100 * (1 - op.site.remaining / op.site.seconds)" class="h-1.5" />
        </CardContent>
        <CardContent v-else class="space-y-3">
          <div v-if="op.site" class="text-xs text-muted-foreground">
            轨道 {{ op.site.position }} → 母星 · {{ op.cargo ? '已分配 ' + op.cargo + ' 货舱' : '请分配货舱以运回矿石' }}
          </div>
          <Button v-if="op.site && !op.colony" variant="outline" size="sm" :disabled="busy || !colonyShips" @click="manage(op,{action:'settle'})">
            升级为殖民地 · 消耗 1 艘殖民船
          </Button>
          <section v-if="op.colony" class="space-y-3 rounded-lg border border-primary/30 bg-muted/20 p-3 text-xs">
            <div class="flex justify-between font-semibold">
              <span>殖民地工厂 · 独立仓库</span>
              <span>供电 {{ Math.round(op.colony.factory.powerRatio * 100) }}%</span>
            </div>
            <div class="flex flex-wrap gap-2">
              <MaterialToken v-for="part in materialCosts({ ...op.colony.factory.stock, ...op.colony.factory.fluids }).filter(p => p.amount > 0)"
                :key="part.id" :id="part.id" :amount="part.amount" size="xs" />
            </div>
            <p class="text-muted-foreground">先点备料，航线会从母星逐趟运来缺少的建材。到齐后点建造。太阳能阵列白天供电。</p>
            <div v-for="kind in COLONY_BUILDINGS" :key="kind" class="flex flex-wrap items-center gap-1.5">
              <span>{{ BUILDINGS[kind].name }}</span>
              <MaterialToken v-for="part in materialCosts(newCost(kind))" :key="part.id" :id="part.id" :amount="part.amount" size="xs" />
              <Button class="ml-auto h-7 px-2" size="sm" variant="outline" :disabled="busy"
                @click="manage(op,{action:'supply',building:op.colony.supply===kind ? null : kind})">
                {{ op.colony.supply===kind ? '停止备料' : '备料' }}
              </Button>
              <Button size="sm" class="h-7 px-2" :disabled="busy" @click="manage(op,{action:'build',building:kind})">建造</Button>
            </div>
            <div v-for="machine in op.colony.factory.buildings" :key="machine.id" class="flex items-center gap-2">
              <span>{{ BUILDINGS[machine.type].name }}</span>
              <span v-if="machine.slots[0]?.recipeId" class="text-muted-foreground">
                {{ machine.slots[0].status === 'starved' ? '缺料' : machine.slots[0].status === 'undervolt' ? '缺电' : machine.slots[0].status === 'blocked' ? '满仓' : Math.floor(machine.slots[0].progress * 100) + '%' }}
              </span>
              <select v-if="BUILDINGS[machine.type].categories.length" class="min-w-0 flex-1 rounded border bg-background p-1"
                aria-label="生产配方" :value="machine.slots[0]?.recipeId || ''"
                @change="manage(op,{action:'recipe',machine:machine.id,recipe:($event.target as HTMLSelectElement).value || null})">
                <option value="">停止生产</option>
                <option v-for="recipe in availableRecipes(op.colony.factory,machine.type)" :key="recipe.id" :value="recipe.id">{{ recipe.name }}</option>
              </select>
            </div>
            <form class="grid grid-cols-2 gap-2 border-t pt-3" @submit.prevent="saveRoute(op,$event)">
              <label>母星送出
                <select name="send" class="mt-1 block w-full rounded border bg-background p-1" :value="op.colony.send || ''">
                  <option value="">仅备料</option>
                  <option v-for="m in solids" :key="m" :value="m">{{ MATERIALS[m].name }}</option>
                </select>
              </label>
              <label>当地运回
                <select name="receive" class="mt-1 block w-full rounded border bg-background p-1" :value="op.colony.receive">
                  <option v-for="m in [op.ore,...solids.filter(id=>id!==op.ore)]" :key="m" :value="m">{{ MATERIALS[m].name }}</option>
                </select>
              </label>
              <label>母星保留量<input name="keep" class="mt-1 w-full rounded border bg-background p-1" type="number" min="0" required :value="op.colony.keep" /></label>
              <label>当地补给上限<input name="limit" class="mt-1 w-full rounded border bg-background p-1" type="number" min="1" required :value="op.colony.limit" /></label>
              <Button class="col-span-2" size="sm" type="submit" :disabled="busy">保存双向航线</Button>
            </form>
          </section>
          <div class="flex flex-wrap items-center gap-1">
            <Button size="sm" variant="outline" @click="control(op,{action:'paused',value:!op.paused})">{{ op.paused ? '恢复运行' : '暂停全部' }}</Button>
            <Button size="sm" variant="outline" :disabled="op.paused" @click="control(op,{action:'miningPaused',value:!op.miningPaused})">{{ op.miningPaused ? '恢复采矿' : '暂停采矿' }}</Button>
            <Button size="sm" variant="outline" :disabled="op.paused" @click="control(op,{action:'transportPaused',value:!op.transportPaused})">{{ op.transportPaused ? '恢复运输' : '暂停运输' }}</Button>
          </div>
          <label class="flex items-center gap-2 text-xs">开工数量
            <input type="number" class="w-16 rounded border bg-background p-1" min="0" :max="op.mineSlots" :value="op.activeMines ?? op.mineSlots"
              :disabled="op.paused || op.miningPaused" @change="changeMines(op, $event)" /> / {{ op.mineSlots }}
            <span class="text-muted-foreground">在途货物照常送达</span>
          </label>
          <div class="grid grid-cols-3 gap-1.5 text-center text-2xs">
            <div class="rounded-md border bg-muted/20 p-1.5"><div class="text-muted-foreground">开采上限</div><div class="font-semibold tabular-nums">{{ formatNumber(outpostYieldRate(op) * 3600) }}/h</div></div>
            <div class="rounded-md border bg-muted/20 p-1.5"><div class="text-muted-foreground">运输上限</div><div class="font-semibold tabular-nums">{{ formatNumber(outpostLoadCapacity(op) * 3600 / tripSeconds(op)) }}/h</div></div>
            <div class="rounded-md border bg-muted/20 p-1.5" title="按游戏时间统计最近一小时的实际入库量"><div class="text-muted-foreground">近一小时卸货</div><div class="font-semibold tabular-nums">{{ formatNumber(outpostDeliveredLastHour(op, store.lastTickAt)) }}</div></div>
          </div>

          <div class="space-y-1 text-2xs">
            <div class="flex flex-wrap items-center justify-between gap-x-2 text-muted-foreground">
              <span>前哨待运 {{ formatNumber(op.stock) }} / {{ formatNumber(outpostStockCap(op)) }}</span>
              <span v-if="outpostYieldRate(op) > 0 && op.reserve > 0">按当前速度约 {{ formatDuration(op.reserve / outpostYieldRate(op)) }}</span>
            </div>
            <p :class="op.shipment?.remainingSeconds === 0 || isWaitingForCargo(op) ? 'text-[var(--warn)]' : 'text-muted-foreground'">{{ shipmentStatus(op) }}</p>
            <p v-if="outpostBottlenecks(op)" class="text-[var(--warn)]">{{ outpostBottlenecks(op) }}</p>
          </div>

          <div class="rounded-md border p-2">
            <div class="mb-1 flex items-center justify-between text-3xs">
              <span class="flex items-center gap-1 font-medium"><Zap class="h-3 w-3 text-[var(--warn)]" />前哨供电</span>
              <span :class="outpostPowerRatio(op) < 1 ? 'text-[var(--warn)]' : 'text-muted-foreground'">
                {{ Math.round(outpostPowerRatio(op) * 100) }}% · {{ formatNumber(outpostPower(op)) }}/{{ formatNumber(outpostPowerDemand(op)) }} kW
              </span>
            </div>
            <Progress :model-value="outpostPowerRatio(op) * 100" class="h-1.5" />
            <div class="mt-1 text-3xs text-muted-foreground">{{ isOilOutpost(op.ore) ? '油井' : '矿井' }} {{ op.mineSlots }} 槽 · {{ isOilOutpost(op.ore) ? '储罐' : '仓库' }} Lv{{ op.warehouseLevel }} · 太阳能 Lv{{ op.solarLevel }}</div>
          </div>

          <div class="space-y-1.5">
            <div v-for="(upgrade, key) in OUTPOST_UPGRADES" :key="key" class="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5">
              <div class="min-w-0">
                <div class="text-2xs font-medium">{{ upgradeLabel(op, key) }} Lv{{ op[key] }}</div>
                <div class="text-3xs text-muted-foreground">{{ upgradeEffect(key) }}</div>
              </div>
              <div class="flex shrink-0 items-center gap-1.5">
                <MaterialToken v-for="part in materialCosts(upgrade.cost)" :key="part.id" :id="part.id" :amount="part.amount" size="xs" />
                <Button v-if="op[key]" variant="ghost" size="sm" class="h-7 px-1 text-3xs" @click="removal = { op, key, count: 1 }">拆除</Button>
                <Button size="sm" class="h-7 px-2 text-3xs" @click="openQuantity({ kind: 'upgrade', op, upgrade: key })">升级</Button>
              </div>
            </div>
          </div>

          <div class="rounded-md border p-2">
            <div class="mb-1 flex items-center justify-between text-3xs">
              <label :for="`outpost-cargo-${op.id}`" class="font-medium">计划分配运力</label>
              <span class="text-muted-foreground">最多可分配 {{ formatNumber(plannedCargoLimit(op)) }}</span>
            </div>
            <div class="flex items-center gap-1.5">
              <Input :id="`outpost-cargo-${op.id}`" :model-value="String(op.cargo)" type="number" min="0" :max="plannedCargoLimit(op)" class="h-8 text-xs" @change="onCargoInput(op.id, $event)" />
              <Button variant="outline" size="sm" class="h-8 shrink-0 text-3xs" @click="maxCargo(op)">最大</Button>
            </div>
            <div class="mt-1 flex flex-wrap gap-x-3 text-3xs text-muted-foreground">
              <span>舰队在途占用 {{ formatNumber(reservedCargo) }} / {{ formatNumber(totalCargo) }}</span>
              <span v-if="op.shipment">本趟占用 {{ formatNumber(op.shipment.capacity) }}</span>
              <span v-else>当前可发运 {{ formatNumber(departureCapacity(op)) }}</span>
            </div>
            <p v-if="op.shipment" class="mt-1 text-3xs text-muted-foreground">调整计划只影响下一趟，本趟卸完才释放运力。</p>
            <div class="mt-1 text-3xs text-muted-foreground">单程 {{ formatNumber(op.distance) }} · 往返 {{ formatDuration(tripSeconds(op)) }}<span v-if="transportMultiplier > 1"> · 航速 ×{{ transportMultiplier }}</span></div>
          </div>
        </CardContent>
      </Card>
    </div>

    <div class="flex flex-wrap items-end justify-between gap-2 pt-1">
      <div>
        <h3 class="text-sm font-semibold">舰船船坞</h3>
        <p class="text-2xs text-muted-foreground">所有舰船都有实际用途：战斗、运输、殖民或特种支援。</p>
      </div>
      <div class="flex flex-wrap gap-1">
        <Button v-for="filter in shipFilters" :key="filter.id" size="sm" :variant="shipFilter === filter.id ? 'secondary' : 'ghost'" class="h-7 gap-1 px-2 text-3xs" @click="shipFilter = filter.id">
          <component :is="filter.icon" class="h-3 w-3" />{{ filter.label }}
        </Button>
      </div>
    </div>

    <div class="rounded-lg border bg-muted/20 p-3">
      <div class="flex flex-wrap gap-x-4 gap-y-1 text-2xs">
        <span class="flex items-center gap-1"><Package class="h-3.5 w-3.5 text-primary" />运力 {{ formatNumber(totalCargo) }}</span>
        <span class="flex items-center gap-1"><Sun class="h-3.5 w-3.5 text-[var(--warn)]" />光电 +{{ formatPower(solarPower) }} <span class="text-muted-foreground">×{{ solarMultiplier.toFixed(2) }}</span></span>
        <span class="flex items-center gap-1"><Sparkles class="h-3.5 w-3.5 text-[var(--info)]" />暗物质 +{{ darkMatterRate.toFixed(2) }}/小时</span>
        <span class="flex items-center gap-1"><Eye class="h-3.5 w-3.5 text-[var(--info)]" />扫描冷却 ×{{ spyCooldown.toFixed(2) }}</span>
        <span class="flex items-center gap-1"><Swords class="h-3.5 w-3.5 text-primary" />战斗力 {{ formatNumber(combatPower) }}</span>
      </div>
    </div>

    <div class="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      <Card v-for="ship in filteredShips" :key="ship.name">
        <CardContent class="space-y-2.5 p-3">
          <div class="flex items-start justify-between gap-2">
            <div class="flex min-w-0 items-center gap-2">
              <div class="rounded-md bg-primary/10 p-1.5 text-primary"><component :is="ship.icon" class="h-4 w-4" /></div>
              <div class="min-w-0"><div class="truncate text-sm font-semibold">{{ ship.name }}</div><div class="text-3xs text-muted-foreground">{{ ship.meta.roleLabel }}</div></div>
            </div>
            <Badge variant="secondary" class="shrink-0 text-3xs">×{{ shipCount(ship.name) }}</Badge>
          </div>
          <p class="text-2xs leading-snug text-muted-foreground">{{ ship.meta.description }}</p>
          <div class="rounded-md bg-primary/5 px-2 py-1 text-3xs font-medium text-primary">{{ ship.meta.effect }}</div>
          <div class="flex flex-wrap gap-1">
            <Badge v-if="ship.def.weapon" variant="outline" class="text-3xs">武器 {{ ship.def.weapon }}</Badge>
            <Badge v-if="ship.def.shield" variant="outline" class="text-3xs">护盾 {{ ship.def.shield }}</Badge>
            <Badge v-if="ship.def.hull" variant="outline" class="text-3xs">船体 {{ ship.def.hull }}</Badge>
            <Badge v-if="ship.def.thruster" variant="outline" class="text-3xs">推进 {{ ship.def.thruster }}</Badge>
            <Badge v-if="ship.def.cargo" variant="outline" class="text-3xs text-primary">货舱 {{ ship.def.cargo }}</Badge>
          </div>
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-2">
            <MaterialToken v-for="part in shipCosts(ship.def)" :key="part.id" :id="part.id" :amount="part.amount" size="xs" />
            <span v-if="!shipCosts(ship.def).length" class="text-3xs text-muted-foreground">无组件成本</span>
          </div>
          <p v-if="ship.missingParts" class="text-xs text-[var(--warn)]">缺料：{{ ship.missingParts }}</p>
          <div class="grid grid-cols-4 gap-1">
            <div
              v-for="option in ship.buildOptions"
              :key="option.amount"
              class="group min-w-0"
              :class="{ 'cursor-not-allowed': option.missingParts }"
              :title="option.missingParts ? `材料不足：还缺${option.missingParts}` : undefined"
            >
              <Button
                size="sm"
                variant="outline"
                class="h-7 w-full px-1 text-3xs"
                :class="option.missingParts ? 'group-hover:disabled:border-[var(--danger)] group-hover:disabled:bg-[var(--danger)]/10 group-hover:disabled:text-[var(--danger)]' : undefined"
                :disabled="Boolean(option.missingParts) || exceedsShipLimit(ship.name, option.amount)"
                @click="onBuildShip(ship.name, option.amount)"
              >
                +{{ option.amount }}
              </Button>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-1">
            <Button size="sm" variant="outline" @click="openQuantity({ kind: 'build', name: ship.name })">自定义建造</Button>
            <Button size="sm" variant="outline" class="text-destructive" :disabled="shipCount(ship.name) < 1" @click="openQuantity({ kind: 'dismantle', name: ship.name })">拆除舰船</Button>
          </div>
        </CardContent>
      </Card>
    </div>

    <AlertDialog :open="Boolean(quantityAction)" @update:open="open => { if (!open) quantityAction = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ quantityTitle }}</AlertDialogTitle>
          <AlertDialogDescription>本次最多 {{ quantityMaximum.toLocaleString() }}{{ quantityAction?.kind === 'upgrade' ? ' 级' : ' 艘' }}</AlertDialogDescription>
        </AlertDialogHeader>
        <form class="space-y-3" @submit.prevent="confirmQuantity">
          <div class="flex gap-2">
            <Input v-model="quantityInput" type="number" min="1" step="1" aria-label="数量" class="h-8" />
            <Button type="button" variant="outline" :disabled="quantityMaximum < 1" @click="quantityInput = String(quantityMaximum)">最大</Button>
          </div>
          <div v-if="quantityParts.length" class="flex flex-wrap items-center gap-2 text-xs">
            <span class="text-muted-foreground">{{ quantityAction?.kind === 'dismantle' ? '预计返还' : '总消耗' }}</span>
            <MaterialToken v-for="part in quantityParts" :key="part.id" :id="part.id" :amount="part.amount" size="xs" />
          </div>
          <p v-if="quantityAction?.kind === 'upgrade'" class="text-xs text-muted-foreground">{{ quantityUpgradePreview }}</p>
          <p v-if="quantityAction?.kind === 'dismantle' && quantityCargoLoss > 0" class="text-xs text-muted-foreground">
            总货舱减少 {{ formatNumber(quantityCargoLoss) }}
            <span v-if="affectedRoutes.length" class="text-[var(--warn)]"> · 运力将下调：{{ affectedRoutes.join('、') }}</span>
          </p>
          <p v-if="quantityWarning" class="text-xs text-[var(--warn)]">{{ quantityWarning }}</p>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <Button type="submit" :variant="quantityAction?.kind === 'dismantle' ? 'destructive' : 'default'" :disabled="!canConfirmQuantity">确认</Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>

    <AlertDialog :open="!!removal" @update:open="!$event && (removal = null)">
      <AlertDialogContent v-if="removal">
        <AlertDialogHeader>
          <AlertDialogTitle>拆除{{ upgradeLabel(removal.op, removal.key) }} · {{ removal.op.name }}</AlertDialogTitle>
          <AlertDialogDescription>返还 50% 建材。仓容不足时不会拆除。</AlertDialogDescription>
        </AlertDialogHeader>
        <label class="flex items-center gap-2">拆除数量
          <input class="w-24 rounded border bg-background p-2" type="number" min="1" :max="removal.op[removal.key]" v-model.number="removal.count" /> / {{ removal.op[removal.key] }}
        </label>
        <AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel>
          <Button variant="destructive" :disabled="!Number.isInteger(removal.count) || removal.count < 1 || removal.count > removal.op[removal.key]" @click="removeFacility">确认拆除</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    <AlertDialog :open="Boolean(deleteTarget)" @update:open="(open: boolean) => { if (!open) deleteTarget = null }">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>拆除前哨</AlertDialogTitle>
          <AlertDialogDescription>
            确定拆除「{{ deleteTarget?.name }}」吗？矿井、仓库和太阳能的已投入建材返还 50%，前哨名额与运力分配会立即释放，待运库存和船上货物会丢失。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel @click="deleteTarget = null">取消</AlertDialogCancel>
          <Button variant="destructive" @click="deleteOutpost">确认拆除</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>

<script setup lang="ts">
  import { useRoute } from 'vue-router'
  import { computed, ref, type Component } from 'vue'
  import { toast } from 'vue-sonner'
  import { Crosshair, Eye, Flag, Globe2, Orbit, Package, Plus, Route, Satellite, Sparkles, Sun, Swords, Trash2, Zap } from 'lucide-vue-next'
  import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
  import { Badge } from '@/components/ui/badge'
  import { Button } from '@/components/ui/button'
  import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
  import { Input } from '@/components/ui/input'
  import { Progress } from '@/components/ui/progress'
  import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
  import FactoryIcon from '@/components/factory/FactoryIcon.vue'
  import MaterialToken from '@/components/factory/MaterialToken.vue'
  import FactoryPageHeader from '@/components/factory/FactoryPageHeader.vue'
  import { useFactoryStore } from '@/stores/factoryStore'
  import { useNetStore } from '@/stores/netStore'
  import { availableRecipes, newCost } from '@/logic/factory/engine'
  import { COLONY_BUILDINGS, type ColonyAction } from '@/logic/factory/outposts'
  import { MATERIALS, BUILDINGS } from '@/config/gameConfig'
  import { MAX_OUTPOSTS, SHIP_COSTS, SOLAR_SATELLITE_MAX_COUNT, type ShipCostDef } from '@/config/gameConfig'
  import { SHIP_NAMES, shipMeta, type ShipRole } from '@/config/gameConfig'
  import { dispatchConfirmed } from '@/core/runtime'
  import { type OutpostControl, OUTPOST_ORES, OUTPOST_UPGRADES, isOilOutpost, outpostDeliveredLastHour, outpostLoadCapacity, outpostPower, outpostPowerDemand, outpostPowerRatio, outpostStockCap, outpostTransportMultiplier, outpostTripSeconds, outpostYieldRate, type Outpost, type OutpostUpgrade } from '@/logic/factory/outposts'
  import { darkMatterRatePerHour, fleetCombatPower, solarSatelliteMultiplier, solarSatellitePower, spyScanCooldownMultiplier } from '@/logic/factory/ships'
  import type { MaterialId } from '@/types/factory'

  const props = defineProps<{ embedded?: boolean }>()
  const store = useFactoryStore()
  const route = useRoute()
  const orderedOutposts = computed(() => {
    const selected = route.query.site
    return selected ? [...store.outposts].sort((a,b) => Number(b.id === selected) - Number(a.id === selected)) : store.outposts
  })
  const net = useNetStore()
  const newName = ref('前哨')
  const newOre = ref<MaterialId>(OUTPOST_ORES[0]!)
  const shipFilter = ref<'all' | ShipRole>('all')
  const deleteTarget = ref<Outpost | null>(null)
  const transportMultiplier = computed(() => outpostTransportMultiplier(store.factory.techs))
  type QuantityAction = { kind: 'build' | 'dismantle'; name: string } | { kind: 'upgrade'; op: Outpost; upgrade: OutpostUpgrade }
  const quantityAction = ref<QuantityAction | null>(null)
  const quantityInput = ref('1')
  const quantity = computed(() => Number(quantityInput.value))

  const quantityTitle = computed(() => {
    const action = quantityAction.value
    if (!action) return ''
    if (action.kind === 'upgrade') return `升级${upgradeLabel(action.op, action.upgrade)}`
    return `${action.kind === 'build' ? '建造' : '拆除'}${action.name}`
  })

  const quantityMaximum = computed(() => {
    const action = quantityAction.value
    if (!action) return 0
    if (action.kind === 'upgrade') return affordableCount(materialCosts(OUTPOST_UPGRADES[action.upgrade].cost))
    const def = SHIP_COSTS[action.name]!
    const owned = shipCount(action.name)
    if (action.kind === 'build') {
      const limit = action.name === '太阳能卫星' ? SOLAR_SATELLITE_MAX_COUNT - owned : Number.MAX_SAFE_INTEGER
      return Math.max(0, Math.min(limit, affordableCount(shipCosts(def))))
    }
    return def.cargo > 0 ? Math.min(owned, Math.floor(freeCargo.value / def.cargo)) : owned
  })
  const isValidQuantity = computed(() => Number.isSafeInteger(quantity.value) && quantity.value > 0)
  const canConfirmQuantity = computed(() => isValidQuantity.value && quantity.value <= quantityMaximum.value)
  const quantityParts = computed(() => {
    const action = quantityAction.value
    if (!action || !isValidQuantity.value) return []
    const parts = action.kind === 'upgrade' ? materialCosts(OUTPOST_UPGRADES[action.upgrade].cost) : shipCosts(SHIP_COSTS[action.name]!)
    const factor = action.kind === 'dismantle' ? 0.5 : 1
    return parts.map(part => ({ id: part.id, amount: Math.floor(part.amount * quantity.value * factor) })).filter(part => part.amount > 0)
  })
  const quantityCargoLoss = computed(() => {
    const action = quantityAction.value
    return action?.kind === 'dismantle' && isValidQuantity.value ? (SHIP_COSTS[action.name]?.cargo ?? 0) * quantity.value : 0
  })
  const affectedRoutes = computed(() => {
    if (!quantityCargoLoss.value) return []
    let remaining = Math.max(0, totalCargo.value - quantityCargoLoss.value)
    return store.outposts.filter(op => {
      const kept = Math.min(remaining, op.cargo)
      remaining -= kept
      return kept < op.cargo
    }).map(op => op.name)
  })
  const quantityWarning = computed(() => {
    const action = quantityAction.value
    if (canConfirmQuantity.value || !action) return ''
    if (!isValidQuantity.value) return '请输入大于 0 的整数'
    if (action.kind === 'dismantle') return quantity.value > shipCount(action.name) ? '超过现有舰船数量' : '在途或待卸航线占用了货舱，请等货卸完'
    if (action.kind === 'build' && exceedsShipLimit(action.name, quantity.value)) return `太阳能卫星最多 ${SOLAR_SATELLITE_MAX_COUNT} 颗`
    return '材料不足'
  })
  const quantityUpgradePreview = computed(() => {
    const action = quantityAction.value
    if (action?.kind !== 'upgrade' || !isValidQuantity.value) return ''
    const upgraded = { ...action.op, [action.upgrade]: action.op[action.upgrade] + quantity.value }
    return `升级后 · 需求 ${formatPower(outpostPowerDemand(upgraded))} · 供给 ${formatPower(outpostPower(upgraded))} · 仓容 ${formatNumber(outpostStockCap(upgraded))}`
  })


  const shipFilters: { id: 'all' | ShipRole; label: string; icon: Component }[] = [
    { id: 'all', label: '全部', icon: Route },
    { id: 'combat', label: '战斗', icon: Swords },
    { id: 'cargo', label: '运输', icon: Package },
    { id: 'colony', label: '殖民', icon: Flag },
    { id: 'utility', label: '特种', icon: Sparkles },
    { id: 'flagship', label: '旗舰', icon: Orbit }
  ]

  const totalCargo = computed(() => store.totalCargo())
  const reservedCargo = computed(() => store.outposts.reduce((sum, op) => sum + (op.shipment?.capacity ?? 0), 0))
  const freeCargo = computed(() => Math.max(0, totalCargo.value - reservedCargo.value))
  const colonyShips = computed(() => store.ships['殖民船'] ?? 0)
  const canColonize = computed(() => colonyShips.value > 0 && store.outposts.length < MAX_OUTPOSTS)
  const solarPower = computed(() => solarSatellitePower(store.ships))
  const solarMultiplier = computed(() => solarSatelliteMultiplier(store.ships))
  const darkMatterRate = computed(() => darkMatterRatePerHour(store.ships))
  const spyCooldown = computed(() => spyScanCooldownMultiplier(store.ships))
  const combatPower = computed(() => fleetCombatPower(store.ships))

  const ships = computed(() => SHIP_NAMES.map(name => ({ name, def: SHIP_COSTS[name]!, meta: shipMeta(name), icon: shipIcon(name) })))
  const filteredShips = computed(() =>
    ships.value
      .filter(ship => shipFilter.value === 'all' || ship.meta.role === shipFilter.value)
      .map(ship => {
        const buildOptions = [1, 10, 50, 100].map(amount => ({ amount, missingParts: missingShipParts(ship.def, amount) }))
        return { ...ship, buildOptions, missingParts: buildOptions[0]?.missingParts }
      })
  )

  function shipIcon(name: string): Component {
    if (name === '殖民船') return Flag
    if (name === '间谍卫星') return Eye
    if (name === '太阳能卫星') return Sun
    if (name === '暗物质采集船') return Sparkles
    if (name === '死星') return Orbit
    if (name === '小型货船' || name === '大型货船' || name === '回收船') return Package
    if (name === '轰炸机') return Crosshair
    if (name === '驱逐舰') return Satellite
    return Swords
  }

  function shipCount(name: string): number { return store.ships[name] ?? 0 }

  function formatNumber(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`
    if (n >= 10_000) return `${(n / 10_000).toFixed(1)}万`
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
    return Math.round(n).toString()
  }

  function formatPower(kw: number): string { return kw >= 1000 ? `${(kw / 1000).toFixed(1)}MW` : `${Math.round(kw)}kW` }

  function formatDuration(seconds: number): string {
    const minutes = Math.ceil(seconds / 60)
    if (minutes < 60) return `${minutes} 分钟`
    const hours = Math.floor(minutes / 60)
    return minutes % 60 ? `${hours} 小时 ${minutes % 60} 分钟` : `${hours} 小时`
  }

  function shipmentStatus(op: Outpost): string {
    const shipment = op.shipment
    if (!shipment) {
      if (op.paused || op.transportPaused) return '已暂停发船'
      if (op.cargo <= 0) return '未分配运力'
      if (isWaitingForCargo(op)) return '等待运力 · 其他航线仍在运输或卸货'
      return '等待装货'
    }
    const cargo = (shipment.outbound ? '送往当地 ' : '运回母星 ') + MATERIALS[shipment.material ?? op.ore].name + ' × ' + formatNumber(shipment.cargo)
    if (shipment.remainingSeconds <= 0) return `等待卸货 · 基地仓容不足，船上还有 ${cargo}`
    return `运输中 · 船上 ${cargo} · 约 ${formatDuration(shipment.remainingSeconds)}后到站`
  }

  function outpostBottlenecks(op: Outpost): string {
    const reasons: string[] = []
    if (op.reserve <= 0) reasons.push(isOilOutpost(op.ore) ? '油田枯竭' : '矿脉枯竭')
    else if (op.mineSlots === 0) reasons.push(isOilOutpost(op.ore) ? '还没有油井' : '还没有矿井')
    else if (outpostPowerRatio(op) < 1) reasons.push('供电不足')
    if (op.stock >= outpostStockCap(op)) reasons.push(isOilOutpost(op.ore) ? '前哨储罐已满' : '前哨仓库已满')
    if (op.cargo > outpostStockCap(op)) reasons.push('仓容不足以装满已分配货舱')
    if (op.cargo > 0 && outpostYieldRate(op) > outpostLoadCapacity(op) / tripSeconds(op)) reasons.push('运输慢于开采')
    return reasons.join(' · ')
  }

  function reservePercent(op: Outpost): number { return op.reserveMax > 0 ? Math.max(0, Math.min(100, (op.reserve / op.reserveMax) * 100)) : 0 }

  function plannedCargoLimit(op: Outpost): number {
    const used = store.outposts.filter(o => o.id !== op.id).reduce((sum, o) => sum + o.cargo, 0)
    return Math.max(0, totalCargo.value - used)
  }

  function departureCapacity(op: Outpost): number {
    return Math.min(outpostLoadCapacity(op), freeCargo.value)
  }

  function isWaitingForCargo(op: Outpost): boolean {
    return !op.shipment && op.cargo > 0 && freeCargo.value === 0
  }

  function tripSeconds(op: Outpost): number {
    return outpostTripSeconds(op, transportMultiplier.value)
  }

  function upgradeLabel(op: Outpost, upgrade: OutpostUpgrade): string {
    if (isOilOutpost(op.ore) && upgrade === 'mineSlots') return '油井'
    if (isOilOutpost(op.ore) && upgrade === 'warehouseLevel') return '储罐'
    return OUTPOST_UPGRADES[upgrade].label
  }

  function upgradeEffect(upgrade: OutpostUpgrade): string {
    if (upgrade === 'mineSlots') return '每级增加 1 个开采槽 · 需要 100 kW'
    if (upgrade === 'warehouseLevel') return '每级增加 20,000 容量'
    return '每级增加 200 kW 供电'
  }

  function materialCosts(cost: Partial<Record<MaterialId, number>>): { id: MaterialId; amount: number }[] {
    return (Object.entries(cost) as [MaterialId, number][]).map(([id, amount]) => ({ id, amount }))
  }

  function affordableCount(parts: { id: MaterialId; amount: number }[]): number {
    return parts.reduce((max, part) => Math.min(max, Math.floor((store.factory.stock[part.id] ?? 0) / part.amount)), Number.MAX_SAFE_INTEGER)
  }

  function openQuantity(action: QuantityAction): void {
    quantityAction.value = action
    quantityInput.value = '1'
  }

  function confirmQuantity(): void {
    const action = quantityAction.value
    if (!action || !canConfirmQuantity.value) return
    const count = quantity.value
    let accepted: boolean
    if (action.kind === 'upgrade') {
      const upgrade = {
        mineSlots: store.buildOutpostMine,
        warehouseLevel: store.buildOutpostWarehouse,
        solarLevel: store.buildOutpostSolar
      }[action.upgrade]
      accepted = upgrade(action.op.id, count)
    } else {
      accepted = action.kind === 'build' ? store.buildShip(action.name, count) : store.dismantleShip(action.name, count)
    }
    if (!accepted) {
      toast.error('操作未完成，请检查当前库存和航线状态')
      return
    }
    toast.success(net.isOnline ? '操作已提交' : `${quantityTitle.value} ×${count} 完成`)
    quantityAction.value = null
  }

  const solids = computed(() => (Object.keys(MATERIALS) as MaterialId[]).filter(id => !MATERIALS[id].fluid))
  const busy = ref(false)
  async function manage(op: Outpost, task: ColonyAction) {
    if (busy.value) return
    busy.value = true
    try {
      const result = await dispatchConfirmed({ type: 'factory.outpost.colony', id: op.id, task })
      if (!result.ok) toast.warning(['upgrade_timeout', 'connection_lost'].includes(result.reason ?? '')
        ? '结果未确认，请先查看殖民地状态' : result.reason || '操作失败')
      else if (task.action === 'route') toast.success('航线已更新，下一趟生效')
    } finally { busy.value = false }
  }
  function saveRoute(op: Outpost, event: Event) {
    const data = new FormData(event.currentTarget as HTMLFormElement)
    void manage(op, { action: 'route', send: (data.get('send') || null) as MaterialId | null,
      receive: data.get('receive') as MaterialId, keep: Number(data.get('keep')), limit: Number(data.get('limit')) })
  }
  const removal = ref<{ op: Outpost; key: OutpostUpgrade; count: number } | null>(null)
  async function control(op: Outpost, command: OutpostControl) {
    const result = await dispatchConfirmed({ type: 'factory.outpost.control', id: op.id, control: command })
    if (!result.ok) toast.warning(['upgrade_timeout', 'connection_lost'].includes(result.reason ?? '')
      ? '结果尚未确认，请先核对前哨状态' : result.reason ?? '操作失败')
    return result.ok
  }
  function changeMines(op: Outpost, event: Event) {
    const input = event.target as HTMLInputElement
    const value = input.valueAsNumber
    input.value = String(op.activeMines ?? op.mineSlots)
    void control(op, { action: 'activeMines', value })
  }
  async function removeFacility() {
    const target = removal.value
    if (!target) return
    removal.value = null
    if (await control(target.op, { action: 'remove', facility: target.key, value: target.count })) toast.success('已拆除并返还建材')
  }
  async function deleteOutpost() {
    const op = deleteTarget.value
    if (!op) return
    deleteTarget.value = null
    const result = await dispatchConfirmed({ type: 'factory.outpost.delete', id: op.id })
    if (result.ok) toast.success(`已拆除前哨：${op.name}`)
    else toast.warning('未确认拆除，请检查前哨状态和基地仓容')
  }

  function onCargoInput(id: string, event: Event): void {
    store.assignCargo(id, Number((event.target as HTMLInputElement).value) || 0)
  }

  function maxCargo(op: Outpost): void { store.assignCargo(op.id, plannedCargoLimit(op)) }

  function onColonize(): void {
    const name = newName.value.trim() || '前哨'
    if (!store.colonize(name, newOre.value)) {
      toast.error(store.outposts.length >= MAX_OUTPOSTS ? '前哨数量已达上限' : '需要一艘殖民船')
      return
    }
    toast.success(`已建立前哨：${name}`)
    newName.value = '前哨'
  }

  function shipCosts(def: ShipCostDef): Array<{ id: MaterialId; amount: number }> {
    const parts: Array<{ id: MaterialId; amount: number }> = []
    if (def.hull > 0) parts.push({ id: 'hullFrame', amount: def.hull })
    if (def.thruster > 0) parts.push({ id: 'thrusterAssembly', amount: def.thruster })
    if (def.weapon > 0) parts.push({ id: 'weaponAssembly', amount: def.weapon })
    if (def.shield > 0) parts.push({ id: 'shieldAssembly', amount: def.shield })
    return parts
  }

  function missingShipParts(def: ShipCostDef, count: number) {
    return shipCosts(def)
      .map(part => ({ id: part.id, amount: part.amount * count - (store.factory.stock[part.id] ?? 0) }))
      .filter(part => part.amount > 0)
      .map(part => `${MATERIALS[part.id].name} ×${part.amount}`)
      .join('、')
  }

  function exceedsShipLimit(name: string, count: number): boolean {
    return name === '太阳能卫星' && shipCount(name) + count > SOLAR_SATELLITE_MAX_COUNT
  }

  function onBuildShip(name: string, count: number): void {
    if (exceedsShipLimit(name, count)) {
      toast.error(`太阳能卫星最多 ${SOLAR_SATELLITE_MAX_COUNT} 颗`)
      return
    }
    if (store.buildShip(name, count)) toast.success(`已建造：${name} ×${count}`)
    else toast.error('舰船组件不足')
  }

</script>
